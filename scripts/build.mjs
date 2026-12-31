import { execFileSync } from 'node:child_process'
import { buildFilters } from './filters.mjs'
import { buildLocalModel } from './local-model.mjs'
import { buildDockTile } from './dock-tile.mjs'
import { buildMacWindow } from './mac-window.mjs'
import { easelAssets } from './easel-assets.mjs'
import { spaceTextures } from './space-textures.mjs'
import { buildIcons } from './icons.mjs'
import { build } from 'esbuild'
import { writeNotices } from './notices.mjs'
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises'

const dev = process.env.ARC_DEVELOPMENT === '1'
let commit = ''
try {
  commit = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim()
} catch {
  // Archives of the source can be built without a Git checkout.
}
const stamp = {
  commit: /^[a-f0-9]{40}$/.test(commit) ? commit : '',
  number:
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.GITHUB_REPOSITORY?.toLowerCase() === 'andytechcoder/arc' &&
    process.env.GITHUB_EVENT_NAME === 'push' &&
    process.env.GITHUB_REF === 'refs/heads/main'
      ? Number(process.env.GITHUB_RUN_NUMBER) || 0
      : 0,
}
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
await mkdir('dist/avatars', { recursive: true })
await Promise.all(
  Array.from({ length: 56 }, (_, i) =>
    copyFile(`assets/webui/avatars/${i}.png`, `dist/avatars/${i}.png`),
  ),
)
await mkdir('dist/translate', { recursive: true })
await Promise.all([buildMacWindow(), buildLocalModel()])
// Keep the MPL-licensed Bergamot worker unchanged and isolated from both
// the app's main process and the code of pages being translated.
await Promise.all(
  ['translator-worker.js', 'bergamot-translator-worker.js', 'bergamot-translator-worker.wasm'].map(
    (file) =>
      copyFile('node_modules/@browsermt/bergamot-translator/worker/' + file, 'dist/translate/' + file),
  ),
)
const [, , main, ui] = await Promise.all([
  buildIcons().then(buildDockTile),
  Promise.all(
    [
      'index.html',
      'updates.html',
      'updates.css',
      'essential.html',
      'about.html',
      'information.html',
      'manager.html',
      'http-auth.html',
      'http-auth.css',
      'passkey.html',
      'passkey.css',
      'tasks.html',
      'theme-panel.html',
      'boost-panel.html',
      'picture.html',
      'picture.css',
      'document-picture.html',
      'document-picture.css',
    ].map((file) => copyFile('src/ui/' + file, 'dist/' + file)),
  ),
  build({
    ...common,
    define: { ...common.define, ARC_BUILD: JSON.stringify(stamp) },
    entryPoints: {
      updates: 'src/preload/updates.ts',
      essential: 'src/preload/essential.ts',
      about: 'src/preload/about.ts',
      picture: 'src/preload/picture.ts',
      speaker: 'src/preload/speaker.ts',
      'document-picture': 'src/preload/documentPicturePanel.ts',
      'saved-data': 'src/preload/savedData.ts',
      'http-auth': 'src/preload/httpAuth.ts',
      passkey: 'src/preload/passkey.ts',
      'task-panel': 'src/preload/taskPanel.ts',
      'theme-panel': 'src/preload/themePanel.ts',
      'boost-panel': 'src/preload/boostPanel.ts',
      main: 'src/main/index.ts',
      'history-worker': 'src/main/historyWorker.ts',
      'history-checkpoint': 'src/main/checkpointWorker.ts',
      'filter-worker': 'src/main/filterWorker.ts',
      'history-import': 'src/main/historyImportWorker.ts',
      'arc-switch': 'src/main/arcSwitch/worker.ts',
      'web-archive': 'src/main/archiveWorker.ts',
      'extension-package': 'src/main/extensionWorker.ts',
      'network-rules': 'src/main/netRules/worker.ts',
      'archive-import': 'src/main/archiveImportWorker.ts',
      'note-import': 'src/main/arcSwitch/noteWorker.ts',
      'spelling-import': 'src/main/arcSwitch/spellingWorker.ts',
      'command-import': 'src/main/commandImportWorker.ts',
      shell: 'src/preload/shell.ts',
      guest: 'src/preload/guest.ts',
      'global-privacy-control': 'src/preload/globalPrivacyControl.ts',
      'do-not-track': 'src/preload/doNotTrack.ts',
      receiver: 'src/preload/receiver.ts',
      'extension-popup': 'src/preload/extensionPopup.ts',
      'extension-namespaces': 'src/preload/extensionNamespaces.ts',
      'extension-tabs': 'src/preload/extensionTabs.ts',
    },
    platform: 'node',
    loader: { '.css': 'text', '.png': 'base64' },
    target: 'node22',
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    external: ['electron', 'electron-chrome-extensions', 'electron-chrome-web-store'],
  }),
  build({
    ...common,
    entryPoints: {
      app: 'src/ui/index.tsx',
      essential: 'src/ui/essential.css',
      manager: 'src/ui/saved/Manager.tsx',
      tasks: 'src/ui/tasks/Window.tsx',
      'theme-panel': 'src/ui/spaces/ThemeWindow.tsx',
      'boost-panel': 'src/ui/tools/BoostWindow.tsx',
      // Load the editor and its local services only when a Boost opens Code.
      'boost-code': 'src/ui/tools/boostMonaco.ts',
      'css.worker': 'node_modules/monaco-editor/esm/vs/languages/features/css/css.worker.js',
      'editor.worker': 'node_modules/monaco-editor/esm/vs/editor/editor.worker.js',
      'easel-worker': 'src/ui/tools/easelWorker.ts',
      'easel-publisher': 'src/ui/tools/export/publisher.ts',
      'portrait-worker': 'src/ui/tools/portraitWorker.ts',
    },
    platform: 'browser',
    // The upstream catalogue is unmodified on disk. Its platform
    // version strings are not needed in the browser.
    plugins: [
      spaceTextures,
      easelAssets,
      {
        name: 'emoji-index',
        setup(builder) {
          builder.onLoad({ filter: /[/\\]emoji[/\\]emoji\.json$/ }, async ({ path }) => {
            const data = JSON.parse(await readFile(path, 'utf8'))
            const entries = data.map(({ unicode_version, ios_version, ...item }) => item)
            return { loader: 'json', contents: JSON.stringify(entries) }
          })
        },
      },
    ],
    target: 'chrome140',
    format: 'esm',
    loader: { '.ttf': 'file', '.woff2': 'file', '.svg': 'file', '.png': 'file', '.jpg': 'file' },
    assetNames: 'assets/[name]-[hash]',
  }),
  buildFilters(),
])
await writeNotices([main, ui])
await writeFile('dist/build.json', JSON.stringify(stamp) + '\n')
