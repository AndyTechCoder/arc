import type { ArcDocumentLink } from './types'
import { dict, string, unwrap, type Dict } from './arcFormat'
import { windowSidebar } from './arcContainers'
import { documentSource } from './documentLinks'
import { importedFilename, importedPDFPage, importedMediaTime } from './localFile'
import { extensionView, extensionsURL, webDocumentURL, webUIEntry } from './webUI'
import { uid } from './workspace'
import { panelURL } from './extensionPanel'

export type ExtensionPageTarget = { id: string; section?: 'permissions' | 'options'; path?: string }
// A Profile's selected IDs and their original options paths. Paths never
// leave the scan. Browser pages only store the corresponding local route.
export type ExtensionPages = ReadonlyMap<string, string | undefined>
export type ArcLocalPage = {
  url: string
  title: string
  document?: ArcDocumentLink
  extensionPage?: ExtensionPageTarget
}

export function extensionPageURL(target: ExtensionPageTarget, pages?: ExtensionPages) {
  if (!pages?.has(target.id) || !/^[a-p]{32}$/.test(target.id)) return extensionsURL()
  const details = extensionsURL(target.id)
  if (target.section === 'permissions') return details + '#permissions'
  if (target.section === 'options' || (target.path && target.path === pages.get(target.id)))
    return details + '#options'
  return details
}

function extensionTarget(url: string): ExtensionPageTarget | undefined {
  const option = /^arc:\/\/extensions\/?\?options=([a-p]{32})$/i.exec(url)
  if (option) return { id: option[1].toLowerCase(), section: 'options' }
  const document = /^chrome-extension:\/\/([a-p]{32})\/([^?#]+\.html?)(?:[?#].*)?$/i.exec(url)
  if (document) {
    const id = document[1].toLowerCase()
    if (document[2].startsWith('/')) return
    const path = panelURL(id, document[2])?.pathname
    return path ? { id, path } : undefined
  }
  const id = extensionView(url)
  if (!id || !/^[a-p]{32}$/.test(id)) return
  const section = /#permissions$/i.test(url)
    ? 'permissions'
    : /#options$/i.test(url)
      ? 'options'
      : undefined
  return { id, section }
}

function tourPage(): ArcLocalPage {
  return { url: 'arc://welcome', title: 'Getting Started' }
}

// Both SidebarWelcomeToArc variants are local tours. Do not follow a
// supplied URL or carry over launch state from the old installation.
export function switchWelcomePage(raw: unknown): ArcLocalPage | undefined {
  const page = dict(unwrap(raw))
  if (windowSidebar(dict(raw)) || windowSidebar(page)) return
  const type = unwrap(page.tabType)
  const [key, ...other] = Object.keys(dict(type))
  if (other.length) return
  const kind = string(type) || (key === 'rawValue' ? string(dict(type).rawValue) : key)
  if (kind === 'legacy' || kind === 'modernGetStarted') return tourPage()
  return
}

// Only the guided switch has a receiving Profile and owns the follow-up
// picker. Never grant a path, restore an arbitrary arc:// URL or dispatch an
// action from a sidebar or archive.
export function switchLocalPage(address: string, mode?: 'stage'): ArcLocalPage | undefined {
  if (address.length > 32_768 || /[\p{Cc}\p{Bidi_Control}]/u.test(address)) return
  if (/^arc:\/\/welcome\/?$/i.test(address)) return tourPage()
  const url = address.replace(/^chrome:/i, 'arc:')
  if (mode === 'stage' && /^(?:arc:\/\/extensions\/?\?|chrome-extension:\/\/)/i.test(url)) {
    // This inert manager page can never open a package on its own.
    const extensionPage = extensionTarget(url)
    if (extensionPage) return { url: extensionsURL(), title: 'Extensions', extensionPage }
  }
  if (
    /^arc:\/\/(?:about|acknowledgements|bookmarks|chrome-urls|credits|history|password-manager|settings|version)(?:[/?]|$)/i.test(
      url,
    ) ||
    /^arc:\/\/extensions(?:\/[a-z]*)*$/i.test(url)
  )
    // Keep only recognized pages. Browser searches belong to the old
    // window. Site Settings can carry one validated web origin.
    return webUIEntry(webDocumentURL(url))
  const title = importedFilename(address)
  if (title) {
    const pdfPage = importedPDFPage(address, title)
    const mediaTime = importedMediaTime(address, title)
    return {
      url: 'arc://file/' + uid(),
      title,
      document: {
        type: 'file',
        title,
        ...(pdfPage ? { pdfPage } : {}),
        ...(mediaTime ? { mediaTime } : {}),
      },
    }
  }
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

export function switchPageName(
  page: Pick<ArcLocalPage, 'url' | 'document' | 'extensionPage'>,
  name?: string,
  source?: unknown,
) {
  // A raw address or generated tab label can contain the very search
  // terms removed above, or a folder ID belonging to the source Profile.
  if (
    page.extensionPage &&
    (name?.toLowerCase().includes(page.extensionPage.id) || /chrome-extension:\/\//i.test(name ?? ''))
  )
    return
  if (
    !page.document &&
    page.url.startsWith('arc://') &&
    (/(?:chrome|arc):\/\//i.test(name ?? '') || /\?(?:q|search)=/i.test(string(source)))
  )
    return
  return page.document?.type === 'file' && /[/\\]|^file:/i.test(name ?? '')
    ? undefined
    : name || undefined
}
