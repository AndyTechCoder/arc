import type { SpeechLine, SpokenEvent } from '../shared/speech'

type Action = 'stop' | 'resume' | 'pause'
export type SpeechChange = (event: SpokenEvent) => void
type Player = (line: SpeechLine, notify: SpeechChange) => (op: Action) => void
type Request = {
  owner: string
  line: SpeechLine
  enqueue: boolean
  desired: string[]
  report: (event: SpokenEvent | undefined, final: boolean) => void
}
type Active = Request & { control?: (op: Action) => void }

function string(value: unknown, field: string) {
  if (value === undefined) return
  if (typeof value === 'string' && value.length <= 256) return value
  throw Error('Invalid ' + field + '.')
}

function number(value: unknown, field: string, min: number, max: number) {
  if (value === undefined) return
  if (typeof value === 'number' && value >= min && value <= max) return value
  throw Error('Invalid ' + field + '.')
}

function events(value: unknown) {
  if (value === undefined) return []
  if (
    !Array.isArray(value) ||
    value.length > 32 ||
    !value.every((e) => typeof e === 'string' && e.length < 64)
  )
    throw Error('Invalid speech events.')
  return value as string[]
}

export function speechRequest(
  owner: string,
  text: unknown,
  options: unknown,
  report: Request['report'],
): Request {
  if (typeof text !== 'string') throw Error('Expected text to speak.')
  if (Buffer.byteLength(text) > 32768) throw Error('Utterance length is too long.')
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw Error('Invalid speech options.')
  const o = options as Record<string, unknown>
  if (o.enqueue !== undefined && typeof o.enqueue !== 'boolean') throw Error('Invalid enqueue setting.')
  const lang = string(o.lang, 'lang')
  if (lang) {
    try {
      Intl.getCanonicalLocales(lang)
    } catch {
      throw Error('Invalid lang.')
    }
  }
  if (string(o.extensionId, 'extensionId')) throw Error('Only local system voices are available.')
  // The obsolete gender hint and requiredEventTypes do not prevent
  // fallback when there is no voice with all the requested capabilities.
  string(o.gender, 'gender')
  events(o.requiredEventTypes)
  return {
    owner,
    line: {
      text,
      lang,
      voiceName: string(o.voiceName, 'voiceName'),
      rate: number(o.rate, 'rate', 0.1, 10),
      pitch: number(o.pitch, 'pitch', 0, 2),
      volume: number(o.volume, 'volume', 0, 1),
    },
    enqueue: !!o.enqueue,
    desired: events(o.desiredEventTypes),
    report,
  }
}

function deliver(item: Request, event: SpokenEvent, final: boolean) {
  if (!item.desired.length || item.desired.includes(event.type)) item.report(event, final)
  // Even a filtered terminal event has to release the caller's listener.
  else if (final) item.report(undefined, true)
}

// A Profile shares one local speaker. Packages cannot cancel, pause or
// find out about another package's speech. A disabled package releases
// all of its lines, including any that have not yet started.
export class SpeechQueue {
  private waiting: Request[] = []
  private active?: Active
  private paused = new Set<string>()
  constructor(
    private play: Player,
    private idle: () => void,
  ) {}

  speaking(owner: string) {
    return this.active?.owner === owner
  }

  get busy() {
    return !!this.active || !!this.waiting.length
  }

  speak(request: Request) {
    const owner = request.owner
    const replace = !request.enqueue
    const count = this.waiting.filter((r) => !replace || r.owner !== owner).length
    if (count >= 128) throw Error('Speech queue is full.')
    if (replace) this.clear(owner, true)
    this.waiting.push(request)
    this.next()
  }

  private clear(owner: string, report: boolean) {
    const current = this.active
    if (current?.owner === owner) {
      this.active = undefined
      current.control?.('stop')
      if (report) deliver(current, { type: 'interrupted' }, true)
    }
    const before = this.waiting
    this.waiting = before.filter((item) => item.owner !== owner)
    if (report)
      for (const item of before) if (item.owner === owner) deliver(item, { type: 'cancelled' }, true)
  }

  stop(owner: string, unload = false) {
    this.paused.delete(owner)
    this.clear(owner, !unload)
    this.next()
  }

  pause(owner: string) {
    if (this.paused.has(owner)) return
    this.paused.add(owner)
    if (this.active?.owner === owner) this.active.control?.('pause')
  }

  resume(owner: string) {
    if (!this.paused.delete(owner)) return
    if (this.active?.owner === owner) this.active.control?.('resume')
    this.next()
  }

  private next() {
    if (this.active) return
    const at = this.waiting.findIndex((item) => !this.paused.has(item.owner))
    if (at < 0) {
      this.idle()
      return
    }
    const [item] = this.waiting.splice(at, 1)
    const active: Active = item
    this.active = active
    const notify: SpeechChange = (event) => {
      if (this.active !== active) return
      const final =
        event.type === 'error' ||
        event.type === 'end' ||
        event.type === 'interrupted' ||
        event.type === 'cancelled'
      if (final) this.active = undefined
      deliver(active, event, final)
      if (final) this.next()
    }
    try {
      active.control = this.play(item.line, notify)
    } catch {
      notify({ type: 'error', errorMessage: 'Could not start speech.' })
    }
  }
}
