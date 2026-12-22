import { contextBridge, ipcRenderer } from 'electron'
import { handlerScheme, handlerTemplate } from '../shared/protocolHandlers'

// Electron doesn't supply a browser UI for navigator.registerProtocolHandler.
// Keep the two WebIDL methods synchronous and the registration decision
// asynchronous. Only the isolated world can submit validated requests.
function install(request: (register: boolean, scheme: string, url: string) => string | undefined) {
  function change(caller: Navigator, register: boolean, args: IArguments) {
    if (caller !== window.navigator) throw new TypeError('Illegal invocation')
    if (args.length < 2)
      throw new TypeError('2 arguments required, but only ' + args.length + ' present.')
    const scheme = `${args[0]}`.toLowerCase()
    const template = `${args[1]}`
    const url = URL.parse(template, document.baseURI)
    const problem = request(register, scheme, url?.href ?? '')
    if (problem === 'SecurityError')
      throw new DOMException('The scheme or handler origin is not allowed.', problem)
    if (problem === 'SyntaxError')
      throw new DOMException('The URL must be a valid template containing "%s".', problem)
  }
  const methods = {
    registerProtocolHandler(this: Navigator, _scheme: string, _url: string) {
      change(this, true, arguments)
    },
    unregisterProtocolHandler(this: Navigator, _scheme: string, _url: string) {
      change(this, false, arguments)
    },
  }
  for (const [name, value] of Object.entries(methods)) {
    Object.defineProperty(Navigator.prototype, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    })
  }
}

if (window === window.top && isSecureContext && /^https?:$/.test(location.protocol)) {
  const request = (register: boolean, scheme: string, url: string) => {
    if (!handlerScheme(scheme)) return 'SecurityError'
    if (typeof url !== 'string' || !url.includes('%s')) return 'SyntaxError'
    if (handlerTemplate(location.origin, scheme, url) !== url) return 'SecurityError'
    if (document.visibilityState === 'visible' && !Reflect.get(document, 'prerendering'))
      ipcRenderer.send('arc:protocol-handler', register, scheme, url)
    return
  }
  try {
    contextBridge.executeInMainWorld({ func: install, args: [request] })
  } catch {
    // Do not let a locked prototype affect other guest services.
  }
}
