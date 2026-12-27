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
  if (Object.hasOwn(raw, 'profile') || Object.hasOwn(raw, 'profileID')) return
  if (Object.hasOwn(raw, 'default'))
    return raw.default === true &&
      !Object.hasOwn(raw, 'custom') &&
      !Object.hasOwn(raw, 'directoryBasename')
      ? 'Default'
      : undefined
  const custom = dict(raw.custom)
  const names = [
    raw.directoryBasename,
    custom.directoryBasename,
    dict(custom._0).directoryBasename,
  ].filter((n) => n !== undefined)
  const [name] = names
  return names.length === 1 &&
    typeof name === 'string' &&
    directoryName(name) &&
    !(name === 'Default' && Object.hasOwn(raw, 'custom'))
    ? name
    : undefined
}
