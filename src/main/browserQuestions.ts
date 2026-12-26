import { dialog, type BaseWindow, type MessageBoxOptions } from 'electron'
import { appKit } from './appKit'

// On the Intel Tahoe image even an isolated Electron showMessageBox
// blocks the main loop in NSAlert.init. Keep the platform defaults on
// other systems. Only browser-owned prompts use this narrow adapter.
const direct =
  process.platform === 'darwin' &&
  process.arch === 'x64' &&
  parseInt(process.getSystemVersion(), 10) >= 26

type Options = Pick<
  MessageBoxOptions,
  | 'message'
  | 'detail'
  | 'title'
  | 'type'
  | 'buttons'
  | 'cancelId'
  | 'defaultId'
  | 'noLink'
  | 'checkboxLabel'
>

export async function askApplication(win: BaseWindow, options: Options) {
  const cancel = { response: options.cancelId ?? 0, checkboxChecked: false }
  if (win.isDestroyed()) return cancel
  if (!direct || !appKit?.browserMessage) return dialog.showMessageBox(win, options)
  try {
    const answer = await appKit.browserMessage(
      win.getNativeWindowHandle(),
      JSON.stringify(options),
      false,
    )
    return answer ?? cancel
  } catch {
    return cancel
  }
}

// beforeunload, Apple Events and final download checks have to decide
// before returning to their caller. Never treat a missing answer as OK.
export function askApplicationSync(win: BaseWindow | undefined, options: Options) {
  const cancel = options.cancelId ?? 0
  if (win?.isDestroyed()) return cancel
  if (!direct || !appKit?.browserMessage)
    return win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
  try {
    return appKit.browserMessage(win?.getNativeWindowHandle(), JSON.stringify(options), true) ?? cancel
  } catch {
    return cancel
  }
}
