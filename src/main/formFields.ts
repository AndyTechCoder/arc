import { whenMoved } from './windows'
import { hostOfGuest } from './windows'
import type {
  WebContents,
  WebFrameMain,
  MenuItemConstructorOptions,
  ContextMenuParams,
  IpcMainEvent,
} from 'electron'
import { fieldNames, isCard, isAddress, type FormField } from '../shared/formFields'
import { webURL } from '../shared/urls'
import { openManager, type FillTarget } from './savedDataWindow'
import type { WindowContext } from './windows'

interface Hit {
  field: FormField
  token: string
  url: string
  frame: WebFrameMain
  time: number
}

// The native click callback is the sole way to obtain a filling window.
// The browser's general renderer API cannot pass a recipient or request data.
export function trackField(
  ctx: WindowContext,
  guest: WebContents,
  profileId: string,
  active: () => boolean,
) {
  let target: Hit | undefined
  const forget = () => {
    target = undefined
  }
  whenMoved(guest, (next) => {
    forget()
    ctx = next
  })
  guest.on('did-start-navigation', (event) => {
    if (event.isMainFrame) forget()
  })
  guest.ipc.on('entries:target', (event, field: FormField, token: string) => {
    const page = webURL(guest.getURL())
    if (
      event.senderFrame !== guest.mainFrame ||
      !page ||
      page.protocol !== 'https:' ||
      !Object.hasOwn(fieldNames, field) ||
      typeof token !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(token)
    )
      return
    target = { field, token, url: guest.getURL(), frame: guest.mainFrame, time: performance.now() }
  })
  return (params: ContextMenuParams): MenuItemConstructorOptions | undefined => {
    const hit = target
    if (!params.isEditable || !hit || params.frame !== hit.frame || performance.now() - hit.time > 1800)
      return
    const { field, token, url, frame } = hit
    const live = () =>
      !ctx.window.isDestroyed() &&
      !guest.isDestroyed() &&
      !!active() &&
      target === hit &&
      performance.now() - hit.time < 3 * 60_000 &&
      hostOfGuest(guest) === ctx.window.webContents &&
      !frame.isDestroyed() &&
      !frame.detached &&
      frame === guest.mainFrame &&
      guest.getURL() === url &&
      frame.url === url
    if (!live()) return
    const destination = { field, origin: new URL(url).origin }
    const send = (value: string) =>
      new Promise<boolean>((resolve) => {
        if (!live() || !value) return resolve(false)
        const finish = (success: boolean) => {
          clearTimeout(timeout)
          if (!guest.isDestroyed()) guest.ipc.off('entries:filled', receipt)
          resolve(success)
        }
        const receipt = (event: IpcMainEvent, sent: string, success: boolean) => {
          if (event.senderFrame === frame && sent === token) finish(success === true)
        }
        const timeout = setTimeout(() => finish(false), 1500)
        guest.ipc.on('entries:filled', receipt)
        forget()
        try {
          frame.send('entries:fill', token, value)
        } catch {
          finish(false)
        }
      })
    const action: FillTarget = { destination, send, live }
    return {
      label: field === 'password' ? 'Select password' : 'Fill ' + fieldNames[field] + '…',
      click: () => {
        if (live() && ctx.window.isFocused())
          openManager(
            ctx,
            {
              profileId,
              section: isAddress(field) ? 'addresses' : isCard(field) ? 'cards' : 'passwords',
            },
            action,
          )
      },
    }
  }
}
