import {
  languageCode,
  languageName,
  targetLanguage,
  translationRoute,
  translationPolicy,
  type PageLanguage,
  type TranslationBatch,
  type TranslationTask,
} from '../../shared/languages'
import { webURL } from '../../shared/urls'
import {
  current,
  dismiss,
  get,
  liveViews,
  present,
  request,
  toast,
  update,
  type BrowserState,
} from '../store'
import type { Page } from '../../shared/types'

type Session = {
  job: string
  document: string
  from: string
  to: string
  profile?: string
  origin?: string
  automatic: boolean
  finished?: boolean
  engine?: Engine
  idle?: ReturnType<typeof setTimeout>
}
const sessions = new Map<string, Session>()
const send = (id: string, task: TranslationTask) =>
  liveViews
    .get(id)
    ?.send('translation', task)
    .catch(() => {})

class Engine {
  // A worker only sees text strings and verified model buffers. It has no
  // access to the guest DOM, the Electron bridge, cookies or Profile data.
  private worker = new Worker('./translate/translator-worker.js')
  private sequence = 0
  private pending?: { id: number; resolve: (v: unknown) => void; reject: () => void }
  private terminated = false
  private loaded = false
  get available() {
    return this.loaded && !this.terminated && !this.pending
  }
  constructor() {
    this.worker.onmessage = ({ data }) => {
      const pending = this.pending
      if (!pending || data?.id !== pending.id) return
      this.pending = undefined
      if (data.error) pending.reject()
      else pending.resolve(data.result)
    }
    this.worker.onerror = () => this.dispose()
  }
  dispose() {
    this.terminated = true
    this.worker.terminate()
    this.pending?.reject()
    this.pending = undefined
  }
  private call(name: string, args: unknown[], transfer: ArrayBuffer[] = []) {
    return new Promise<unknown>((resolve, reject) => {
      if (this.terminated || this.pending) return reject(Error('Translation paused'))
      const id = ++this.sequence
      const timer = setTimeout(() => this.dispose(), 60_000)
      this.pending = {
        id,
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: () => {
          clearTimeout(timer)
          reject(Error('Language model unavailable'))
        },
      }
      this.worker.postMessage({ name, id, args }, transfer)
    })
  }
  async process(
    { from, to }: Pick<Session, 'from' | 'to'>,
    lines: string[],
    inline: readonly number[] = [],
  ) {
    const models = translationRoute(from, to)
    if (!models.length) throw Error('Language pair unavailable')
    if (!this.loaded) {
      if (this.terminated) throw Error('Translation paused')
      // Model verification can run while the worker starts WebAssembly.
      // Keep pivot pairs sequential so only one pack is in transit.
      const ready = this.call('initialize', [{ cacheSize: 0, useNativeIntGemm: false }])
      for (const pair of models) {
        if (this.terminated) throw Error('Translation paused')
        const [pack] = await Promise.all([request('translationPack', pair), ready])
        const unpack = (bytes: Uint8Array) =>
          bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
            ? (bytes.buffer as ArrayBuffer)
            : bytes.slice().buffer
        const model = unpack(pack.model),
          shortlist = unpack(pack.shortlist),
          vocabs = pack.vocabs.map(unpack)
        await this.call(
          'loadTranslationModel',
          [pair, { model, shortlist, vocabs }],
          [model, shortlist, ...vocabs],
        )
      }
      this.loaded = true
    }
    const translated = (await this.call('translate', [
      {
        models,
        texts: lines.map((text, index) => ({
          text,
          html: inline.includes(index),
          qualityScores: false,
        })),
      },
    ])) as { target: { text: string } }[]
    if (translated.length !== lines.length) throw Error('Incomplete result')
    return translated.map(({ target }) => target.text.trim())
  }
}

// A selection must not share the page's pending job or update its DOM.
// Release model memory on every change of language or dismissal.
export function translateText(text: string, from: string, to: string) {
  const engine = new Engine()
  const lines = text.split(/(\n+)/)
  const segments = lines.filter((line) => line.trim())
  const result = engine.process({ from, to }, segments).then((values) => {
    let index = 0
    return lines.map((line) => (line.trim() ? values[index++] : line)).join('')
  })
  return { result, dispose: () => engine.dispose() }
}

// An idle engine holds the verified model for up to 45 seconds. Lend
// it exclusively to another article from the same origin and Profile.
// The per-document queue, translations and undo map stay in their guest.
function engineFor(session: Session) {
  if (session.profile && session.origin) {
    for (const prior of sessions.values()) {
      if (
        prior === session ||
        prior.profile !== session.profile ||
        prior.origin !== session.origin ||
        prior.from !== session.from ||
        prior.to !== session.to ||
        !prior.idle ||
        !prior.finished ||
        !prior.engine?.available
      )
        continue
      clearTimeout(prior.idle)
      prior.idle = undefined
      const engine = prior.engine
      prior.engine = undefined
      return engine
    }
  }
  return new Engine()
}

export function forgetTranslationModels() {
  // Existing translations can remain on the screen. A future page
  // must obtain a fresh pack after Remove Downloads.
  for (const session of sessions.values()) session.profile = undefined
}

export function disposeTranslation(id: string) {
  const state = sessions.get(id)
  if (!state) return
  clearTimeout(state.idle)
  sessions.delete(id)
  state.engine?.dispose()
}

function set(id: string, doc: string, patch: Partial<PageLanguage>) {
  update((s) => {
    const language = s.awake[id]?.language
    if (language?.document === doc) Object.assign(language, patch)
  })
}
export function original(id: string, announce = true) {
  const language = get().awake[id]?.language
  if (!language) return
  disposeTranslation(id)
  void send(id, { document: language.document, op: 'original' })
  set(id, language.document, { translated: undefined, pending: undefined })
  if (announce) toast('Translated back to ' + languageName(language.code))
}

function profileForPage(s: BrowserState, page?: Page) {
  const id = page && s.awake[page.id]?.profileId
  return s.data.profiles.find((p) => p.id === id) ?? current(s).profile
}
export function defaultLanguage(s: BrowserState = get(), page = current(s).page) {
  return targetLanguage(s.data.settings, navigator.language, profileForPage(s, page))
}
// The page supplies a language, never its Profile's permission state.
// A later change or navigation invalidates a request still in flight.
export function watchTranslationOffers(id: string, document: string, profileId: string) {
  let sequence = 0
  function refresh() {
    const current = ++sequence
    const language = get().awake[id]?.language
    if (language?.document !== document) return
    // Rechecking a known setting should not blink the toolbar icon. Hold
    // automatic work until we know the current value for this Profile.
    if (language.offers && !language.checked)
      set(id, document, { offers: { ...language.offers, checking: true } })
    void request('translationOffers', profileId)
      .catch(() => false)
      .then((allowed) => {
        const status = get().awake[id]
        if (
          sequence !== current ||
          status?.profileId !== profileId ||
          status.language?.document !== document
        )
          return
        set(id, document, { offers: { allowed } })
        if (!allowed && status.language.pending && sessions.get(id)?.automatic) original(id, false)
      })
  }
  const off = window.arc.on('extensionsChanged', (changed) => {
    if (profileId === changed) refresh()
  })
  refresh()
  return () => {
    sequence++
    off()
  }
}

function policy(s: BrowserState, page: Page) {
  if (!s.awake[page.id]?.language?.offers?.allowed) return
  const code = s.awake[page.id]?.language?.code
  const host = webURL(page.url)?.hostname
  if (code && host)
    return translationPolicy(s.data.settings, profileForPage(s, page), code, host, navigator.language)
  return undefined
}
export function translationAvailable(s: BrowserState, page?: Page) {
  const lang = page && s.awake[page.id]?.language
  return !!(page && lang && webURL(page.url) && (lang.translated || lang.pending || policy(s, page)))
}

// A restored or background page has to become the active, visible
// document first. Do this once per document so that Use Original, Cancel
// and failed downloads stick across focus changes and tab switches.
export function considerTranslation(id: string, document: string) {
  const s = get()
  const { page, status } = current(s)
  const lang = status?.language
  if (
    page?.id !== id ||
    !s.focused ||
    lang?.document !== document ||
    lang.checked ||
    lang.offers === undefined ||
    lang.offers.checking ||
    !lang.code ||
    !profileForPage(s, page).translation?.automatic ||
    status?.elsewhere ||
    !liveViews.has(id)
  )
    return
  const choice = policy(s, page)
  set(id, document, { checked: true })
  if (!lang.pending && !lang.translated && choice?.automatic && s.options.mode !== 'incognito')
    void translate(page, choice.target, true)
}

// The page menu always names the target language. Invoking it on
// an already translated page should offer Use Original without first
// restoring, retranslating or losing changes that the site made.
export function translateFromMenu(page: Page, to: string) {
  const { page: active, status } = current()
  if (active?.id !== page.id || status?.language?.pending) return
  if (status?.language?.translated !== to) {
    void translate(page, to)
    return
  }
  const pane = document.querySelector('.page-frame.visible[data-page="' + CSS.escape(page.id) + '"]')
  const toolbar = pane?.querySelector('.translate-button')
  const sidebar = document.querySelector('.sidebar .translation-available')
  const button = [toolbar, sidebar].find((item) => {
    if (!item || !item.checkVisibility({ visibilityProperty: true })) return false
    const box = item.getBoundingClientRect()
    return box.width > 0 && box.left >= 0 && box.right <= innerWidth
  })
  const box = pane?.querySelector('.web-container')?.getBoundingClientRect()
  present(
    { kind: 'translate', id: page.id },
    button ?? {
      x: box?.left ?? 0,
      y: box?.top ?? 30,
      width: box?.width ?? innerWidth,
      height: 0,
    },
  )
}

export async function translate(page: Page, to = defaultLanguage(get(), page), automatic = false) {
  const lang = get().awake[page.id]?.language
  if (!lang || !webURL(page.url)) return toast('Translation error (page unavailable)')
  if (!automatic && get().panel?.kind === 'translate') dismiss()
  let from = lang.code
  if (!from) {
    const { languages } = await import('../../shared/languages')
    const source = await request('menu', {
      items: languages.filter((c) => c !== to).map((code) => ({ id: code, label: languageName(code) })),
    })
    if (!source || !languageCode(source) || get().awake[page.id]?.language?.document !== lang.document)
      return
    from = source
  }
  if (from === to) {
    if (lang.translated || lang.pending) original(page.id)
    else toast('This page is already in ' + languageName(from) + '.')
    return
  }
  if (!translationRoute(from, to).length) return
  disposeTranslation(page.id)
  const job = crypto.randomUUID()
  const state = get()
  const profile = state.options.mode === 'browser' ? state.awake[page.id]?.profileId : undefined
  sessions.set(page.id, {
    job,
    document: lang.document,
    automatic,
    from,
    to,
    profile,
    origin: webURL(page.url)?.origin,
  })
  set(page.id, lang.document, { pending: to, translated: undefined, code: from, checked: true })
  void send(page.id, { op: 'begin', document: lang.document, job, from })
}

export async function translateBatch(id: string, batch: TranslationBatch) {
  const session = sessions.get(id)
  if (!session || session.job !== batch.job || session.document !== batch.document) return
  const active = () =>
    sessions.get(id) === session && get().awake[id]?.language?.document === batch.document
  clearTimeout(session.idle)
  session.idle = undefined
  try {
    if (!batch.lines.length) throw Error('No translatable text')
    session.engine ??= engineFor(session)
    const results = await session.engine.process(session, batch.lines, batch.inline)
    if (!active()) return
    session.finished = !batch.more
    session.idle = setTimeout(() => {
      session.engine?.dispose()
      session.engine = undefined
    }, 45_000)
    void send(id, { op: 'apply', document: batch.document, job: session.job, results })
    if (batch.initial) {
      set(id, batch.document, { translated: session.to, pending: undefined })
      if (current().page?.id === id) toast('Translated to ' + languageName(session.to))
    }
  } catch {
    if (!active()) return
    original(id, false)
    if (current().page?.id === id)
      toast(
        batch.lines.length
          ? 'Translation error (language pack unavailable)'
          : 'Translation error (no text)',
      )
  }
}
