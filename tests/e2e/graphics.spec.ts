import { test, expect, mod, type Desktop } from './browser'
import { movieFixture } from './movieFixture'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const choice = (d: Desktop) =>
  d.page.getByRole('switch', { name: 'Use graphics acceleration when available' })
const relaunch = (d: Desktop) => d.page.getByRole('button', { name: 'Relaunch', exact: true })
const graphics = (d: Desktop) => d.page.evaluate(() => window.arc.request('graphicsControls', undefined))
const file = (d: Desktop) => join(d.profile, 'Graphics acceleration')

test('graphics acceleration changes on restart, plays a movie in software and can be turned back on', async ({
  desktop: d,
}, info) => {
  test.setTimeout(80000)
  await d.skip()
  const initial = await d.app.evaluate(({ app }) => app.isHardwareAccelerationEnabled())
  expect(await graphics(d)).toEqual({ active: true, enabled: true, managed: false })
  await d.open('arc://settings/system')
  const toggle = choice(d)
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await toggle.click()
  await expect(relaunch(d)).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(await graphics(d)).toMatchObject({ active: true, enabled: false })
  expect(await d.app.evaluate(({ app }) => app.isHardwareAccelerationEnabled())).toBe(initial)
  expect(await readFile(file(d), 'utf8')).toBe('0')
  await d.snap(info.outputPath('graphics-relaunch.png'))
  await d.restart()
  expect(await graphics(d)).toEqual({ active: false, enabled: false, managed: false })
  expect(await d.app.evaluate(({ app }) => app.isHardwareAccelerationEnabled())).toBe(false)
  await expect(choice(d)).toHaveAttribute('aria-checked', 'false')
  await expect(relaunch(d)).toHaveCount(0)
  await d.open()
  await d.ready('Hotel de Russie')
  const clip = (await movieFixture('long')).toString('base64')
  await d.guest(`(async () => {
    const video = window.video = document.createElement('video')
    video.src = 'data:video/webm;base64,${clip}'
    video.muted = video.loop = video.controls = true
    document.body.prepend(video)
    window.stamps = new Set()
    const frame = (_,data)=>{stamps.add(data.mediaTime); if(stamps.size < 4)video.requestVideoFrameCallback(frame)}
    video.requestVideoFrameCallback(frame)
    await video.play()
    return true
  })()`)
  await expect.poll(() => d.guest('stamps.size')).toBe(4)
  await expect.poll(() => d.guest('video.currentTime')).toBeGreaterThan(0.25)
  await d.open('arc://settings/system')
  await choice(d).click()
  await expect(relaunch(d)).toBeEnabled()
  await d.restart()
  expect(await graphics(d)).toEqual({ active: true, enabled: true, managed: false })
  expect(await readFile(file(d), 'utf8')).toBe('1')
  expect(await d.app.evaluate(({ app }) => app.isHardwareAccelerationEnabled())).toBe(initial)
})

test('other windows can reverse the pending graphics preference and private windows cannot change it', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/system')
  await choice(d).click()
  await expect(relaunch(d)).toBeVisible()
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+n')
  const other = await wait
  await expect(other.getByRole('dialog', { name: 'Command Bar' })).toBeVisible()
  await other.keyboard.press('Escape')
  await other.evaluate(() => window.arc.request('graphicsControls', true))
  await expect(choice(d)).toHaveAttribute('aria-checked', 'true')
  await expect(relaunch(d)).toHaveCount(0)
  const next = d.app.waitForEvent('window')
  await other.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  const incognito = await next
  await expect(incognito.locator('.app')).toBeVisible()
  expect(
    await incognito.evaluate(() =>
      window.arc.request('graphicsControls', false).then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false)
  expect(await readFile(file(d), 'utf8')).toBe('1')
})

test('a failed graphics preference write keeps the applied choice and the original directory', async ({
  desktop: d,
}) => {
  await d.skip()
  await mkdir(file(d))
  await writeFile(join(file(d), 'marker'), 'still here')
  await d.open('arc://settings/system')
  await choice(d).click()
  await expect(d.page.getByRole('alert')).toContainText('Couldn’t save this setting')
  await expect(choice(d)).toHaveAttribute('aria-checked', 'true')
  await expect(relaunch(d)).toHaveCount(0)
  expect(await readFile(join(file(d), 'marker'), 'utf8')).toBe('still here')
})

test('a disable-gpu launch takes precedence without overwriting the next ordinary launch', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.shutdown()
  await writeFile(file(d), '1')
  await d.launch('./tests/e2e/softwareGraphics.cjs')
  expect(await graphics(d)).toEqual({ active: false, enabled: false, managed: true })
  await d.open('arc://settings/system')
  await expect(choice(d)).toHaveAttribute('aria-checked', 'false')
  await expect(choice(d)).toBeDisabled()
  await expect(relaunch(d)).toHaveCount(0)
  expect(
    await d.page.evaluate(() =>
      window.arc.request('graphicsControls', true).then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false)
  expect(await readFile(file(d), 'utf8')).toBe('1')
  await d.restart()
  expect(await graphics(d)).toEqual({ active: true, enabled: true, managed: false })
})

test('cancelling the graphics relaunch keeps the window open and permits reversing the pending change', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open('arc://settings/system')
  await choice(d).click()
  const setWarning = async (value: boolean) => {
    await d.page.evaluate(async (value) => {
      const { revision } = await window.arc.request('bootstrap', undefined)
      window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'warnBeforeQuit'], value }])
    }, value)
  }
  await setWarning(true)
  try {
    await relaunch(d).click()
    const warning = d.page.getByRole('dialog', { name: 'Relaunch Arc?' })
    await expect(warning).toBeVisible()
    await d.page.keyboard.press('Escape')
    await expect(warning).toHaveCount(0)
    expect(await graphics(d)).toMatchObject({ active: true, enabled: false })
    await choice(d).click()
    await expect(relaunch(d)).toHaveCount(0)
    expect(await graphics(d)).toMatchObject({ active: true, enabled: true })
  } finally {
    await setWarning(false)
  }
})
