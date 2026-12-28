import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { rm } from 'node:fs/promises'

export async function buildMacWindow() {
  if (process.platform !== 'darwin') return
  const headers = createRequire(import.meta.url)('node-api-headers').include_dir
  const output = 'dist/window.node'
  try {
    execFileSync(
      'xcrun',
      [
        'clang',
        '-arch',
        'arm64',
        '-arch',
        'x86_64',
        '-mmacosx-version-min=12.0',
        '-Werror',
        '-fobjc-arc',
        '-fvisibility=hidden',
        '-DNAPI_VERSION=8',
        '-O2',
        '-I',
        headers,
        '-bundle',
        '-undefined',
        'dynamic_lookup',
        '-framework',
        'AppKit',
        '-framework',
        'ImageIO',
        '-framework',
        'QuartzCore',
        '-framework',
        'CoreGraphics',
        '-framework',
        'UniformTypeIdentifiers',
        'src/mac/wallpaper.m',
        'src/mac/scroll.m',
        'src/mac/edge.m',
        'src/mac/picture.m',
        'src/mac/media.m',
        'src/mac/little.m',
        'src/mac/themePanel.m',
        'src/mac/window.m',
        'src/mac/windowButtons.m',
        'src/mac/focus.m',
        'src/mac/savePage.m',
        'src/mac/sitePrompt.m',
        'src/mac/pasteboard.m',
        'src/mac/edit.m',
        'src/mac/symbols.m',
        'src/mac/events.m',
        '-o',
        output,
      ],
      { stdio: 'inherit' },
    )
  } catch (error) {
    await rm(output, { force: true })
    if (process.env.CI) throw error
    console.warn(
      'AppKit helper unavailable. Install Xcode Command Line Tools to use native window dragging.',
    )
  }
}
