import { dict } from './arcFormat'

export function regularComponent(part: string) {
  return (
    typeof part === 'string' &&
    part.length > 0 &&
    part.length <= 255 &&
    part !== '.' &&
    part !== '..' &&
    !/[/\\:\p{Cc}\p{Bidi_Control}]/u.test(part)
  )
}
export function directoryName(part: string) {
  return (
    regularComponent(part) &&
    !part.startsWith('.') &&
    part === part.trim() &&
    !['System Profile', 'Guest Profile', 'Crashpad', 'ShaderCache', 'Safe Browsing'].includes(part)
  )
}

// A display label may be shortened or supplied by the user in the standalone
// picker. Assigning activity automatically needs the full, exact directory.
export function activityDirectory(key: unknown) {
  if (typeof key === 'string') return directoryName(key) ? key : undefined
  const raw = dict(key)
  if (['profile', 'profileID', '_0', 'initial'].some((key) => Object.hasOwn(raw, key))) return
  if (Object.hasOwn(raw, 'default'))
    return raw.default === true && Object.keys(raw).length === 1 ? 'Default' : undefined
  const custom = Object.hasOwn(raw, 'custom')
  if (custom && Object.keys(raw).length !== 1) return
  const id = custom ? dict(unboxProfile(raw.custom)) : raw
  if (Object.keys(id).some((k) => k !== 'directoryBasename' && k !== 'machineID')) return
  if (Object.hasOwn(id, 'machineID') && typeof id.machineID !== 'string') return
  const name = id.directoryBasename
  if (custom && name === 'Default') return
  return typeof name === 'string' && directoryName(name) ? name : undefined
}

// Inert sidebar records and older preferences can wrap the identifier in
// an enum payload. Never normalize a directory as a display name. A damaged
// key cannot mean Default, even when only one Profile is being transferred.
export function unboxProfile(raw: unknown) {
  const box = dict(raw)
  if (!Object.hasOwn(box, '_0')) return raw
  return Object.keys(box).length === 1 ? box._0 : undefined
}

// ADKModels.BrowserContextType has normal and incognito cases. Older
// mappings supplied the Profile alone, sometimes with a false private flag.
// Accept an explicit normal case only when the entire tag agrees.
export function normalBrowserContext(value: unknown) {
  const raw = unboxProfile(value)
  if (raw === 'normal') return true
  const tag = dict(raw)
  if (Object.keys(tag).length !== 1) return false
  if (tag.rawValue === 'normal') return true
  const payload = dict(tag.normal)
  return payload === tag.normal && !Object.keys(payload).length
}

export function savedDirectory(raw: unknown) {
  let value = unboxProfile(raw)
  const outer = dict(value)
  if (Object.hasOwn(outer, 'profile')) {
    if (Object.keys(outer).length !== 1) return
    value = unboxProfile(outer.profile)
  }
  const tag = dict(value)
  for (const key of ['initial', 'default']) {
    if (Object.hasOwn(tag, key) && Object.keys(tag).length === 1) {
      const empty = dict(tag[key])
      if (tag[key] === empty && !Object.keys(empty).length) return 'Default'
    }
  }
  return activityDirectory(value)
}

// Missing ownership is distinct from a contradictory or unreadable owner.
// Only the former can use the fallback for an old file without Profile data.
export function savedOwner(...records: Record<string, unknown>[]) {
  let owner: string | undefined
  for (const record of records) {
    for (const key of ['profile', 'profileID', 'directoryBasename']) {
      if (!Object.hasOwn(record, key)) continue
      const value = record[key]
      const name =
        key === 'directoryBasename'
          ? typeof value === 'string' && directoryName(value) && value
          : savedDirectory(value)
      if (!name || (owner !== undefined && owner !== name)) return null
      owner = name
    }
  }
  return owner
}
