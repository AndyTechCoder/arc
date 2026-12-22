import { contextBridge, ipcRenderer } from 'electron'

// Web notifications have their own EventTarget. Clicks do not bubble
// through the document. Observe the native event before page listeners,
// without replacing the platform options, permission API or click handler.
function install(activate: () => void) {
  const construct = Reflect.construct
  const apply = Reflect.apply
  const listen = EventTarget.prototype.addEventListener
  const Native = window.Notification
  const observed = new Proxy(Native, {
    construct(target, args, newTarget) {
      const notice = construct(target, args, newTarget)
      apply(listen, notice, [
        'click',
        (event: Event) => {
          if (event.isTrusted && event.target === notice) activate()
        },
        true,
      ])
      return notice
    },
  })
  window.Notification = observed
  if (Native.prototype.constructor === Native)
    Object.defineProperty(Native.prototype, 'constructor', { value: observed })
}

if (
  window === window.top &&
  isSecureContext &&
  /^https?:$/.test(location.protocol) &&
  typeof Notification === 'function'
) {
  const activate = () => {
    if (!Reflect.get(document, 'prerendering')) ipcRenderer.send('arc:notification-click')
  }
  try {
    contextBridge.executeInMainWorld({ func: install, args: [activate] })
  } catch {
    // Leave the native implementation alone in documents with a locked constructor.
  }
}
