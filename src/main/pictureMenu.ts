import { Menu, type BrowserWindow, type WebContents } from 'electron'
import { produceWithPatches } from 'immer'
import { automaticPicture, changeAutomaticPicture } from '../shared/picture'
import { webURL } from '../shared/urls'
import { launches } from './guestInfo'
import { fromGuest, broadcast } from './windows'

// Only the browser-owned header or video controls install this menu.
// Pinning lasts for this window. Auto entry uses the same Profile and
// origin setting as Site Control Center, including its global override.
export function pictureMenu(guest: WebContents, win: BrowserWindow, pin: (enabled: boolean) => boolean) {
  let onTop = true
  win.webContents.on('context-menu', (event) => {
    event.preventDefault()
    if (win.isDestroyed() || guest.isDestroyed()) return
    const owner = fromGuest(guest)
    const origin = webURL(guest.getURL())?.origin
    const profileId = launches.get(guest)?.profileId
    const profile = owner?.store.data.profiles.find((item) => item.id === profileId)
    const available = !!(origin && profile && owner?.store.data.settings.pictureInPicture)
    const status = available ? automaticPicture(profile.sites[origin]) : 'blocked'
    const auto = status === 'allowed'
    const valid = () =>
      !win.isDestroyed() &&
      !guest.isDestroyed() &&
      fromGuest(guest) === owner &&
      webURL(guest.getURL())?.origin === origin
    const setAutomatic = (choice: typeof status) => {
      if (!owner || !origin || !valid() || !owner.store.data.settings.pictureInPicture) return
      const store = owner.store
      const [, patches] = produceWithPatches(store.data, (data) => {
        const profile = data.profiles.find((item) => item.id === profileId)
        if (!profile || automaticPicture(profile.sites[origin]) !== status) return
        changeAutomaticPicture((profile.sites[origin] ??= {}), choice)
      })
      if (patches.length && !store.commit(store.revision, patches))
        broadcast(store, 'patch', { revision: store.revision, patches })
    }
    Menu.buildFromTemplate([
      {
        label: 'Keep Window on Top',
        type: 'checkbox',
        checked: onTop,
        click: () => {
          if (valid() && pin(!onTop)) onTop = !onTop
        },
      },
      {
        label: 'Open automatically',
        type: 'checkbox',
        checked: auto,
        enabled: available,
        click: () => setAutomatic(auto ? 'blocked' : 'allowed'),
      },
      {
        label: 'Turn Off for Today',
        type: 'checkbox',
        checked: status === 'paused',
        enabled: available && status !== 'blocked',
        click: () => setAutomatic(auto ? 'paused' : 'allowed'),
      },
    ]).popup({ window: win })
  })
}
