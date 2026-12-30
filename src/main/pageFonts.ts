import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { WebContents } from 'electron'
import { familyName, scriptFonts, type PageFonts } from '../shared/pageFonts'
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

// Electron's WebPreferences cover the common families. Blink also
// accepts a per-script map on a committed document. Apply the snapshot
// from tab creation again after a navigation, then immediately release
// the protocol connection. Do not take over a developer's session.
export function bindScriptFonts(guest: WebContents, preferences?: PageFonts) {
  if (!preferences?.scripts) return
  const forScripts = scriptFonts(preferences)
    .filter((row) => row.available)
    .map(({ script, families }) => {
      const { monospace, ...fontFamilies } = families
      return { script, fontFamilies: monospace ? { ...fontFamilies, fixed: monospace } : fontFamilies }
    })
  if (!forScripts.length) return
  guest.on('did-finish-load', () => {
    if (guest.isDestroyed() || !/^https?:\/\//i.test(guest.getURL()) || guest.isDevToolsOpened()) return
    const client = guest.debugger
    if (client.isAttached()) return
    try {
      client.attach()
    } catch {
      return
    }
    let attached = true
    const timeout = setTimeout(release, 1500).unref()
    function detached() {
      attached = false
      clearTimeout(timeout)
    }
    function release() {
      if (!attached) return
      detached()
      client.off('detach', detached)
      try {
        if (!guest.isDestroyed() && client.isAttached()) client.detach()
      } catch {
        // The target may have closed while Blink was setting the fonts.
      }
    }
    client.once('detach', detached)
    try {
      void client
        .sendCommand('Page.setFontFamilies', { fontFamilies: {}, forScripts })
        .then(release, release)
    } catch {
      release()
    }
  })
}
