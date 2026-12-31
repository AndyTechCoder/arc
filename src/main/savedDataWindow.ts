import { shortcutCode } from '../shared/shortcutCode'
import { lstatSync, realpathSync } from 'node:fs'
import { invalidAddressFile } from './addressImport'
import { appKit } from './appKit'
import { readRegular, directoryName } from './arcSwitch/files'
import { selectedFileStamp } from './arcSwitch/webData'
import { csvLimit, invalidCsv } from './passwordExport'
import { app, BrowserWindow, nativeTheme, powerMonitor, session, dialog } from 'electron'
import { join, basename, dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import type { Requests } from '../shared/bridge'
import type { ManagerRequest, ManagerView, ManagerInfo, SignInDestination } from '../shared/savedData'
import type { WindowContext } from './windows'
import { Vault } from './vault'
import type { SignIn } from './httpChallenge'
import { managerForPage } from '../shared/settingsManager'

export interface FillTarget {
  restriction: () => string | undefined
  destination: import('../shared/formFields').FillDestination
  live: () => boolean
  send: (values: import('../shared/formFields').FieldValues) => Promise<boolean>
}
interface SignInTarget {
  destination: SignInDestination
  signal: AbortSignal
  live: () => boolean
  closed: (answer?: SignIn | 'manual') => void
}

const open = new Map<string, { window: BrowserWindow; choosing: boolean }>()

// An existing manager belongs to its original window and request. Leave
// manual sign-in available instead of transferring focus or a callback.
export function canChooseSignIn(ctx: WindowContext, profileId: string) {
  return !open.has(profileId) && ctx.library.hasProtectedData(profileId)
}

export function closeManager(profileId: string) {
  const win = open.get(profileId)?.window
  if (win && !win.isDestroyed()) win.destroy()
}

export function openManager(ctx: WindowContext, input: Requests['openManager'][0], fill?: FillTarget) {
  openTrustedManager(ctx, input, fill)
}

// The browser process creates this request after the user chooses
// “Use Saved Password…” in an HTTP authentication sheet. No general
// renderer IPC can supply an origin or a reply callback.
export function chooseSignIn(
  ctx: WindowContext,
  profileId: string,
  destination: SignInDestination,
  signal: AbortSignal,
  live: () => boolean,
) {
  return new Promise<SignIn | 'manual' | undefined>((resolve) => {
    if (signal.aborted || !live()) return resolve(undefined)
    const opened = openTrustedManager(
      ctx,
      { profileId, section: 'passwords' },
      { destination, signal, live, closed: resolve },
    )
    if (!opened) resolve(undefined)
  })
}

export function openSettingsManager(ctx: WindowContext, pageId: string) {
  if (ctx.options.mode !== 'browser' || ctx.store !== ctx.shared) return false
  const input = managerForPage(ctx.store.data, ctx.state, pageId)
  return !!input && !!openTrustedManager(ctx, input, undefined, 'page')
}

type ImportSource = {
  directory: string
  root?: string
  addressFile?: () => string | undefined
}

export function openImportedManager(
  ctx: WindowContext,
  profileId: string,
  section: 'passwords' | 'addresses',
  origin: ImportSource,
) {
  return openTrustedManager(ctx, { profileId, section }, undefined, 'switch', origin)
}

async function pickDataFile(
  win: BrowserWindow,
  addresses: boolean,
  profileName: string,
  origin?: ImportSource,
) {
  const directory = origin?.directory
  const { canceled, filePaths } = await dialog.showOpenDialog(
    win,
    addresses
      ? {
          title: 'Choose address data for ' + profileName,
          buttonLabel: 'Choose Web Data',
          properties: ['openFile', 'showHiddenFiles'],
          defaultPath: join(
            origin?.root ?? join(app.getPath('appData'), 'Arc'),
            'User Data',
            directory && directoryName(directory) ? directory : 'Default',
            'Web Data',
          ),
          message:
            'Quit Arc, then select Web Data from the Profile’s User Data folder. Only saved local addresses are eligible.',
        }
      : {
          title: 'Choose a password export for ' + profileName,
          buttonLabel: 'Choose CSV',
          properties: ['openFile'],
          filters: [{ name: 'Password export', extensions: ['csv'] }],
          message:
            'Choose a password CSV you exported yourself. After unlocking this Profile, review the number of passwords to import.',
        },
  )
  return canceled ? undefined : filePaths[0]
}

function liveAddressFile(path: string) {
  if (!appKit?.arcRunning?.()) return false
  const root = join(app.getPath('appData'), 'Arc', 'User Data')
  if (resolve(path).startsWith(root + '/')) return true
  if (!lstatSync(root, { throwIfNoEntry: false })) return false
  return realpathSync(path).startsWith(realpathSync(root) + '/')
}

function chosenFile(path: string, addresses: boolean) {
  const stat = lstatSync(path, { bigint: true })
  const invalid = addresses
    ? !/^Web Data(?:\.sqlite)?$/i.test(basename(path)) || stat.size > 1024 * 1024 * 1024
    : !/\.csv$/i.test(path) || stat.size > csvLimit
  if (invalid || !stat.isFile() || !stat.size) throw Error('Choose a regular file.')
  return selectedFileStamp(stat)
}

// No site code, sidebar preload, browser history, disk cache or extensions
// share this window. Its IPC handlers are attached to its own main frame.
function openTrustedManager(
  ctx: WindowContext,
  { profileId, section }: Requests['openManager'][0],
  fill?: FillTarget | SignInTarget,
  source: 'preferences' | 'switch' | 'page' = 'preferences',
  origin?: ImportSource,
) {
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (
    ctx.options.mode !== (fill || source !== 'preferences' ? 'browser' : 'settings') ||
    ctx.store !== ctx.shared ||
    !ctx.window.isFocused() ||
    !profile ||
    (section !== 'passwords' && section !== 'cards' && section !== 'addresses')
  )
    return
  const challenge = fill && 'signal' in fill ? fill : undefined
  const entry = open.get(profileId)
  const existing = entry?.window
  if (existing && !existing.isDestroyed()) {
    if (challenge || entry.choosing) return
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return true
  }

  const key = 'protected-data-' + profileId
  const vault = new Vault(
    profileId,
    {
      read: () => ctx.library.get<unknown>(key, undefined),
      save: (value) => ctx.library.put(key, value),
    },
    fill?.destination,
  )
  const dark = nativeTheme.shouldUseDarkColors
  const directory = origin?.directory
  const addressFile = source === 'switch' && section === 'addresses' ? origin?.addressFile : undefined
  const info: ManagerInfo = {
    section,
    profile: profile.name,
    dark,
    fromSwitch: source === 'switch',
    addressDirectory: addressFile?.() ? directory : undefined,
    destination: fill?.destination,
  }
  const partition = 'local-data-' + randomUUID()
  const isolated = session.fromPartition(partition, { cache: false })
  const location = join(__dirname, 'manager.html')
  const url = pathToFileURL(location).href
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_sender, _permission, callback) => callback(false))
  isolated.webRequest.onBeforeRequest((request, done) =>
    done({ cancel: !request.url.startsWith('file:') }),
  )

  const pickerHeight =
    fill && 'offerAddress' in fill.destination && (fill.destination.offerAddress?.length ?? 0) > 4
      ? 432
      : 392
  const win = new BrowserWindow({
    title: challenge
      ? 'Sign In — ' + profile.name
      : fill
        ? 'Fill from ' + profile.name
        : (section === 'addresses'
            ? 'Addresses'
            : section === 'cards'
              ? 'Payment methods'
              : 'Password Manager') +
          ' — ' +
          profile.name,
    width: fill ? 448 : 980,
    height: challenge ? 425 : fill ? pickerHeight : 656,
    minWidth: fill ? 390 : 490,
    minHeight: fill ? 305 : 460,
    useContentSize: true,
    parent: ctx.window,
    modal: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: dark ? '#1f1f1f' : '#ffffff',
    webPreferences: {
      preload: join(__dirname, 'saved-data.cjs'),
      session: isolated,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      devTools: false,
      spellcheck: false,
      disableDialogs: true,
    },
  })
  if (process.platform === 'darwin' || process.platform === 'win32') win.setContentProtection(true)
  open.set(profileId, { window: win, choosing: !!challenge })
  const web = win.webContents
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  web.on('will-attach-webview', (e) => e.preventDefault())
  web.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown' || key.isComposing) return
    const mod = process.platform === 'darwin' ? key.meta : key.control
    const code = shortcutCode(key)
    if (mod && code === 'KeyW') {
      e.preventDefault()
      win.close()
    }
    if (mod && [key.code, code].some((k) => k === 'KeyR' || k === 'KeyP' || k === 'KeyS'))
      e.preventDefault()
  })

  let selected:
    | { path: string; addresses: boolean; signature: string; until: number; switchCopy: boolean }
    | undefined
  let confirmed: SignIn | 'manual' | undefined
  let picker = false
  let deadline: NodeJS.Timeout | undefined
  const lock = () => {
    selected = undefined
    clearTimeout(deadline)
    vault.lock()
    if (!web.isDestroyed()) web.send('entries:locked')
  }
  const reset = () => {
    clearTimeout(deadline)
    deadline = setTimeout(lock, 3 * 60_000)
    deadline.unref()
  }
  web.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && win.isFocused()) reset()
  })
  win.on('blur', lock)
  win.on('hide', lock)
  win.on('minimize', lock)
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  const valid = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
    !win.isDestroyed() &&
    !web.isDestroyed() &&
    event.sender === web &&
    event.senderFrame === web.mainFrame &&
    web.getURL() === url &&
    !!ctx.shared.data.profiles.find((p) => p.id === profileId)

  web.ipc.handle('entries:start', (event) => {
    if (!valid(event)) throw Error('Close this window and try again.')
    return info
  })
  web.ipc.handle('entries:request', async (event, command: ManagerRequest): Promise<ManagerView> => {
    const locked: ManagerView = { status: 'locked', items: [] }
    if (!valid(event)) return locked
    if (!win.isFocused() && command?.op !== 'state' && command?.op !== 'lock') {
      // A request can arrive before AppKit dispatches the blur event.
      // Drop the file selection together with all pending entries.
      lock()
      return locked
    }
    if (!win.isFocused()) vault.lock()
    reset()
    const switchCopy = command?.op === 'useSwitchAddresses'
    if (
      !fill &&
      (switchCopy || command?.op === 'choosePasswords' || command?.op === 'chooseAddresses')
    ) {
      const addresses = switchCopy || command.op === 'chooseAddresses'
      if (picker) return locked
      vault.lock()
      selected = undefined
      picker = true
      try {
        const path = switchCopy
          ? addressFile?.()
          : await pickDataFile(win, addresses, profile.name, origin)
        if (!valid(event)) return locked
        const base = await vault.request({ op: 'state' })
        if (!path)
          return switchCopy
            ? {
                ...base,
                switchCopyUnavailable: true,
                error:
                  'The original Web Data file changed or is unavailable. Choose a copy from the matching Profile.',
              }
            : base
        if (switchCopy && !win.isFocused()) return locked
        if (addresses) {
          if (
            directory &&
            basename(dirname(dirname(path))) === 'User Data' &&
            basename(dirname(path)) !== directory
          )
            return {
              ...base,
              error: 'Choose Web Data from the matching Profile folder (' + directory + ').',
            }
          if (liveAddressFile(path))
            return { ...base, error: 'Quit Arc before choosing its live Web Data file.' }
        }
        selected = {
          path,
          addresses,
          switchCopy,
          signature: chosenFile(path, addresses),
          until: Date.now() + 3 * 60_000,
        }
        reset()
        return { ...base, chosen: true }
      } catch {
        return {
          ...(await vault.request({ op: 'state' })),
          error: addresses ? invalidAddressFile : invalidCsv,
        }
      } finally {
        picker = false
      }
    }
    if (picker) return locked
    if (command?.op === 'lock' || command?.op === 'cancelImport') selected = undefined
    if (command?.op === 'fill') {
      if (!fill || !fill.live() || confirmed) {
        vault.lock()
        const reason = fill && 'restriction' in fill ? fill.restriction() : undefined
        return { ...locked, error: reason ?? 'The request changed. Close this window and try again.' }
      }
      let success = false
      try {
        if ('signal' in fill) {
          // The renderer receives only a locked view. Only Chromium's
          // pending challenge can receive the chosen pair, after close.
          confirmed = vault.selectedSignIn(command.id)
          success = !!confirmed
        } else {
          const values = vault.selectedFields(
            command.id,
            command.includeUsername,
            command.includeAddress,
          )
          if (values) success = await fill.send(values)
        }
      } catch {}
      vault.lock()
      if (success) {
        setImmediate(() => {
          if (!win.isDestroyed()) win.close()
        })
        return locked
      }
      return { ...locked, error: 'The field is no longer available. Close this window and try again.' }
    }
    const result = await vault.request(command)
    if (!valid(event) || (!win.isFocused() && result.status === 'unlocked')) {
      lock()
      return locked
    }
    if (
      selected &&
      !fill &&
      (command.op === 'create' || command.op === 'unlock') &&
      result.status === 'unlocked' &&
      !result.error
    ) {
      const file = selected
      selected = undefined
      try {
        if (
          file.until < Date.now() ||
          (file.switchCopy && addressFile?.() !== file.path) ||
          chosenFile(file.path, file.addresses) !== file.signature
        )
          return {
            ...result,
            switchCopyUnavailable: file.switchCopy,
            error: 'The selection expired or the file changed. Choose the file again.',
          }
        if (file.addresses) {
          if (liveAddressFile(file.path))
            return { ...result, error: 'Quit Arc before choosing its live Web Data file.' }
          return vault.previewAddresses(file.path)
        }
        const bytes = readRegular(file.path, csvLimit)
        if (!bytes) return { ...result, error: invalidCsv }
        return vault.previewPasswords(bytes)
      } catch {
        return { ...result, error: file.addresses ? invalidAddressFile : invalidCsv }
      }
    }
    return result
  })
  web.ipc.on('entries:close', (event, choice) => {
    if (!valid(event)) return
    if (challenge && choice === 'manual' && !confirmed && win.isFocused() && challenge.live())
      confirmed = 'manual'
    win.close()
  })

  const destroy = () => {
    confirmed = undefined
    if (!win.isDestroyed()) win.destroy()
  }
  challenge?.signal.addEventListener('abort', destroy, { once: true })
  ctx.window.once('closed', destroy)
  win.once('closed', () => {
    if (open.get(profileId)?.window === win) open.delete(profileId)
    ctx.window.off('closed', destroy)
    clearTimeout(deadline)
    powerMonitor.off('lock-screen', lock)
    powerMonitor.off('suspend', lock)
    isolated.webRequest.onBeforeRequest(null)
    vault.lock()
    if (challenge) {
      challenge.signal.removeEventListener('abort', destroy)
      challenge.closed(
        confirmed && !challenge.signal.aborted && challenge.live() ? confirmed : undefined,
      )
      confirmed = undefined
    }
  })
  web.on('render-process-gone', destroy)
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }
  })
  void win.loadFile(location).catch(destroy)
  return true
}
