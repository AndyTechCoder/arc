import type { ArcDocumentLink } from './types'
import { dict, string, unwrap, type Dict } from './arcFormat'
import { documentSource } from './documentLinks'
import { importedFilename } from './localFile'
import { webUIEntry } from './webUI'
import { uid } from './workspace'

export type ArcLocalPage = { url: string; title: string; document?: ArcDocumentLink }

// Only the guided switch has a receiving Profile and owns the follow-up
// picker. Never grant a path, restore an arbitrary arc:// URL or dispatch an
// action from a sidebar or archive.
export function switchLocalPage(address: string): ArcLocalPage | undefined {
  if (address.length > 32_768) return
  if (/^(?:arc|chrome):\/\/bookmarks\/?(?:\?id=\d+)?$/i.test(address))
    return webUIEntry(address.replace(/^chrome:/i, 'arc:'))
  if (/^(?:arc|chrome):\/\/(?:history|extensions|settings)(?:\/[a-z]*)*$/i.test(address))
    return webUIEntry(address.replace(/^chrome:/i, 'arc:'))
  const title = importedFilename(address)
  if (title) return { url: 'arc://file/' + uid(), title, document: { type: 'file', title } }
  return
}

export function switchDocument(data: Dict, name: string): ArcLocalPage {
  const type = data.easel ? 'easel' : 'note'
  const raw = dict(unwrap(data.easel ?? data.arcDocument))
  const source = documentSource(raw.easelID ?? raw.arcDocumentID ?? raw.documentID ?? raw.id)
  const title =
    string(dict(raw.title).value ?? raw.title ?? raw.name)
      .replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ')
      .trim()
      .slice(0, 512) ||
    name ||
    (type === 'easel' ? 'Untitled Easel' : 'Untitled Note')
  return { url: 'arc://' + type + '/' + uid(), title, document: { type, source, title } }
}

export function switchPageName(page: Pick<ArcLocalPage, 'url' | 'document'>, name?: string) {
  if (page.url.startsWith('arc://bookmarks') && /^(?:chrome|arc):\/\//i.test(name ?? '')) return
  return page.document?.type === 'file' && /[/\\]|^file:/i.test(name ?? '')
    ? undefined
    : name || undefined
}
