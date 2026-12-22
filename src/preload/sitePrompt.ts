import { contextBridge, ipcRenderer } from 'electron'
import { promptLimit } from '../shared/bridge'

// Electron throws for window.prompt(). Keep the synchronous contract on
// the requesting page, with no global port, listener or named bridge.
function install(ask: (question: string, initial: string) => string | null) {
  function prompt(message = '', defaultValue = '') {
    return ask(`${message}`, `${defaultValue}`)
  }
  Object.defineProperty(window, 'prompt', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: prompt,
  })
}

if (window === window.top && /^https?:$/.test(location.protocol)) {
  let leaving = false
  window.addEventListener(
    'pagehide',
    () => {
      leaving = true
    },
    true,
  )
  window.addEventListener(
    'pageshow',
    () => {
      leaving = false
    },
    true,
  )
  const ask = (message: string, initial: string) => {
    if (
      leaving ||
      Reflect.get(document, 'prerendering') === true ||
      typeof message !== 'string' ||
      typeof initial !== 'string'
    )
      return null
    const reply = ipcRenderer.sendSync(
      'arc:site-prompt',
      message.slice(0, promptLimit),
      initial.slice(0, promptLimit),
    )
    return typeof reply === 'string' ? reply : null
  }
  try {
    contextBridge.executeInMainWorld({ func: install, args: [ask] })
  } catch {
    // A non-writable page property must not affect other guest services.
  }
}
