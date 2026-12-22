import type { WebContents } from 'electron'
import { produceWithPatches } from 'immer'
import {
  canRegisterHandler,
  defaultHandler,
  handlerTemplate,
  protocolLabel,
  registerHandler,
  removeHandler,
} from '../shared/protocolHandlers'
import type { Profile } from '../shared/types'
import { secureWebOrigin } from '../shared/urls'
import { canFocusChild } from './desktopFrame'
import { askPermission, refreshQuestions } from './permissionPrompts'
import { broadcast, fromGuest } from './windows'

export function watchProtocolHandlers(guest: WebContents, profileId: string, active: () => boolean) {
  guest.ipc.on('arc:protocol-handler', (event, register: boolean, scheme: string, url: string) => {
    const owner = fromGuest(guest)
    if (
      !owner ||
      owner.options.mode !== 'browser' ||
      owner.shieldPages ||
      !active() ||
      event.senderFrame !== guest.mainFrame ||
      typeof register !== 'boolean' ||
      !canFocusChild(owner.window)
    )
      return
    const origin = secureWebOrigin(guest.getURL())
    if (!origin || typeof url !== 'string' || handlerTemplate(origin, scheme, url) !== url) return
    const { store } = owner
    const profile = () => store.data.profiles.find((p) => p.id === profileId)
    const p = profile()
    if (!p || p.blockProtocolHandlers) return
    const edit = (change: (profile: Profile) => void) => {
      const [, patches] = produceWithPatches(store.data, (data) => {
        const target = data.profiles.find((p) => p.id === profileId)
        if (target) change(target)
      })
      if (patches.length && !store.commit(store.revision, patches)) {
        broadcast(store, 'patch', { revision: store.revision, patches })
        refreshQuestions(owner)
      }
    }
    if (!register) {
      // A site may retire only its own precise template. It cannot
      // clear a user block or a different provider's registration.
      const saved = p.sites[origin]?.handlers?.find((h) => h.scheme === scheme)
      if (saved && saved.state !== 'blocked' && saved.url === url)
        edit((q) => removeHandler(q, origin, scheme))
      return
    }
    if (!canRegisterHandler(p, origin, scheme, url)) return
    const before = defaultHandler(p, scheme)
    const valid = () => {
      const next = profile()
      return (
        next &&
        canRegisterHandler(next, origin, scheme, url) &&
        defaultHandler(next, scheme)?.url === before?.url
      )
    }
    askPermission(
      owner,
      guest,
      {
        origin,
        permission: 'protocol-handler',
        label: protocolLabel(scheme),
        protocol: { scheme, previous: before && new URL(before.origin).host },
      },
      (allow, save) => {
        if (
          save &&
          valid() &&
          active() &&
          canFocusChild(owner.window) &&
          secureWebOrigin(guest.getURL()) === origin
        )
          edit((q) => registerHandler(q, origin, scheme, url, allow))
      },
      () => (valid() ? undefined : false),
    )
  })
}
