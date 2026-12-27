import { execFileSync } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'

// The Dock loads its own copy independently of the app, including on
// Intel hosts. Keep the non-default drawings inside its signed bundle.
export async function buildDockTile(iconCount) {
  if (process.platform !== 'darwin') return
  const bundle = 'dist/PlugIns/ArcRebuilt.docktileplugin'
  const contents = bundle + '/Contents'
  await mkdir(contents + '/MacOS', { recursive: true })
  await mkdir(contents + '/Resources', { recursive: true })
  await copyFile('src/mac/DockTile.plist', contents + '/Info.plist')
  for (let i = 1; i < iconCount; i++)
    await copyFile('dist/icon-' + i + '.png', contents + '/Resources/icon-' + i + '.png')
  execFileSync(
    'xcrun',
    [
      'clang',
      '-DDOCK_ICON_COUNT=' + iconCount,
      '-arch',
      'x86_64',
      '-arch',
      'arm64',
      '-mmacosx-version-min=13.0',
      '-fobjc-arc',
      '-Werror',
      '-O2',
      '-bundle',
      '-framework',
      'AppKit',
      'src/mac/DockTile.m',
      '-o',
      contents + '/MacOS/ArcRebuiltDockTile',
    ],
    { stdio: 'inherit' },
  )
  execFileSync('codesign', ['--force', '--sign', '-', '--options', 'runtime', bundle], {
    stdio: 'inherit',
  })
}
