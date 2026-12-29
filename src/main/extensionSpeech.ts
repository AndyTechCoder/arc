import { app, WebContentsView, type Session } from 'electron'
import { join } from 'node:path'
import { type SpeechLine, type SpeechVoice, type SpokenEvent } from '../shared/speech'
import { extensionHost, addExtensionMethod } from './extensionHost'
import { trackExtensionPermission } from './extensionPermissions'
import { SpeechQueue, type SpeechChange, speechRequest } from './speechQueue'
import type { WorkspaceStore } from './storage'

const documentURL =
  'data:text/html,' +
  encodeURIComponent(
    '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>Local Speech</title>',
  )
type Playing = { id: number; notify: SpeechChange; started: boolean; paused: boolean }
type Surface = {
  view: WebContentsView
  loading: Promise<void>
  ready: () => void
  quit: () => void
  voices?: SpeechVoice[]
}

// A transient, sandboxed local document keeps an utterance playing when
// the popup goes away. It never navigates to an extension or a website.
class Speaker {
  private surface?: Surface
  private unused?: NodeJS.Timeout
  private current?: Playing
  private nextId = 0
  private timer?: NodeJS.Timeout
  constructor(private changed: () => void) {}

  private end(surface: Surface) {
    if (this.surface !== surface) return
    this.surface = undefined
    app.off('will-quit', surface.quit)
    surface.ready()
    const page = surface.view.webContents
    // On teardown Electron can clear the view’s reference to its
    // WebContents before emitting the destruction event.
    if (page && !page.isDestroyed()) page.close()
    if (this.current)
      this.event(this.current.id, { type: 'error', errorMessage: 'The local speech service closed.' })
  }

  idle() {
    clearTimeout(this.unused)
    this.unused = undefined
    if (this.surface && !this.current) {
      this.unused = setTimeout(() => {
        if (this.surface && !this.current) this.end(this.surface)
      }, 30000)
      this.unused.unref()
    }
  }

  private prepare() {
    clearTimeout(this.unused)
    if (this.surface) return this.surface
    const view = new WebContentsView({
      webPreferences: {
        partition: 'arc-local-speech',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        autoplayPolicy: 'no-user-gesture-required',
        backgroundThrottling: false,
        preload: join(__dirname, 'speaker.cjs'),
      },
    })
    const page = view.webContents
    let resolve!: () => void
    const promise = new Promise<void>((ready) => {
      resolve = ready
    })
    const surface: Surface = {
      view,
      loading: promise,
      quit: () => {
        this.current = undefined
        clearTimeout(this.timer)
        this.end(surface)
      },
      ready: () => {
        clearTimeout(timer)
        resolve()
      },
    }
    const timer = setTimeout(() => this.end(surface), 10000)
    timer.unref()
    this.surface = surface
    app.once('will-quit', surface.quit)
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-navigate', (e) => e.preventDefault())
    page.on('will-redirect', (e) => e.preventDefault())
    page.once('destroyed', () => this.end(surface))
    page.once('render-process-gone', () => this.end(surface))
    page.ipc.on('arc:speech:voices', (e, voices: SpeechVoice[]) => {
      if (this.surface !== surface || e.senderFrame !== page.mainFrame || !Array.isArray(voices)) return
      const prior = surface.voices
      surface.voices = voices.filter(
        (v) => v.remote === false && typeof v.voiceName === 'string' && typeof v.lang === 'string',
      )
      surface.ready()
      if (prior && JSON.stringify(prior) !== JSON.stringify(surface.voices)) this.changed()
    })
    page.ipc.on('arc:speech:event', (e, id: number, event: SpokenEvent) => {
      if (this.surface === surface && e.senderFrame === page.mainFrame) this.event(id, event)
    })
    void page.loadURL(documentURL).catch(() => this.end(surface))
    return surface
  }

  async voices() {
    const surface = this.prepare()
    await surface.loading
    this.idle()
    return surface.voices ?? []
  }

  private event(id: number, event: SpokenEvent) {
    const current = this.current
    if (!current || current.id !== id) return
    clearTimeout(this.timer)
    if (['error', 'end', 'cancelled', 'interrupted'].includes(event.type)) this.current = undefined
    current.notify(event)
  }

  play(line: SpeechLine, notify: SpeechChange) {
    const surface = this.prepare()
    const entry: Playing = { id: ++this.nextId, notify, started: false, paused: false }
    this.current = entry
    const page = surface.view.webContents
    const start = () => {
      if (entry !== this.current || entry.paused || entry.started || !surface.voices) return
      if (!surface.voices.length) {
        this.event(entry.id, { type: 'error', errorMessage: 'No local system voice is available.' })
        return
      }
      entry.started = true
      // A hung voice service must not hold subsequent requests forever.
      this.timer = setTimeout(() => this.end(surface), 20000)
      this.timer.unref()
      page.send('arc:speech:read', entry.id, line)
    }
    void surface.loading.then(start)
    return (op: 'pause' | 'resume' | 'stop') => {
      if (this.current !== entry) return
      if (op === 'stop') {
        this.current = undefined
        clearTimeout(this.timer)
      }
      entry.paused = op === 'pause'
      if (entry.paused) clearTimeout(this.timer)
      if (entry.started && !page.isDestroyed()) page.send('arc:speech:control', entry.id, op)
      else if (op === 'resume') start()
    }
  }
}

export function bindExtensionSpeech(ses: Session, workspace: WorkspaceStore, profile: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const activeProfile = () => workspace.data.profiles.some((p) => p.id === profile)
  const { permitted, access, accessChanged } = trackExtensionPermission(ses, 'tts', (id) =>
    queue.stop(id, true),
  )
  const speaker = new Speaker(() => {
    if (!activeProfile()) return
    for (const ext of ses.extensions.getAllExtensions())
      if (ext.manifest.manifest_version === 3 && permitted(ext))
        router.sendEvent(ext.id, 'tts.onVoicesChanged')
  })
  const queue = new SpeechQueue(
    (line, notify) => speaker.play(line, notify),
    () => speaker.idle(),
  )
  addExtensionMethod(ses, 'arc.speech', async (ext, op, token, text, options) => {
    if (ext.manifest.manifest_version !== 3 || !activeProfile())
      throw Error('This API requires the tts permission.')
    const grant = access(ext)
    const owner = ext.id
    switch (op) {
      case 'voices': {
        const voices = await speaker.voices()
        grant.check()
        if (!activeProfile()) throw Error('This Profile is no longer available.')
        return voices
      }
      case 'speaking':
        return queue.speaking(owner)
      case 'pause':
        return queue.pause(owner)
      case 'resume':
        return queue.resume(owner)
      case 'stop':
        return queue.stop(owner)
      case 'speak': {
        if (token !== undefined && (typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token)))
          throw Error('Invalid speech event identifier.')
        const request = speechRequest(owner, text, options, (event, final) => {
          if (token)
            setImmediate(() => {
              if (grant.current() && activeProfile())
                router.sendEvent(owner, 'tts.onEvent', token, event, final)
            })
        })
        return queue.speak(request)
      }
      default:
        throw Error('Unknown speech operation.')
    }
  })
  return accessChanged
}
