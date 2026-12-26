import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

// These assets belong to exported web pages only. Keep the fonts and
// viewer code out of the browser startup bundle and collect all the
// redistribution notices with the exact files used by the viewer.
export const easelAssets = {
  name: 'easel-export-assets',
  setup(builder) {
    const module = /^arc:easel-export$/
    builder.onResolve({ filter: module }, ({ path }) => ({ path, namespace: 'easel-export' }))
    builder.onLoad({ filter: module, namespace: 'easel-export' }, async () => {
      const fonts = []
      const notices = new Map()
      for (const [family, weight, dependency, name] of [
        ['Space Mono', '400', '@fontsource/space-mono', 'space-mono-latin-400-normal'],
        ['Space Mono', '700', '@fontsource/space-mono', 'space-mono-latin-700-normal'],
        ['Inter', '100 900', '@fontsource-variable/inter', 'inter-latin-wght-normal'],
        ['EB Garamond', '400 800', '@fontsource-variable/eb-garamond', 'eb-garamond-latin-wght-normal'],
      ]) {
        const path = 'node_modules/' + dependency + '/'
        const bytes = await readFile(path + 'files/' + name + '.woff2')
        fonts.push({ family, weight, file: 'fonts/' + name + '.woff2', data: bytes.toString('base64') })
        if (!notices.has(family)) notices.set(family, await readFile(path + 'LICENSE', 'utf8'))
      }
      const licenses = [...notices].map(([family, license]) => family + '\n' + license).join('\n\n')
      const root = 'src/ui/tools/export/'
      const asset = async (name) => {
        const style = await readFile(root + name + '.css', 'utf8')
        const script = (await readFile(root + name + '.js', 'utf8')).replaceAll('\r\n', '\n')
        const hash = 'sha256-' + createHash('sha256').update(script).digest('base64')
        return { style, script, hash }
      }
      const board = await asset('board')
      const gallery = await asset('gallery')
      return { loader: 'json', contents: JSON.stringify({ fonts, licenses, board, gallery }) }
    })
  },
}
