import { contextBridge, ipcRenderer } from 'electron'
import type { PresentationEvent, PresentationData } from '../shared/cast'

// Runs in the document. The native constructor validates URLs and keeps
// defaultRequest compatible with Blink. No Electron objects, discovery
// results, device names or capture handles cross into this world.
function expose(receiver: boolean) {
  const Constructor = Reflect.get(window, 'PresentationRequest')
  const presentation = Reflect.get(navigator, 'presentation')
  if (!presentation || !Constructor) return
  type Connection = EventTarget & { state: string; url: string; id: string }
  type Request = {
    target: EventTarget
    resolve: (value: Connection) => void
    reject: (error: DOMException) => void
  }
  let pending: Request | undefined
  let current: Connection | undefined
  let format = 'arraybuffer'
  let status = 'closed'
  const ask = (value: unknown) =>
    document.dispatchEvent(new CustomEvent('arc-present', { detail: JSON.stringify(value) }))
  const fail = (name: string) => new DOMException('Presentation is unavailable.', name)
  function finish(op: 'close' | 'terminate', local: boolean) {
    if (!current || status !== 'connected') return
    status = op === 'close' ? 'closed' : 'terminated'
    if (local) ask({ op })
    const old = current
    current = undefined
    const event = new Event(op)
    if (op === 'close')
      Object.defineProperties(event, { reason: { value: 'closed' }, message: { value: '' } })
    old.dispatchEvent(event)
  }
  function handlers(target: EventTarget, events: string[]) {
    for (const name of events) {
      let value: EventListener | null = null
      Object.defineProperty(target, 'on' + name, {
        get: () => value,
        set: (newValue) => {
          if (value) target.removeEventListener(name, value)
          value = typeof newValue === 'function' ? newValue : null
          if (value) target.addEventListener(name, value)
        },
      })
    }
  }
  function connect(id: string, url: string) {
    const target = new EventTarget() as Connection
    const native = Reflect.get(window, 'PresentationConnection')
    if (native) Object.setPrototypeOf(target, native.prototype)
    format = 'arraybuffer'
    status = 'connected'
    const send = (value: unknown) => {
      if (current !== target || status !== 'connected') throw fail('InvalidStateError')
      if (typeof value === 'string') {
        if (value.length > 65536) throw fail('QuotaExceededError')
        ask({ op: 'data', value: { text: value } })
        return
      }
      if (value instanceof Blob) {
        if (value.size > 65536) throw fail('QuotaExceededError')
        void value.arrayBuffer().then((bytes) => {
          if (current === target) send(bytes)
        })
        return
      }
      const bytes =
        value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : ArrayBuffer.isView(value)
            ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
            : undefined
      if (!bytes) throw new TypeError('Expected a string, Blob or buffer')
      if (bytes.length > 65536) throw fail('QuotaExceededError')
      let raw = ''
      for (let i = 0; i < bytes.length; i += 4096)
        raw += String.fromCharCode(...bytes.subarray(i, i + 4096))
      ask({ op: 'data', value: { bytes: btoa(raw) } })
    }
    let last = 'connected'
    target.addEventListener('terminate', () => (last = 'terminated'))
    target.addEventListener('close', () => (last = 'closed'))
    Object.defineProperties(target, {
      id: { value: id },
      url: { value: url },
      state: { get: () => (current === target ? status : last) },
      binaryType: {
        get: () => format,
        set: (value) => {
          if (value === 'arraybuffer' || value === 'blob') format = value
        },
      },
      send: { value: send },
      close: {
        value: () => {
          if (target === current) finish('close', true)
        },
      },
      terminate: {
        value: () => {
          if (target === current) finish('terminate', true)
        },
      },
    })
    handlers(target, ['message', 'connect', 'terminate', 'close'])
    current = target
    return target
  }
  function receive(value: PresentationData) {
    if (!current) return
    let data: string | Blob | ArrayBuffer
    if ('text' in value) data = value.text
    else {
      const bytes = Uint8Array.from(atob(value.bytes), (s) => s.charCodeAt(0))
      data = format === 'blob' ? new Blob([bytes]) : bytes.buffer
    }
    current.dispatchEvent(new MessageEvent('message', { data }))
  }
  let accepted: ((list: EventTarget) => void) | undefined
  if (receiver) {
    const connectionList = new Promise<EventTarget>((resolve) => (accepted = resolve))
    Object.defineProperty(presentation, 'receiver', { value: Object.freeze({ connectionList }) })
  } else {
    const sources = new WeakMap<EventTarget, string[]>()
    const wrapped = new Proxy(Constructor, {
      construct(target, args, newTarget) {
        const result = Reflect.construct(target, args, newTarget) as EventTarget
        const input = Array.isArray(args[0]) ? args[0] : [args[0]]
        const urls = input.slice(0, 16).map((s) => URL.parse(String(s), document.baseURI)?.href ?? '')
        sources.set(result, urls)
        return result
      },
    })
    Object.defineProperty(window, 'PresentationRequest', {
      value: wrapped,
      configurable: true,
      writable: true,
    })
    Constructor.prototype.start = function (this: EventTarget) {
      const urls = sources.get(this)
      if (!urls) return Promise.reject(fail('NotSupportedError'))
      if (!navigator.userActivation.isActive || pending || current)
        return Promise.reject(fail('InvalidAccessError'))
      return new Promise<Connection>((resolve, reject) => {
        pending = { target: this, resolve, reject }
        ask({ op: 'start', urls })
      })
    }
    Constructor.prototype.reconnect = function (this: EventTarget, id: string) {
      if (current && current.id === id && sources.get(this)?.includes(current.url))
        return Promise.resolve(current)
      return Promise.reject(fail('NotFoundError'))
    }
  }
  document.addEventListener('arc-present-result', (event) => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return
    const message: PresentationEvent = JSON.parse(event.detail)
    if (message.op === 'data') return receive(message.value)
    if (message.op === 'close' || message.op === 'terminate') return finish(message.op, false)
    const request = pending
    pending = undefined
    if (message.op === 'denied') return request?.reject(fail(message.name))
    if (message.op !== 'connected' || (!request && !accepted) || current) return
    const connection = connect(message.id, message.url)
    if (accepted) {
      const list = new EventTarget()
      handlers(list, ['connectionavailable'])
      Object.defineProperty(list, 'connections', { get: () => (current ? [connection] : []) })
      accepted(list)
      accepted = undefined
    }
    if (request) {
      request.resolve(connection)
      const available = new Event('connectionavailable')
      Object.defineProperty(available, 'connection', { value: connection })
      request.target.dispatchEvent(available)
    }
    setTimeout(() => {
      if (current === connection) connection.dispatchEvent(new Event('connect'))
    }, 0)
  })
}

export function installPresentation(receiver = false) {
  if (window !== window.top || !window.isSecureContext || !/^https?:$/.test(location.protocol)) return
  let requesting = false
  let connected = false
  const result = (message: PresentationEvent) => {
    if (message.op === 'connected' || message.op === 'denied') {
      if (!requesting && !receiver) return
      requesting = false
      connected = message.op === 'connected'
    } else if (!connected) return
    else if (message.op !== 'data') connected = false
    document.dispatchEvent(new CustomEvent('arc-present-result', { detail: JSON.stringify(message) }))
  }
  document.addEventListener('arc-present', (event) => {
    if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return
    if (event.detail.length > 100000) {
      if (!connected && !requesting && !receiver) {
        requesting = true
        result({ op: 'denied', name: 'NotFoundError' })
      }
      return
    }
    let value
    try {
      value = JSON.parse(event.detail)
    } catch {
      return
    }
    if (value?.op === 'start') {
      if (receiver || requesting || connected) return
      requesting = true
      if (!navigator.userActivation.isActive || !Array.isArray(value.urls))
        return result({ op: 'denied', name: 'NotAllowedError' })
      ipcRenderer.send('arc:cast-request', value.urls)
    } else if (
      connected &&
      (value?.op === 'data' || value?.op === 'close' || value?.op === 'terminate')
    ) {
      ipcRenderer.send('arc:cast-link', value)
    }
  })
  ipcRenderer.on('arc:cast-result', (_, value: PresentationEvent) => result(value))
  try {
    contextBridge.executeInMainWorld({ func: expose, args: [receiver] })
  } catch {
    /* A document that restricts presentation leaves the native API untouched. */
  }
}
