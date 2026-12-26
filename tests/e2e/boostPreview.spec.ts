import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect } from './browser'

test('editing a disabled Boost previews only its design, leaving the active Boost and both scripts alone', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const url = new URL(d.url)
  const target = {
    host: url.hostname,
    profileId: data.profiles[0].id,
    hue: 0,
    saturation: 100,
    brightness: 100,
    contrast: 100,
    invert: false,
    font: '',
    size: 100,
    case: 'none' as const,
    hidden: [],
    jsOrigin: url.origin,
    jsEnabled: true,
  }
  data.boosts.push(
    {
      ...target,
      id: 'live',
      enabled: true,
      name: 'Regular',
      css: 'header {letter-spacing: 8px !important}',
      js: 'window.liveRuns = (window.liveRuns || 0) + 1',
    },
    {
      ...target,
      id: 'disabled',
      enabled: false,
      name: 'Experiment',
      css: 'header {letter-spacing: 14px !important}',
      js: 'window.experimentRan = true',
      hidden: ['#new'],
    },
  )
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  const appearance = () =>
    d.guest(`[
    getComputedStyle(document.querySelector('header')).letterSpacing,
    !!document.querySelector('#new').getClientRects().length,
    window.liveRuns, !!window.experimentRan
  ]`)
  const editor = p.getByRole('dialog', { name: 'Boost Editor' })
  await expect.poll(appearance).toEqual(['8px', true, 1, false])
  const open = async () => {
    await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
    await p.getByLabel('Edit Experiment').click()
    await expect(editor).toBeVisible()
    await expect.poll(appearance).toEqual(['14px', false, 1, false])
  }
  await open()
  const tile = editor.getByRole('button', { name: 'Avenir', exact: true })
  await tile.click()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await d.snap(info.outputPath('preview-disabled-boost.png'))
  expect((await d.snapshot()).boosts.map((b) => b.enabled)).toEqual([true, false])
  await editor.getByLabel('Undo').click()
  await expect(tile).toHaveAttribute('aria-pressed', 'false')
  await tile.click()
  await editor.getByLabel('Done', { exact: true }).click()
  await expect.poll(appearance).toEqual(['8px', true, 1, false])
  await open()
  await expect(tile).toHaveAttribute('aria-pressed', 'true')
  await editor.getByRole('button', { name: 'Code', exact: true }).click()
  await editor.getByRole('tab', { name: 'JS', exact: true }).click()
  await editor.getByLabel('Boost JavaScript').fill('window.experimentRan = "edited"')
  await editor.getByRole('button', { name: 'Save Script…' }).click()
  await editor.getByRole('button', { name: 'Save for Later' }).click()
  await editor.getByRole('button', { name: 'Back' }).click()
  await expect.poll(appearance).toEqual(['14px', false, 1, false])
  await editor.getByLabel('Done', { exact: true }).click()
  await expect.poll(appearance).toEqual(['8px', true, 1, false])
  expect((await d.snapshot()).boosts.map((b) => b.enabled)).toEqual([true, false])
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect.poll(appearance).toEqual(['8px', true, 1, false])
})
