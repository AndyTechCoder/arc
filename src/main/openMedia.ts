import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { shell } from 'electron'

// Invoked only by the explicit button in a Library preview. The normal
// Open menu item continues to honor the user's chosen default app.
export async function openMedia(path: string, video = false) {
  if (!isAbsolute(path)) throw Error('Could not open this file.')
  if (process.platform !== 'darwin') {
    if (await shell.openPath(path)) throw Error('Could not open this file.')
    return
  }
  const viewer = video ? 'com.apple.QuickTimePlayerX' : 'com.apple.Preview'
  try {
    await promisify(execFile)('/usr/bin/open', ['-b', viewer, path], { timeout: 15_000 })
  } catch {
    throw Error('Could not open this file in ' + (video ? 'QuickTime Player.' : 'Preview.'))
  }
}
