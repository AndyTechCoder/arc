import { isAbsolute } from 'node:path'
import { appKit } from './appKit'

// Only for selections delivered by Finder, an open dialog or a real drop.
// A Finder reference has no filename or extension and may outlive a rename.
// Ordinary paths must retain their spelling for the no-follow file checks.
export function selectedPath(input: unknown, resolve = appKit?.fileReferencePath) {
  if (typeof input !== 'string' || input.includes('\0')) return
  const reference = /^(?:file:\/\/(?:localhost)?)?(\/\.file\/id=\d{1,20}\.\d{1,20})$/.exec(input)
  if (!reference) return isAbsolute(input) && !input.startsWith('/.file/') ? input : undefined
  const path = resolve?.(reference[1])
  if (
    path?.startsWith('/') &&
    !path.startsWith('//') &&
    !path.startsWith('/.file/') &&
    !path.includes('\0')
  )
    return path
  return undefined
}
