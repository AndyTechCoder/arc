import { test, expect } from './browser'

test('Boost wheel, fonts, Zap, CSS, and per-site enablement survive restart', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`(()=>{
    const swatch=document.createElement("span")
    swatch.id='swatch'
    swatch.style.cssText='padding:5px;background:white;color:black'
    swatch.textContent='Local colors'
    document.body.append(swatch)
    const photo=new Image(15,15)
    photo.src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15"><rect width="15" height="15" fill="red"/></svg>'
    document.body.append(photo)
  })()`)
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.getByRole('dialog', { name: 'Boost Editor' })
  await expect(panel).toBeVisible()
  await d.snap(info.outputPath('boost.png'))
  expect(await panel.boundingBox()).toMatchObject({ width: 183, height: 588, x: 831 })
  const wheel = panel.locator('.boost-wheel')
  await wheel.click({ position: { x: 73, y: 20 } })
  await expect
    .poll(() => d.guest('getComputedStyle(document.getElementById("swatch")).backgroundColor'))
    .not.toBe('rgb(255, 255, 255)')
  expect(await d.guest('getComputedStyle(document.querySelector("img")).filter')).toBe('none')
  expect(await d.guest('getComputedStyle(document.documentElement).filter')).toBe('none')
  await panel.getByLabel('Advanced color controls').click()
  await d.snap(info.outputPath('boost-advanced.png'))
  await panel.getByLabel('Advanced color controls').click()
  await panel.getByRole('button', { name: 'Georgia', exact: true }).click()
  await expect.poll(() => d.guest('getComputedStyle(document.body).fontFamily')).toMatch(/Georgia/)
  await panel.getByRole('button', { name: 'Zap', exact: true }).click()
  const loc = await d.guest<{ x: number; y: number }>(
    'document.querySelector("h1").getBoundingClientRect().toJSON()',
  )
  const view = (await p.locator('webview').boundingBox())!
  await p.mouse.move(view.x + loc.x + 60, view.y + loc.y + 18)
  await p.mouse.down()
  await p.mouse.up()
  await expect.poll(() => d.guest('getComputedStyle(document.querySelector("h1")).display')).toBe('none')
  await panel.getByLabel('Zapped elements').click()
  await panel.getByRole('button', { name: /Restore/ }).click()
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("h1")).display'))
    .toBe('block')
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  const css = panel.getByLabel('Boost CSS')
  await css.fill('header { letter-spacing: 8px !important; }')
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('8px')
  await panel.getByRole('tab', { name: 'JS', exact: true }).click()
  await panel.getByLabel('Boost JavaScript').fill('document.body.dataset.note="ok"')
  await panel.getByRole('button', { name: 'Save Script…' }).click()
  await expect(panel.getByText(/Only run code/)).toBeVisible()
  expect(await d.guest('document.body.dataset.note')).toBe(undefined)
  await panel.getByRole('button', { name: 'Save and Run' }).click()
  await expect.poll(() => d.guest('document.body.dataset.note')).toBe('ok')
  await panel.getByRole('button', { name: 'Back' }).click()
  await panel.getByLabel('Done').click()
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('3px')
  await p.getByRole('switch', { name: 'My Boost' }).click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  expect((await d.snapshot()).boosts.length).toBe(1)
  await d.restart()
  await d.ready('Hotel de Russie')
  await expect
    .poll(() => d.guest('getComputedStyle(document.querySelector("header")).letterSpacing'))
    .toBe('8px')
  await expect.poll(() => d.guest('document.body.dataset.note')).toBe('ok')
})
