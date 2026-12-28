import { app, dialog, powerMonitor, safeStorage } from 'electron'
import { ForegroundChecks } from './foreground'
import { existsSync, lstatSync, readFileSync, unlinkSync, watch, type FSWatcher } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { SyncReply, SyncRequest, SyncSetup, SyncStatus, SyncReview } from '../../shared/sidebarSync'
import { dict } from '../../shared/arcFormat'
import { atomicWrite } from '../atomic'
import { liveDocuments } from '../guests'
import { confirmPages } from '../unload'
import { windows, send, broadcast, type WindowContext } from '../windows'
import type { WorkspaceStore } from '../storage'
import { newDevice, newSecret, encodePhrase, decodePhrase } from './seal'
import { SyncEngine, localFile, type Hooks, type Identity, type Preview } from './engine'
import { live, totals, validDevice } from './records'
import { identify, inspectFolder, readFolder } from './folder'

type Saved = Identity & { wrapped?: string; paused: boolean }
type Draft = {
  ctx: WindowContext
  id: string
  folder: string
  key?: Buffer
  preview?: Preview
  setup: SyncSetup
  dispose: () => void
}

function settings(raw: unknown): Saved {
  const { group, folder, writer, wrapped, paused } = dict(raw)
  if (
    !validDevice(group) ||
    !validDevice(writer) ||
    typeof folder !== 'string' ||
    !isAbsolute(folder) ||
    (wrapped !== undefined && (typeof wrapped !== 'string' || wrapped.length > 8192))
  )
    throw Error('Please connect this sidebar again.')
  return { group, folder, writer, wrapped, paused: paused === true }
}
function failure(error: unknown) {
  if (error instanceof Error && !('code' in error) && error.message.length < 240) return error.message
  return 'The sync files are unavailable. Check the folder and available disk space.'
}
function display(folder: string) {
  return basename(dirname(folder)) + '/' + basename(folder)
}

// Never use Linux's basic_text backend. The Recovery Card works even on
// installations without a system keychain. Test profiles never prompt for it.
async function canRemember() {
  if (process.env.ARC_TEST_PROFILE) return false
  try {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
    if (process.platform !== 'linux') return true
    return !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())
  } catch {
    return false
  }
}
async function wrap(key: Buffer, remember: boolean) {
  if (!remember) return undefined
  if (!(await canRemember()))
    throw Error('The system keychain is unavailable. Uncheck Remember and save your Recovery Card.')
  return (await safeStorage.encryptStringAsync(encodePhrase(key))).toString('base64')
}

class SidebarSync {
  private engine?: SyncEngine
  private config?: Saved
  private draft?: Draft
  private task = Promise.resolve()
  private state: SyncStatus = { phase: 'off' }
  private timer?: NodeJS.Timeout
  private readonly fallback = new ForegroundChecks(
    () => powerMonitor.getSystemIdleTime(),
    () => this.schedule(0),
  )
  private suspended = false
  private locked = false
  private watch?: FSWatcher
  private running = false
  private pending = false
  private quit = false
  private readonly file: string
  private readonly hooks: Hooks
  constructor(
    private home: string,
    private store: WorkspaceStore,
  ) {
    this.file = join(home, 'Sidebar Sync.json')
    this.hooks = {
      store,
      home,
      publish: (revision, patches) => broadcast(store, 'patch', { revision, patches }),
      loaded: (ids, parents) => {
        if (!ids.length && !parents.length) return { ids: [], peeks: [] }
        const open = new Set<string>()
        const peeks = new Set<string>()
        const closing = new Set(parents)
        for (const w of windows.values()) {
          if (w.store !== store || w.options.mode !== 'browser' || w.window.isDestroyed()) continue
          const pages = liveDocuments(w)
          for (const id of ids) if (pages.has(id)) open.add(id)
          for (const [id, parent] of Object.entries(w.state.peekOwners ?? {}))
            if (closing.has(parent) && pages.has(id)) peeks.add(id)
        }
        return { ids: [...open], peeks: [...peeks] }
      },
      confirm: async (ids) => {
        const browser = [...windows.values()].find(
          (w) => w.store === store && w.options.mode === 'browser' && !w.window.isDestroyed(),
        )
        return !browser || (await confirmPages(browser, ids))
      },
    }
    store.onSidebarChange = () => this.schedule(430)
    const sleep = () => {
      this.suspended = true
      this.focusChanged()
    }
    const wake = () => {
      this.suspended = false
      this.focusChanged()
    }
    const lock = () => {
      this.locked = true
      this.focusChanged()
    }
    const unlock = () => {
      this.locked = false
      this.focusChanged()
    }
    powerMonitor.on('suspend', sleep)
    powerMonitor.on('resume', wake)
    powerMonitor.on('lock-screen', lock)
    powerMonitor.on('unlock-screen', unlock)
    app.once('will-quit', () => {
      this.quit = true
      powerMonitor.off('suspend', sleep)
      powerMonitor.off('resume', wake)
      powerMonitor.off('lock-screen', lock)
      powerMonitor.off('unlock-screen', unlock)
      this.stopWatch()
      this.clearDraft()
      this.engine?.close()
    })
    if (existsSync(this.file)) void this.serial(() => this.boot())
  }
  private serial<T>(action: () => Promise<T>) {
    const result = this.task.then(action)
    this.task = result.then(
      () => {},
      () => {},
    )
    return result
  }
  private async boot() {
    try {
      const stat = lstatSync(this.file)
      if (!stat.isFile() || stat.size > 16384) throw Error('Connect this sidebar again.')
      this.config = settings(JSON.parse(readFileSync(this.file, 'utf8')))
      if (this.store.recovered || !this.store.data.onboarded) this.config.paused = true
      if (!this.config.wrapped || !(await canRemember())) return this.show('locked')
      const secret = await safeStorage.decryptStringAsync(Buffer.from(this.config.wrapped, 'base64'))
      const key = decodePhrase(secret.result)
      try {
        this.engine = await SyncEngine.resume(this.hooks, this.config, key)
        if (secret.shouldReEncrypt) this.save({ ...this.config, wrapped: await wrap(key, true) })
      } finally {
        key.fill(0)
      }
      this.startWatch()
    } catch {
      this.show(this.config ? 'locked' : 'error', 'Connect your sidebar again using the Recovery Card.')
    }
  }
  private save(next: Saved) {
    atomicWrite(this.file, JSON.stringify(next))
    this.config = next
  }
  private show(phase: SyncStatus['phase'], message?: string, review?: SyncReview) {
    const previous = this.state
    this.state = {
      phase,
      folder: this.config ? display(this.config.folder) : undefined,
      counts: this.engine?.stats(),
      remembered: !!this.config?.wrapped,
      connected: !!this.engine,
      message,
      review,
    }
    if (JSON.stringify(previous) === JSON.stringify(this.state)) return
    for (const ctx of windows.values()) {
      if (ctx.store !== this.store || ctx.window.isDestroyed()) continue
      if (ctx.options.mode === 'settings') send(ctx, 'sidebarSync', this.state)
      if (
        phase !== previous.phase &&
        ctx.options.mode === 'browser' &&
        ctx.window.isFocused() &&
        ['waiting', 'locked', 'error'].includes(phase)
      )
        send(
          ctx,
          'toast',
          phase === 'waiting'
            ? 'Review synced tabs in Settings → Account'
            : 'Check Sync Sidebar in Settings → Account',
        )
    }
  }
  private schedule(after: number) {
    if (this.quit || !this.engine || this.config?.paused) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (this.pending) return
      this.pending = true
      void this.serial(async () => {
        this.pending = false
        await this.refresh()
      })
    }, after)
    this.timer.unref()
  }
  focusChanged() {
    const foreground =
      this.running &&
      !this.suspended &&
      !this.locked &&
      [...windows.values()].some(
        (ctx) =>
          ctx.store === this.store &&
          (ctx.options.mode === 'browser' || ctx.options.mode === 'settings') &&
          !ctx.window.isDestroyed() &&
          ctx.window.isFocused(),
      )
    this.fallback.foreground(foreground)
  }
  private stopWatch() {
    this.fallback.foreground(false)
    clearTimeout(this.timer)
    this.watch?.close()
    this.watch = undefined
    this.running = false
  }
  private startWatch() {
    this.stopWatch()
    if (this.quit || !this.engine || !this.config) return
    if (this.config.paused) return this.show('paused')
    this.running = true
    this.show('on')
    const folder = this.config.folder
    try {
      this.watch = watch(folder, { persistent: false }, (_, file) => {
        if (!file || file.endsWith('.arc')) this.schedule(300)
      })
      this.watch.on('error', () => this.watch?.close())
    } catch {
      /* Polling also handles offline and file-provider directories. */
    }
    this.fallback.inspected()
    this.focusChanged()
    this.schedule(150)
  }
  private async refresh(force = false, approval?: string) {
    if (!this.running || this.quit || !this.engine || this.config?.paused) return
    this.fallback.inspected()
    try {
      const { review } = await this.engine.run(force, approval)
      if (!this.quit) this.show(review ? 'waiting' : 'on', undefined, review)
    } catch (error) {
      if (!this.quit) this.show('error', failure(error))
    }
  }
  private clearDraft() {
    this.draft?.dispose()
    this.draft = undefined
  }
  private findDraft(ctx: WindowContext, id: string) {
    if (!this.draft || this.draft.ctx !== ctx || id !== this.draft.id)
      throw Error('This setup expired. Choose your sync folder again.')
    return this.draft
  }
  private async choose(ctx: WindowContext) {
    if (this.state.phase !== 'off')
      throw Error('Turn off this connection before selecting a new folder.')
    this.clearDraft()
    const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window, {
      title: 'Choose a Folder for Sidebar Sync',
      buttonLabel: 'Choose Folder',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (canceled || filePaths.length !== 1) return
    const { folder, existing } = await inspectFolder(filePaths[0])
    const id = newDevice()
    const key = existing ? undefined : newSecret()
    const setup: SyncSetup = {
      id,
      folder: display(folder),
      step: existing ? 'enter' : 'new',
      phrase: key && encodePhrase(key),
      remember: await canRemember(),
    }
    if (ctx.window.isDestroyed() || this.quit) {
      key?.fill(0)
      return
    }
    const clear = () => {
      if (this.draft?.id === id) this.clearDraft()
    }
    const expiry = setTimeout(clear, 10 * 60_000)
    expiry.unref()
    const draft: Draft = {
      id,
      folder,
      key,
      ctx,
      setup,
      dispose: () => {
        clearTimeout(expiry)
        ctx.window.off('closed', clear)
        draft.key?.fill(0)
      },
    }
    ctx.window.once('closed', clear)
    this.draft = draft
    return setup
  }
  private async verify(ctx: WindowContext, id: string, phrase: string) {
    const draft = this.findDraft(ctx, id)
    if (draft.setup.step !== 'enter') throw Error('Choose a sync folder first.')
    const key = decodePhrase(phrase)
    try {
      const dest = await identify(draft.folder, key)
      const records = await readFolder(dest, key, newDevice())
      this.findDraft(ctx, id)
      draft.key = Buffer.from(key)
      draft.preview = { group: dest.group, stamp: records.stamp }
      draft.setup = { ...draft.setup, step: 'join', counts: totals(live(records.others)) }
      return draft.setup
    } finally {
      key.fill(0)
    }
  }
  private async connect(ctx: WindowContext, id: string, remember: boolean) {
    const draft = this.findDraft(ctx, id)
    if (!draft.key || draft.setup.step === 'enter' || this.config)
      throw Error('Check your Recovery Card and try again.')
    const { folder } = draft
    // Setup can expire or be dismissed while a provider is hydrating its
    // files. The approval grants one connection its own short-lived key.
    const key = Buffer.from(draft.key)
    let engine: SyncEngine | undefined
    try {
      const wrapped = await wrap(key, remember)
      this.findDraft(ctx, id)
      engine =
        draft.setup.step === 'new'
          ? await SyncEngine.create(this.hooks, folder, key)
          : await SyncEngine.join(this.hooks, folder, key)
      if (draft.setup.step === 'join') {
        this.findDraft(ctx, id)
        const { waiting } = await engine.run(true, undefined, draft.preview)
        if (waiting) throw Error('Save changes in the affected tabs and close them before connecting.')
      }
      if (this.quit) throw Error('Reopen Settings to finish connecting.')
      this.save({ ...engine.identity, wrapped, paused: false })
      this.engine = engine
      this.clearDraft()
      this.startWatch()
    } catch (error) {
      engine?.close()
      throw error
    } finally {
      key.fill(0)
    }
  }
  private async unlock(phrase: string, remember: boolean) {
    if (!this.config || this.engine) throw Error('Choose a sync folder first.')
    const key = decodePhrase(phrase)
    try {
      const engine = await SyncEngine.resume(this.hooks, this.config, key)
      try {
        this.save({ ...this.config, wrapped: await wrap(key, remember) })
        this.engine = engine
        this.startWatch()
      } catch (error) {
        engine.close()
        throw error
      }
    } finally {
      key.fill(0)
    }
  }
  private stop() {
    if (existsSync(this.file)) unlinkSync(this.file)
    this.stopWatch()
    this.engine?.close()
    this.engine = undefined
    this.clearDraft()
    if (this.config) {
      try {
        unlinkSync(localFile(this.home, this.config.writer))
      } catch {
        /* May already be removed. */
      }
    }
    this.config = undefined
    this.show('off')
  }
  private async saveCard(ctx: WindowContext, image: string, id?: string) {
    const folder = id ? this.findDraft(ctx, id).folder : this.config?.folder
    if (
      !folder ||
      (!id && !this.engine) ||
      typeof image !== 'string' ||
      image.length > 4_000_000 ||
      !image.startsWith('data:image/png;base64,')
    )
      throw Error('Open your Recovery Card again.')
    const picture = Buffer.from(image.slice(22), 'base64')
    if (!picture.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
      throw Error('Could not draw the Recovery Card.')
    const { canceled, filePath } = await dialog.showSaveDialog(ctx.window, {
      title: 'Save Your Recovery Card',
      defaultPath: join(app.getPath('downloads'), 'Arc Rebuilt Recovery Card.png'),
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    })
    if (canceled || !filePath) return false
    const parent = await realpath(dirname(filePath))
    const path = relative(folder, parent)
    if (!(path === '..' || path.startsWith('..' + sep) || isAbsolute(path)))
      throw Error('Save the Recovery Card outside the encrypted sync folder.')
    if (!filePath.toLowerCase().endsWith('.png'))
      throw Error('Use a .png filename for your Recovery Card.')
    atomicWrite(filePath, picture)
    return true
  }
  reviewSwitch(store: WorkspaceStore) {
    // Bind approval to the connection shown at review time. Neither the
    // folder nor the sync identity belongs in the import worker or UI.
    const reviewed = this.config && !this.config.paused ? this.config : undefined
    return {
      enabled: !!reviewed,
      publish: <T>(share: boolean, live: () => boolean, commit: (paused: boolean) => T) =>
        this.serial(async () => {
          if (store !== this.store || this.quit || !live()) throw Error('The switch is closed.')
          const active = this.config
          if (!active || active.paused || (reviewed === active && share)) return commit(false)
          // No refresh can be running in this queue. Persist the pause before
          // making any imported links visible, even if the app immediately exits.
          this.save({ ...active, paused: true })
          try {
            this.startWatch()
            return commit(true)
          } catch (error) {
            this.save(active)
            this.startWatch()
            throw error
          }
        }),
    }
  }

  handle(ctx: WindowContext, action: SyncRequest): Promise<SyncReply> {
    return this.serial(async () => {
      const reply = (extra: Partial<SyncReply> = {}): SyncReply => ({ status: this.state, ...extra })
      if (ctx.store !== this.store || ctx.options.mode !== 'settings' || ctx.window.isDestroyed())
        throw Error('Open Settings → Account to manage sync.')
      try {
        if (action.op === 'status')
          return reply({ canRemember: this.state.phase === 'locked' ? await canRemember() : undefined })
        if (action.op === 'cancel') {
          if (this.draft?.ctx === ctx && this.draft.id === action.id) this.clearDraft()
          return reply()
        }
        if (!ctx.window.isFocused()) throw Error('Activate the Settings window and try again.')
        switch (action.op) {
          case 'choose':
            return reply({ setup: await this.choose(ctx) })
          case 'verify':
            return reply({ setup: await this.verify(ctx, action.id, action.phrase) })
          case 'start':
            await this.connect(ctx, action.id, action.remember === true)
            break
          case 'unlock':
            await this.unlock(action.phrase, action.remember === true)
            break
          case 'showCard':
            if (!this.engine) throw Error('Unlock sync to view the Recovery Card.')
            return reply({ phrase: this.engine.recoveryPhrase() })
          case 'saveCard':
            return reply({ saved: await this.saveCard(ctx, action.image, action.id) })
          case 'stop':
            this.stop()
            break
          case 'pause':
          case 'resume':
            if (this.config && this.engine) {
              this.save({ ...this.config, paused: action.op === 'pause' })
              this.startWatch()
            }
            break
          case 'apply':
          case 'run':
            await this.refresh(true, action.op === 'apply' ? action.token : undefined)
            if (action.op === 'apply' && this.state.phase === 'waiting')
              return reply({
                error:
                  this.state.review?.token !== action.token
                    ? 'The list has changed. Review the new list before applying.'
                    : 'The pages stayed open. Save any edits before trying again.',
              })
            break
        }
        return reply()
      } catch (error) {
        return reply({ error: failure(error) })
      }
    })
  }
}
let service: SidebarSync | undefined
export function startSidebarSync(home: string, store: WorkspaceStore) {
  service = new SidebarSync(home, store)
}
export function reviewSwitchSync(store: WorkspaceStore) {
  return service?.reviewSwitch(store)
}

export function syncFocusChanged() {
  service?.focusChanged()
}
export function syncRequest(ctx: WindowContext, action: SyncRequest) {
  if (!service) throw Error('Sync is not ready.')
  return service.handle(ctx, action)
}
