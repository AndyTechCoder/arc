import { app } from 'electron'
import { fillSetting } from '../shared/extensionPrivacy'
import { siteBlocksFill } from '../shared/fillBlocks'
import { extensionPrivacy } from './extensionPrivacy'
import { pageLabels } from './pageLabels'
import { whenMoved, whenMainNavigation } from './windows'
import { hostOfGuest } from './windows'
import type {
  WebContents,
  WebFrameMain,
  MenuItemConstructorOptions,
  ContextMenuParams,
  IpcMainEvent,
} from 'electron'
import type { AddressInput } from '../shared/savedData'
import {
  addressSelection,
  fieldNames,
  isCard,
  isAddress,
  type FormField,
  type FieldValues,
} from '../shared/formFields'
import { webURL } from '../shared/urls'
import { openManager, type FillTarget } from './savedDataWindow'
import type { WindowContext } from './windows'

interface Hit {
  field: FormField
  offerUsername: boolean
  offerAddress?: AddressInput[]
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
  whenMainNavigation(guest, forget)
  guest.ipc.on(
    'entries:target',
    (event, field: FormField, token: string, pair: boolean, fields: unknown) => {
      const page = webURL(guest.getURL())
      if (
        event.senderFrame !== guest.mainFrame ||
        !page ||
        page.protocol !== 'https:' ||
        typeof field !== 'string' ||
        !Object.hasOwn(fieldNames, field) ||
        typeof token !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(token)
      )
        return
      const offerUsername = field === 'password' && pair === true
      target = {
        field,
        offerUsername,
        offerAddress: addressSelection(field, fields) ? fields : undefined,
        token,
        url: guest.getURL(),
        frame: guest.mainFrame,
        time: performance.now(),
      }
    },
  )
  return (params: ContextMenuParams): MenuItemConstructorOptions | undefined => {
    const hit = target
    if (!params.isEditable || !hit || params.frame !== hit.frame || performance.now() - hit.time > 1800)
      return
    const { field, token, url, frame } = hit
    const section = isAddress(field) ? 'addresses' : isCard(field) ? 'cards' : 'passwords'
    // Check the Profile's effective policy both when constructing the menu
    // and immediately before delivery, including an already open chooser.
    const setting = fillSetting(section)
    const restriction = () => {
      if (!setting || section === 'passwords' || guest.isDestroyed()) return
      const rules = extensionPrivacy(guest.session)
      if (!rules?.restricted(setting) && !rules?.excludesFill(url, section)) return
      const kind = section === 'addresses' ? 'address' : 'payment'
      return (
        'An extension turned off ' +
        kind +
        ' autofill. Close this window and review its access in Manage Extensions.'
      )
    }
    const live = () =>
      !ctx.window.isDestroyed() &&
      !guest.isDestroyed() &&
      !!active() &&
      !restriction() &&
      ctx.store.data.profiles.some(
        (p) =>
          p.id === profileId &&
          !p.disabledFill?.includes(section) &&
          !siteBlocksFill(p.fillBlocks, url, section),
      ) &&
      target === hit &&
      performance.now() - hit.time < 3 * 60_000 &&
      hostOfGuest(guest) === ctx.window.webContents &&
      !frame.isDestroyed() &&
      !frame.detached &&
      frame === guest.mainFrame &&
      guest.getURL() === url &&
      frame.url === url
    if (!live()) return
    const destination = {
      field,
      origin: new URL(url).origin,
      offerUsername: hit.offerUsername,
      offerAddress: hit.offerAddress,
    }
    const send = (values: FieldValues) =>
      new Promise<boolean>((resolve) => {
        if (!live() || !values.value || (values.username !== undefined && !hit.offerUsername))
          return resolve(false)
        if (values.address !== undefined) {
          const keys = Object.keys(values.address)
          if (!addressSelection(field, keys) || keys.some((key) => !hit.offerAddress?.includes(key)))
            return resolve(false)
        }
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
          frame.send('entries:fill', token, values)
        } catch {
          finish(false)
        }
      })
    const action: FillTarget = { destination, send, live, restriction }
    return {
      label:
        field === 'password'
          ? pageLabels(app.getLocale()).text('Select password')
          : 'Fill ' + fieldNames[field] + '…',
      click: () => {
        if (live() && ctx.window.isFocused()) openManager(ctx, { profileId, section }, action)
      },
    }
  }
}
