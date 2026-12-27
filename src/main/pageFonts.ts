import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { familyName } from '../shared/pageFonts'
import { appKit } from './appKit'

// Only Settings and explicitly authorized extension callers may request this.
// Never expose paths, font data, individual faces or a website bridge.
export async function fontFamilies() {
  let names: string[] = []
  try {
    if (process.platform === 'darwin') names = appKit?.fontFamilies?.() ?? []
    if (process.platform === 'linux') {
      const { stdout } = await promisify(execFile)('/usr/bin/fc-list', ['--format', '%{family[0]}\\n'], {
        timeout: 1500,
        maxBuffer: 1024 * 1024,
      })
      names = stdout.split('\n')
    }
  } catch {
    // The current selection and browser defaults are always available.
    return []
  }
  const clean = new Set<string>()
  for (const name of names) {
    const label = familyName(name)
    if (label) clean.add(label)
  }
  return [...clean].sort(new Intl.Collator(undefined, { numeric: true }).compare)
}
