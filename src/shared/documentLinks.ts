import type { ArcDocumentLink, Easel, ID, Profile, Workspace, Tab } from './types'
import { tabsIn, tabById } from './workspace'
import { localFile, validPDFPage, validMediaTime, mediaKind } from './localFile'
import { dict, unwrap, string } from './arcFormat'

// IDs are used solely for association. Each actual browser URL and
// document identity is freshly allocated inside the receiving Profile.
export function documentSource(value: unknown) {
  const key = unwrap(value)
  const id = string(key) || string(unwrap(dict(key).id ?? dict(key).rawValue))
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id)) return
  return /^[\da-f-]{36}$/i.test(id) ? id.toLowerCase() : id
}
const normalized = (value: string) => value.normalize('NFC').trim()
export function availableLinks(profile: Profile, kind: ArcDocumentLink['type']) {
  return Object.entries(profile.pendingDocuments ?? {}).filter(([, v]) => v.type === kind)
}
export function attachEasels(
  data: Workspace,
  profileId: ID,
  docs: Easel[],
  titles: boolean | Set<Easel> = false,
) {
  const profile = data.profiles.find((p) => p.id === profileId)
  if (!profile || docs.some((d) => d.profileId !== profileId)) throw Error('Choose a matching Profile.')
  const pending = availableLinks(profile, 'easel')
  let attached = 0
  for (const doc of docs) {
    const unique =
      !doc.arcSource || !docs.some((other) => other !== doc && other.arcSource === doc.arcSource)
    const match = doc.arcSource && unique ? pending.filter(([, v]) => v.source === doc.arcSource) : []
    const byNameAllowed = titles === true || (titles && titles.has(doc))
    if (unique && !match.length && byNameAllowed && doc.title && doc.title !== 'Untitled Easel') {
      const title = normalized(doc.title)
      if (docs.filter((d) => normalized(d.title) === title).length === 1) {
        const byName = pending.filter(([, v]) => normalized(v.title) === title)
        if (byName.length === 1 && (!byName[0][1].source || !doc.arcSource)) match.push(byName[0])
      }
    }
    if (match.length === 1) {
      const key = match[0][0]
      if (!data.docs[key] && profile.pendingDocuments?.[key]) {
        doc.id = key
        delete profile.pendingDocuments[key]
        attached++
      }
    }
    if (data.docs[doc.id]) throw Error('This Easel is already in your Library.')
    data.docs[doc.id] = doc
  }
  return attached
}

// When identifiers are absent or names repeat, the user can reconnect
// the link to an existing Library item without duplicating its content.
export function reconnectDocument(data: Workspace, profileId: ID, from: ID, to: ID) {
  const profile = data.profiles.find((p) => p.id === profileId)
  const link = profile?.pendingDocuments?.[from]
  const doc = data.docs[to]
  if (
    !link ||
    !doc ||
    doc.type !== link.type ||
    doc.profileId !== profileId ||
    from === to ||
    data.docs[from]
  )
    return false
  return replaceDocumentLinks(
    data,
    profile!,
    from,
    'arc://' + link.type + '/' + from,
    'arc://' + doc.type + '/' + to,
    doc.title,
  )
}

export function selectedFileURL(link: ArcDocumentLink, file: { url: string; title: string }) {
  if (link.type !== 'file' || link.title.normalize('NFC') !== file.title.normalize('NFC'))
    return file.url
  if (validPDFPage(link.pdfPage) && /\.pdf$/i.test(file.title)) return file.url + '#page=' + link.pdfPage
  if (validMediaTime(link.mediaTime) && mediaKind(file.title)) {
    const { startMs, endMs } = link.mediaTime
    return file.url + '#t=' + startMs / 1000 + (endMs === undefined ? '' : ',' + endMs / 1000)
  }
  return file.url
}

export function reconnectLocalFile(data: Workspace, profileId: ID, from: ID, address: string) {
  const profile = data.profiles.find((p) => p.id === profileId)
  const file = localFile(address)
  const link = profile?.pendingDocuments?.[from]
  if (!profile || !file || link?.type !== 'file' || data.docs[from]) return false
  return replaceDocumentLinks(
    data,
    profile,
    from,
    'arc://file/' + from,
    selectedFileURL(link, file),
    file.title,
  )
}

// A Favorite can appear in several Spaces. Its document has one owner
// and is reviewed and edited only once, including a pin's saved home.
export function visitDocumentTabs(
  data: Workspace,
  owner: ID,
  visit: (tab: Tab, where: string, archiveIndex?: number) => void,
  done?: () => boolean,
) {
  let favorites = true
  for (const space of data.spaces) {
    if (space.profileId !== owner) continue
    for (const id of tabsIn(data, space, false, favorites)) {
      const tab = tabById(data, id)
      if (tab) visit(tab, space.name)
      if (done?.()) return
    }
    favorites = false
  }
  for (let i = 0; i < data.archive.length; i++) {
    const record = data.archive[i]
    if (record.profileId === owner) visit(record.tab, 'Archive', i)
    if (done?.()) return
  }
}

function replaceDocumentLinks(
  data: Workspace,
  profile: Profile,
  from: ID,
  prior: string,
  url: string,
  title: string,
) {
  const profileId = profile.id
  let changed = false
  function replace(tab: Tab) {
    for (const page of tab.pages) {
      for (const entry of [page, page.home])
        if (entry?.url === prior) {
          entry.url = url
          entry.title = title
          changed = true
        }
    }
  }
  visitDocumentTabs(data, profileId, replace)
  if (changed) delete profile.pendingDocuments![from]
  return changed
}

export function assignEasels(data: Workspace, allowed: ID[], docs: Easel[], fallback: ID) {
  const links = data.profiles
    .filter((p) => allowed.includes(p.id))
    .flatMap((p) => availableLinks(p, 'easel').map(([, ref]) => ({ ref, id: p.id })))
  const saved = Object.values(data.docs).filter(
    (d) => d.type === 'easel' && allowed.includes(d.profileId),
  )
  return docs.map((doc) => {
    // Prefer a stable source ID. A title can suggest a Profile only
    // when the export and the sidebar both give an unambiguous answer.
    const byId = doc.arcSource ? links.filter((l) => l.ref.source === doc.arcSource) : []
    const byTitle =
      !byId.length &&
      doc.title !== 'Untitled Easel' &&
      docs.filter((d) => normalized(d.title) === normalized(doc.title)).length === 1
        ? links.filter(
            (l) =>
              (!l.ref.source || !doc.arcSource) && normalized(l.ref.title) === normalized(doc.title),
          )
        : []
    const matches = byId.length ? byId : byTitle
    const repeated =
      !!doc.arcSource && saved.some((d) => d.type === 'easel' && d.arcSource === doc.arcSource)
    const ambiguous = matches.length > 1
    const match = matches.length === 1 ? matches[0].id : ''
    return {
      match,
      byTitle: !!byTitle.length,
      ambiguous,
      repeated,
      target: match || (repeated || ambiguous ? '' : fallback),
    }
  })
}

// In-place reconnection must not activate a split's other web pages.
// Omit deleted links and show enough context to tell equal names apart.
export function remainingDocuments(data: Workspace, owner: ID) {
  const links = data.profiles.find((p) => p.id === owner)?.pendingDocuments
  const rows = new Map<ID, ArcDocumentLink & { id: ID; where: string }>()
  const total = Object.keys(links ?? {}).length
  if (!total || !links) return []
  function add(tab: Tab, where: string) {
    for (const page of tab.pages) {
      for (const entry of [page, page.home]) {
        if (!entry || !entry.url.startsWith('arc://')) continue
        const id = entry.url.split('/').at(-1)!
        const link = links?.[id]
        if (!link || entry.url !== 'arc://' + link.type + '/' + id || rows.has(id)) continue
        rows.set(id, { ...link, id, where })
      }
    }
  }
  visitDocumentTabs(data, owner, add, () => rows.size === total)
  return [...rows.values()]
}
