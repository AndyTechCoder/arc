import type { Requests } from '../../shared/bridge'
import { webURL } from '../../shared/webURL'
import { copyText } from '../browser/actions'
import { openURL } from '../browser/navigation'
import type { MediaItem } from '../../shared/types'
import { current, get, notifyError, organize, request } from '../store'

export function mediaAction(item: MediaItem, op: Requests['media'][0]['op'], trayOrder?: number) {
  return request('media', { id: item.id, op, trayOrder }).catch(notifyError)
}
export async function mediaMenu(item: MediaItem) {
  const mac = get().platform === 'darwin'
  const source = webURL(item.url)?.href
  const result = await request('menu', {
    items: [
      { id: 'copy', label: 'Copy Image' },
      { id: 'save', label: 'Save Image As…' },
      { id: 'open', label: 'Open Image' },
      ...(mac
        ? [{}, { id: 'message', label: 'Send via iMessage…' }, { id: 'airdrop', label: 'AirDrop…' }]
        : []),
      {},
      { id: 'show', label: mac ? 'Show in Finder' : 'Show in Folder' },
      ...(source
        ? [{}, { id: 'openURL', label: 'Open URL' }, { id: 'copyURL', label: 'Copy URL' }]
        : []),
      {},
      { id: 'remove', label: 'Hide from Library' },
    ],
  })
  // A menu can outlive a Profile switch or a change in another window.
  const s = get()
  if (
    !result ||
    current(s).profile.id !== item.profileId ||
    !s.data.media.some((m) => m.id === item.id && m.profileId === item.profileId && m.url === item.url)
  )
    return
  if (result === 'openURL' && source) openURL(source)
  else if (result === 'copyURL' && source) await copyText(source, 'Copied URL', source)
  else if (result === 'remove')
    organize('Delete Media', (s) => {
      s.data.media = s.data.media.filter((i) => i.id !== item.id)
    })
  else if (
    result === 'copy' ||
    result === 'save' ||
    result === 'show' ||
    result === 'open' ||
    result === 'message' ||
    result === 'airdrop'
  )
    void mediaAction(item, result)
}
