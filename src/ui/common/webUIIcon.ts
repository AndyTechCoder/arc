import history from '../../../assets/webui/history.png'
import history2x from '../../../assets/webui/history@2x.png'
import settings from '../../../assets/webui/settings.png'
import settings2x from '../../../assets/webui/settings@2x.png'
import downloads from '../../../assets/webui/downloads.png'
import downloads2x from '../../../assets/webui/downloads@2x.png'
import bookmarks from '../../../assets/webui/bookmarks.png'
import bookmarks2x from '../../../assets/webui/bookmarks@2x.png'
import extensions from '../../../assets/webui/extensions.png'
import extensions2x from '../../../assets/webui/extensions@2x.png'
import passwords from '../../../assets/webui/password-manager.png'
import passwords2x from '../../../assets/webui/password-manager@2x.png'

// Match the internal page, including its subpages and search results.
// Keep native-size artwork at both standard and Retina densities.
const icons = new Map([
  ['history', [history, history2x]],
  ['settings', [settings, settings2x]],
  ['downloads', [downloads, downloads2x]],
  ['bookmarks', [bookmarks, bookmarks2x]],
  ['extensions', [extensions, extensions2x]],
  ['password-manager', [passwords, passwords2x]],
])

export function webUIIcon(url: string) {
  const page = /^arc:\/\/([^/?#]+)/i.exec(url)
  return page && icons.get(page[1].toLowerCase())
}
