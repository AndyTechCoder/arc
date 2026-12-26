import { dialog, type BaseWindow, type MessageBoxOptions } from 'electron'
import { appKit } from './appKit'
import { iconServiceUnavailable } from './fileIcons'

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
  if (!iconServiceUnavailable() || !appKit?.browserMessage) return dialog.showMessageBox(win, options)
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
  if (!iconServiceUnavailable() || !appKit?.browserMessage)
    return win ? dialog.showMessageBoxSync(win, options) : dialog.showMessageBoxSync(options)
  try {
    return appKit.browserMessage(win?.getNativeWindowHandle(), JSON.stringify(options), true) ?? cancel
  } catch {
    return cancel
  }
}
