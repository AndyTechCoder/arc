import type { MouseEvent } from 'react'
import type { ExtensionInfo } from '../../shared/bridge'
import { extensionsURL } from '../../shared/webUI'
import { current, dismiss, notifyError, request } from '../store'
import { openURL } from './navigation'
import { pinExtension } from './site'

export function extensionMenu(e: MouseEvent, profileId: string, item: ExtensionInfo, tabId?: number) {
  e.preventDefault()
  e.stopPropagation()
  void request('extensionMenu', { profileId, id: item.id, tabId })
    .then((op) => {
      if (!op || current().profile.id !== profileId) return
      if (op === 'pin') return pinExtension(profileId, item.id)
      dismiss()
      if (op === 'panel') return
      if (op === 'store') openURL('https://chromewebstore.google.com/detail/' + item.id)
      else if (op === 'help') openURL('https://support.google.com/chrome?p=enable_extensions')
      else openURL(extensionsURL(item.id) + (op === 'permissions' ? '#permissions' : ''))
    })
    .catch(notifyError)
}
