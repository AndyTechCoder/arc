// Optional, isolated CI measurement of the OS layer underneath the theme.
// Read a small patch in the center of two test-owned windows. Print numbers
// only and remove the temporary patch after every sample.
const { app, BrowserWindow, nativeImage, nativeTheme, screen } = require('electron')
const { mkdtempSync, unlinkSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { execFileSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')

if (
  process.platform !== 'darwin' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted'
) {
  console.error('Only available on a disposable GitHub-hosted Mac runner')
  app.exit(1)
} else {
  const dir = mkdtempSync(join(tmpdir(), 'material-'))
  app.setPath('userData', dir)
  app
    .whenReady()
    .then(async () => {
      const { width, height } = screen.getPrimaryDisplay().workAreaSize
      const x = Math.floor(width / 2),
        y = Math.floor(height / 2)
      const common = {
        x: x - 150,
        y: y - 150,
        width: 300,
        height: 300,
        titleBarStyle: 'hidden',
        show: false,
        hasShadow: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      }
      const back = new BrowserWindow({ ...common, backgroundColor: '#000000' })
      const sheet = new BrowserWindow({
        ...common,
        vibrancy: 'under-window',
        visualEffectState: 'active',
        backgroundColor: '#00000000',
      })
      const blank = 'data:text/html,<!doctype html><title>Material sample</title>'
      await Promise.all([back.loadURL(blank), sheet.loadURL(blank)])
      const capture = () => {
        if (
          !back.isVisible() ||
          (sheet.isVisible() && !sheet.isFocused()) ||
          (!sheet.isVisible() && !back.isFocused())
        )
          throw Error('Sample window lost focus')
        const file = join(dir, 'sample.png')
        execFileSync('/usr/sbin/screencapture', ['-x', '-R' + [x - 4, y - 4, 8, 8].join(','), file])
        const image = nativeImage.createFromPath(file)
        unlinkSync(file)
        const bytes = image.toBitmap()
        if (!bytes.length) throw Error('No pixels in sample')
        return [2, 1, 0].map((i) => {
          let sum = 0
          for (; i < bytes.length; i += 4) sum += bytes[i]
          return Math.round((sum * 4) / bytes.length)
        })
      }
      back.show()
      app.focus({ steal: true })
      for (const mode of ['light', 'dark']) {
        nativeTheme.themeSource = mode
        for (const shade of ['#000000', '#FFFFFF', '#808080', '#205DB1']) {
          sheet.hide()
          back.focus()
          back.setBackgroundColor(shade)
          await back.loadURL(blank + '<style>body{background:' + encodeURIComponent(shade) + '}</style>')
          await wait(470)
          const reference = capture()
          const target = [1, 3, 5].map(i => parseInt(shade.slice(i, i + 2), 16))
          if (reference.some((value, i) => Math.abs(value - target[i]) > 6))
            throw Error('Calibration window is obscured')
          const sample = { mode, shade, reference }
          sheet.show()
          sheet.focus()
          for (const type of ['under-window', 'hud', 'sidebar', 'window', 'content', 'under-page', 'titlebar', 'menu', 'selection', 'popover', 'sheet', 'fullscreen-ui', 'tooltip', 'header']) {
            sheet.setVibrancy(type)
            await wait(520)
            sample[type] = capture()
          }
          console.log('material', JSON.stringify(sample))
        }
      }
    })
    .then(
      () => app.exit(0),
      (error) => {
        console.error(error)
        app.exit(1)
      },
    )
}
