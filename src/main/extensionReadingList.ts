import type { Session } from 'electron'
import type { LibraryDB } from './storage'
import { collectionAccess } from './extensionCollection'
import { addExtensionMethod } from './extensionHost'
import { publicEntry } from './readingList'

const access = collectionAccess('readingList', 'Reading List')
export const extensionReadingList = access.access

type Options = { url?: string; title?: string; hasBeenRead?: boolean }
function options(value: unknown, keys: readonly string[]): Options {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Expected reading list options.')
  for (const [name, item] of Object.entries(value)) {
    if (
      !keys.includes(name) ||
      (name === 'hasBeenRead'
        ? typeof item !== 'boolean'
        : typeof item !== 'string' || item.length > 8192)
    )
      throw Error('Invalid reading list options.')
  }
  return value
}
function address(input: Options) {
  if (typeof input.url !== 'string') throw Error('URL is not valid.')
  return input.url
}

const events = { added: 'onEntryAdded', removed: 'onEntryRemoved', updated: 'onEntryUpdated' }
const fields = ['url', 'title', 'hasBeenRead']
export function bindExtensionReadingList(ses: Session, library: LibraryDB, profile: string) {
  const list = library.readingList
  const allowed = access.bind(ses, library, profile, (send) =>
    list.watch(profile, ({ kind, entry }) => send(events[kind], entry)),
  )
  if (!allowed) return
  addExtensionMethod(ses, 'readingList.query', (ext, value) => {
    allowed(ext)
    return list.query(profile, options(value, fields)).map(publicEntry)
  })
  addExtensionMethod(ses, 'readingList.addEntry', (ext, value) => {
    allowed(ext, true)
    const input = options(value, fields)
    const url = address(input)
    if (input.title === undefined || input.hasBeenRead === undefined)
      throw Error('Expected a title and read status.')
    list.add(profile, { url, title: input.title, hasBeenRead: input.hasBeenRead })
  })
  addExtensionMethod(ses, 'readingList.updateEntry', (ext, value) => {
    allowed(ext, true)
    const input = options(value, fields)
    list.update(profile, { ...input, url: address(input) })
  })
  addExtensionMethod(ses, 'readingList.removeEntry', (ext, value) => {
    allowed(ext, true)
    list.remove(profile, address(options(value, ['url'])))
  })
}
