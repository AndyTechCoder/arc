import { buildFilters } from './filters.mjs'
import { buildMacWindow } from './mac-window.mjs'
import { buildIcons } from './icons.mjs'
import { build } from 'esbuild'
import { writeNotices } from './notices.mjs'
import { mkdir, copyFile, readFile } from 'node:fs/promises'

const dev = process.env.ARC_DEVELOPMENT === '1'
const common = {
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  logLevel: 'info',
  legalComments: 'external',
  metafile: true,
  outdir: 'dist',
  define: { 'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production') },
  bundle: true,
}
await mkdir('dist/translate', { recursive: true })
await buildMacWindow()
// Keep the MPL-licensed Bergamot worker unchanged and isolated from both
// the app's main process and the code of pages being translated.
await Promise.all(
  ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm'].map(
    (file) =>
      copyFile('node_modules/@browsermt/bergamot-translator/worker/' + file, 'dist/translate/' + file),
  ),
)
const [, , main, ui] = await Promise.all([
  buildIcons(),
  copyFile('src/ui/index.html', 'dist/index.html'),
  build({
    ...common,
    entryPoints: {
      main: 'src/main/index.ts',
      shell: 'src/preload/shell.ts',
      guest: 'src/preload/guest.ts',
    },
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    external: ['electron', 'electron-chrome-extensions', 'electron-chrome-web-store'],
  }),
  build({
    ...common,
    entryPoints: { app: 'src/ui/index.tsx' },
    platform: 'browser',
    // Only bundle searchable labels and emoji. Tone and variation tables can
    // otherwise double the size of the renderer process's startup script.
    plugins: [
      {
        name: 'emoji-index',
        setup(builder) {
          builder.onLoad({ filter: /emojibase-data.*compact\.json$/ }, async ({ path }) => {
            const data = JSON.parse(await readFile(path, 'utf8'))
            const entries = data
              .filter((item) => item.group !== undefined && item.group !== 2)
              .map(({ label, unicode, group, tags }) => ({ label, unicode, group, tags }))
            return { loader: 'json', contents: JSON.stringify(entries) }
          })
        },
      },
    ],
    target: 'chrome140',
    format: 'esm',
    loader: { '.woff2': 'file', '.svg': 'file', '.png': 'file' },
    assetNames: 'assets/[name]-[hash]',
  }),
  buildFilters(),
])
await writeNotices([main, ui])
