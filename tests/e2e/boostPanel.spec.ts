import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { originalBoostEdits } from '../../src/shared/boost'
import { createWorkspace } from '../../src/shared/workspace'
import { test, expect, mod, type Desktop } from './browser'
import { pick } from './nativeMenu'
import { captureNative } from './windowCapture'
import { boostFrame, boostPosition } from '../../src/shared/boostPanel'

test.use({ boostWindow: true })

async function setup(d: Desktop) {
  await d.skip()
  const p = d.page
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const owner = await d.app.browserWindow(p)
  await owner.evaluate(
    (win, work) => win.setBounds({ x: work.x + 12, y: work.y + 35, width: 800, height: 564 }),
    area,
  )
  await d.open()
  await d.ready('Hotel de Russie')
  const host = await owner.evaluate((w) => w.getContentBounds())
  await owner.dispose()
  const open = async () => {
    await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
    const opening = d.app.waitForEvent('window')
    await p.getByRole('button', { name: 'New Boost' }).click()
    return opening
  }
  const panel = await open()
  const editor = panel.getByRole('dialog', { name: 'Boost Editor' })
  await expect(editor).toBeVisible()
  const handle = await d.app.browserWindow(panel)
  const bounds = () => handle.evaluate((w) => w.getContentBounds())
  const expected = boostFrame(area, boostPosition(host), 'palette')!
  await expect.poll(bounds).toEqual(expected.frame)
  await expect
    .poll(() => editor.evaluate((el) => Math.round(el.getBoundingClientRect().width)))
    .toBe(183)
  return { panel, editor, handle, bounds, host, area, expected }
}

test('the floating Boost editor spans the window edge, edits the live site and groups a drag into one undo', async ({
  desktop: d,
}, info) => {
  const { panel, editor, handle, bounds, host, area, expected } = await setup(d)
  try {
    expect(expected.frame.x + 183).toBeGreaterThan(host.x + host.width)
    await expect(d.page.locator('.boost-editor')).toHaveCount(0)
    expect(await panel.evaluate(() => typeof window.arc)).toBe('undefined')
    expect(
      await handle.evaluate((w) => [
        w.getParentWindow()?.getTitle() !== undefined,
        w.webContents.getLastWebPreferences()?.sandbox,
        w.webContents.getLastWebPreferences()?.nodeIntegration,
      ]),
    ).toEqual([true, true, false])
    await captureNative(handle, info.outputPath('boost-window.png'), true)
    const wheel = editor.getByLabel('Boost color wheel')
    const box = (await wheel.boundingBox())!
    const brush = async () => (await d.snapshot()).boosts[0]
    await panel.mouse.move(box.x + 73, box.y + 55)
    await panel.mouse.down()
    await panel.mouse.move(box.x + 117, box.y + 76, { steps: 10 })
    await panel.mouse.up()
    await expect.poll(async () => (await brush()).strength).toBeGreaterThan(0.65)
    const tint = await brush()
    await editor.getByLabel('Undo').click()
    await expect.poll(async () => (await brush()).strength).toBeUndefined()
    await expect(editor.getByLabel('Undo')).toBeDisabled()
    await panel.keyboard.press(mod + '+Shift+z')
    await expect.poll(brush).toEqual(tint)
    const advanced = editor.getByLabel('Advanced color controls')
    await advanced.click()
    await expect.poll(bounds).toEqual(boostFrame(area, expected.at, 'advanced')!.frame)
    const fly = editor.locator('.advanced-colors')
    await expect(fly).toBeVisible()
    await expect.poll(async () => Math.round((await fly.boundingBox())!.width)).toBe(224)
    const flyBox = (await fly.boundingBox())!
    expect(flyBox.x).toBeGreaterThanOrEqual(0)
    expect(flyBox.x + flyBox.width).toBeLessThanOrEqual(250)
    await captureNative(handle, info.outputPath('boost-advanced.png'), true)
    if (process.platform === 'darwin') await expect(panel.locator('body')).toHaveClass(/boost-material/)
    const light = fly.getByLabel('Brightness')
    await light.press('ArrowRight')
    await expect(light).toHaveValue('60')
    await expect.poll(async () => (await brush()).brightness).toBe(120)
    await light.press('ArrowDown')
    await expect(light).toHaveValue('50')
    await expect.poll(async () => (await brush()).brightness).toBe(100)
    await light.press('End')
    await light.press('ArrowUp')
    await expect.poll(async () => (await brush()).brightness).toBe(200)
    await panel.keyboard.press(mod + '+z')
    await expect.poll(async () => (await brush()).brightness).toBe(100)
    await panel.keyboard.press('Escape')
    await expect(fly).toBeHidden()
    await expect(panel.locator('body')).not.toHaveClass(/boost-material/)
    await expect.poll(bounds).toEqual(expected.frame)
    await editor.getByRole('button', { name: 'Avenir', exact: true }).click()
    await expect.poll(() => d.guest('getComputedStyle(document.body).fontFamily')).toContain('Avenir')
    await pick(d, editor.locator('.boost-title'), ['Rename this Boost…'], false, 'left')
    const name = editor.getByLabel('Boost name')
    await name.fill('Reading')
    await name.press('Enter')
    await expect.poll(async () => (await brush()).name).toBe('Reading')
    await editor.getByLabel('Done', { exact: true }).click()
    await expect.poll(() => panel.isClosed()).toBe(true)
  } finally {
    await handle.dispose()
  }
})

test('the Boost title menu keeps Advanced in place until an action is chosen', async ({
  desktop: d,
}) => {
  const { panel, editor, handle, bounds, area, expected } = await setup(d)
  const title = editor.locator('.boost-title')
  const sliders = editor.locator('.advanced-colors')
  const advanced = editor.getByLabel('Advanced color controls')
  type Host = typeof Electron.Menu & { cancelBoost?: () => void }
  try {
    await advanced.click()
    const frame = boostFrame(area, expected.at, 'advanced')!.frame
    await expect.poll(bounds).toEqual(frame)
    await expect
      .poll(() =>
        sliders.evaluate((pop) => {
          const area = pop.getBoundingClientRect()
          return [...pop.querySelectorAll('input')].map((input) => {
            const track = input.getBoundingClientRect()
            return [track.x - area.x, track.y + track.height / 2 - area.y, track.width]
          })
        }),
      )
      .toEqual([
        [19, 55, 186],
        [19, 117, 186],
        [19, 179, 186],
      ])
    await expect.poll(() => sliders.boundingBox()).toEqual({ x: 13, y: 271, width: 224, height: 206 })
    if (process.platform === 'darwin') await expect(panel.locator('body')).toHaveClass(/boost-material/)
    await sliders.getByLabel('Contrast').press('ArrowRight')
    await expect(sliders.getByLabel('Contrast')).toHaveValue('60')
    // Hold the real popup request open so the test observes the window
    // while the mouse is over the menu, as well as after cancellation.
    await d.app.evaluate(({ Menu }) => {
      const popup = Menu.prototype.popup
      Menu.prototype.popup = function (options) {
        Menu.prototype.popup = popup
        if (this.items.some((item) => item.label === 'Shuffle'))
          (Menu as Host).cancelBoost = () => options?.callback?.()
      }
    })
    await title.click()
    await expect.poll(() => d.app.evaluate(({ Menu }) => !!(Menu as Host).cancelBoost)).toBe(true)
    await expect(sliders).toBeVisible()
    await expect(title).toHaveAttribute('aria-expanded', 'true')
    await panel.evaluate(() => window.dispatchEvent(new Event('blur')))
    await expect(advanced).toHaveAttribute('aria-expanded', 'true')
    expect(await bounds()).toEqual(frame)
    await d.app.evaluate(({ Menu }) => {
      const owner = Menu as Host
      owner.cancelBoost!()
      delete owner.cancelBoost
    })
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await expect(sliders.getByLabel('Contrast')).toHaveValue('60')
    expect(await bounds()).toEqual(frame)
    await pick(d, title, ['Rename this Boost…'], false, 'left')
    await expect(sliders).toBeHidden()
    await expect(advanced).toHaveAttribute('aria-expanded', 'false')
    await expect.poll(bounds).toEqual(expected.frame)
    const name = editor.getByLabel('Boost name')
    await expect(name).toBeFocused()
    await name.fill('Weekend')
    await panel.keyboard.press('Enter')
    await expect(title).toHaveText('Weekend')
  } finally {
    await handle.dispose()
  }
})

test('the floating Code pane expands leftward, keeps CSS typing local and requires a separate script decision', async ({
  desktop: d,
}, info) => {
  const { panel, editor, handle, bounds, area, expected } = await setup(d)
  try {
    await editor.getByRole('button', { name: 'Code', exact: true }).click()
    const wide = boostFrame(area, expected.at, 'code')!
    await expect.poll(bounds).toEqual(wide.frame)
    expect(wide.at.right).toBe(expected.at.right)
    const css = editor.getByLabel('Boost CSS')
    const stylesheet = 'body { --example: garden; }'
    await css.pressSequentially(stylesheet)
    await expect(css).toHaveValue(stylesheet)
    await expect
      .poll(() => d.guest("getComputedStyle(document.body).getPropertyValue('--example').trim()"))
      .toBe('garden')
    await captureNative(handle, info.outputPath('boost-code.png'), true)
    await editor.getByRole('tab', { name: 'JS', exact: true }).click()
    await editor.getByLabel('Boost JavaScript').fill('window.localTest = 47')
    await editor.getByRole('button', { name: 'Save Script…' }).click()
    await expect(editor.locator('.script-permission')).toContainText(new URL(d.url).origin)
    await editor.getByRole('button', { name: 'Cancel' }).click()
    expect(await d.guest('window.localTest')).toBeUndefined()
    await editor.getByRole('button', { name: 'Save Script…' }).click()
    await editor.getByRole('button', { name: 'Save and Run' }).click()
    await expect.poll(() => d.guest('window.localTest')).toBe(47)
    await editor.getByRole('button', { name: 'Back', exact: true }).click()
    await expect.poll(bounds).toEqual(expected.frame)
    await panel.keyboard.down(mod)
    await panel.keyboard.down('w')
    await expect.poll(() => panel.isClosed()).toBe(true)
    expect(await d.guest('window.localTest')).toBe(47)
  } finally {
    await handle.dispose()
  }
})

test('the palette moves past the browser edge and page Zaps undo in the same window', async ({
  desktop: d,
}) => {
  const { panel, editor, handle, bounds, expected, area } = await setup(d)
  const p = d.page
  try {
    await panel.mouse.move(110, 565)
    await panel.mouse.down()
    await panel.mouse.move(70, 545)
    await panel.mouse.up()
    const moved = boostFrame(
      area,
      { right: expected.at.right - 40, top: expected.at.top - 20 },
      'palette',
    )!
    await expect.poll(bounds).toEqual(moved.frame)
    await editor.getByLabel('Zap', { exact: true }).click()
    const veil = p.locator('.zap-veil')
    await expect(veil).toBeVisible()
    const box = (await veil.boundingBox())!
    const point = await d.guest<{ x: number; y: number }>(`(()=>{
      const r=document.querySelector('#link').getBoundingClientRect()
      return {x:(r.x+r.width/2)/innerWidth,y:(r.y+r.height/2)/innerHeight}
    })()`)
    await p.mouse.move(box.x + box.width * point.x, box.y + box.height * point.y)
    await expect(veil.locator('i')).toBeVisible()
    await p.mouse.down()
    await p.mouse.up()
    await p.getByRole('button', { name: 'Zap this', exact: true }).click()
    const hidden = () => d.guest('getComputedStyle(document.querySelector("#link")).display')
    await expect.poll(hidden).toBe('none')
    await expect(editor.locator('.boost-hidden-count')).toHaveText('1')
    await editor.getByLabel('Undo').click()
    await expect.poll(hidden).not.toBe('none')
    await expect.poll(bounds).toEqual(moved.frame)
    await panel.keyboard.press('Escape')
    await expect(veil).toBeHidden()
    await expect(editor).toBeVisible()
    // Keydown closes the native target before Playwright can send keyup.
    await panel.keyboard.down('Escape')
    await expect.poll(() => panel.isClosed()).toBe(true)
  } finally {
    await handle.dispose()
  }
})

test('in a short Library Peek the floating palette keeps full-size tools and closes with the page', async ({
  desktop: d,
}) => {
  const { panel, editor, handle, expected } = await setup(d)
  try {
    await editor.getByRole('button', { name: 'Avenir', exact: true }).click()
    await editor.getByLabel('Done', { exact: true }).click()
    await expect.poll(() => panel.isClosed()).toBe(true)
    const p = d.page
    await p.getByRole('button', { name: 'Library', exact: true }).click()
    await p.locator('.library-rail').getByRole('button', { name: 'Boosts' }).click()
    const query = p.locator('.library-tools input')
    await query.fill('my boo')
    const opening = d.app.waitForEvent('window')
    await p.locator('.boost-row .row-info').click()
    const tools = await opening
    const boost = tools.getByRole('dialog', { name: 'Boost Editor' })
    await expect(boost).toBeVisible()
    const h = await d.app.browserWindow(tools)
    try {
      await expect.poll(() => h.evaluate((w) => w.getContentBounds())).toEqual(expected.frame)
      await expect(boost.getByRole('button', { name: 'Avenir', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(boost.getByRole('button', { name: 'Code', exact: true })).toBeInViewport({ ratio: 1 })
      await p.getByLabel('Close Peek', { exact: true }).click()
      await expect.poll(() => tools.isClosed()).toBe(true)
      await expect(query).toHaveValue('my boo')
    } finally {
      await h.dispose()
    }
  } finally {
    await handle.dispose()
  }
})

test('Boost Code completes CSS locally, changes a color on the live page and keeps both buffers', async ({
  desktop: d,
}, info) => {
  const { panel, editor, handle } = await setup(d)
  const external: string[] = []
  const errors: string[] = []
  panel.on('request', (req) => {
    if (/^https?:/i.test(req.url())) external.push(req.url())
  })
  panel.on('pageerror', (e) => errors.push(e.message))
  try {
    await editor.getByRole('button', { name: 'Code', exact: true }).click()
    const area = editor.locator('.boost-code-editor')
    const css = editor.getByLabel('Boost CSS')
    await expect(css).toBeFocused()
    await expect(area.locator('.monaco-editor')).toBeVisible()
    await panel.keyboard.type('article {')
    await panel.keyboard.press('Enter')
    await panel.keyboard.type('bac')
    const hints = area.locator('.suggest-widget.visible')
    await expect(hints).toBeVisible()
    await expect(hints.locator('.monaco-list-row').first()).toContainText('background-color')
    await panel.screenshot({ path: info.outputPath('boost-hints.png') })
    await panel.keyboard.press('Tab')
    await expect(area.locator('.view-lines')).toContainText('background-color')
    await expect(hints).toHaveCount(0)

    await panel.keyboard.press(mod + '+a')
    await panel.keyboard.insertText('h1 { color: #c8537a !important; }')
    const ink = () => d.guest('getComputedStyle(document.querySelector("h1")).color')
    await expect.poll(ink).toBe('rgb(200, 83, 122)')
    const swatch = area.locator('.colorpicker-color-decoration')
    await expect(swatch).toBeVisible()
    await swatch.hover()
    const palette = area.locator('.colorpicker-widget')
    await expect(palette).toBeVisible()
    await panel.screenshot({ path: info.outputPath('boost-picker.png') })
    await palette.locator('.saturation-wrap').click({ position: { x: 21, y: 41 } })
    await expect.poll(ink).not.toBe('rgb(200, 83, 122)')
    const changed = await ink()
    await expect(palette).toBeVisible()
    await panel.keyboard.press('Escape')
    await expect(palette).not.toBeVisible()
    await expect(editor).toBeVisible()
    await editor.getByRole('tab', { name: 'JS', exact: true }).click()
    await expect(editor.getByLabel('Boost JavaScript')).toBeFocused()
    await panel.keyboard.insertText('window.unapproved = true')
    await panel.keyboard.press(mod + '+s')
    const review = editor.getByRole('alertdialog')
    await expect(review).toBeVisible()
    await expect(review.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await panel.keyboard.press('Tab')
    await expect(review.getByRole('button', { name: 'Save and Run' })).toBeFocused()
    await panel.keyboard.press('Escape')
    await expect(review).toHaveCount(0)
    await expect(editor.getByLabel('Boost JavaScript')).toBeFocused()
    await editor.getByRole('tab', { name: 'CSS', exact: true }).click()
    await expect(css).toBeFocused()
    await expect.poll(ink).toBe(changed)
    await panel.keyboard.press(mod + '+z')
    await expect.poll(ink).toBe('rgb(200, 83, 122)')
    await editor.getByRole('tab', { name: 'JS', exact: true }).click()
    await expect(area.locator('.view-lines')).toContainText('window.unapproved')
    expect(await d.guest('window.unapproved')).toBeUndefined()
    await editor.getByRole('button', { name: 'Back' }).click()
    await editor.getByLabel('Undo').click()
    await expect.poll(() => d.snapshot().then((s) => s.boosts[0]?.css)).toBe('')
    await expect.poll(ink).not.toBe('rgb(200, 83, 122)')
    expect(external).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await handle.dispose()
  }
})

test('a floating Boost editor at the lower right of the display leaves all three Peek controls usable', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const area = await d.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const owner = await d.app.browserWindow(p)
  try {
    await owner.evaluate(
      (win, work) =>
        win.setBounds({
          x: work.x + work.width - 812,
          y: work.y + work.height - 577,
          width: 800,
          height: 564,
        }),
      area,
    )
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guestClick('#link', ['shift'])
    await d.ready('Italian Gardens')
    const buttons = p.locator('.peek-tools')
    await expect(buttons.getByRole('button')).toHaveCount(3)
    const col = (await buttons.boundingBox())!
    const opening = d.app.waitForEvent('window')
    await p.evaluate(() => window.arc.request('command', { id: 'boost' }))
    const panel = await opening
    const editor = panel.getByRole('dialog', { name: 'Boost Editor' })
    await expect(editor).toBeVisible()
    const frame = await d.app.browserWindow(panel)
    try {
      const host = await owner.evaluate((w) => w.getContentBounds())
      const right = () =>
        frame.evaluate((w) => {
          const { x, width } = w.getContentBounds()
          return x + width
        })
      await expect.poll(right).toBeLessThan(host.x + col.x)
      await editor.getByRole('button', { name: 'Code', exact: true }).click()
      await expect(editor.getByLabel('Boost CSS')).toBeVisible()
      await expect.poll(right).toBeLessThan(host.x + col.x)
      await p.getByLabel('Close Peek', { exact: true }).click()
      await expect.poll(() => panel.isClosed()).toBe(true)
      await d.ready('Hotel de Russie')
    } finally {
      await frame.dispose()
    }
  } finally {
    await owner.dispose()
  }
})

test('the Shadow color arrows cross the far side of the wheel in either direction', async ({
  desktop: d,
}) => {
  const { panel, editor, handle } = await setup(d)
  try {
    const wheel = editor.getByLabel('Boost color wheel')
    const box = (await wheel.boundingBox())!
    const knob = wheel.getByLabel('Shadow color')
    const from = (await knob.boundingBox())!
    await panel.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await panel.mouse.down()
    // Land two points below the negative horizontal axis, within a
    // five-degree nudge of the other half of the orbit.
    await panel.mouse.move(box.x + box.width / 2 - 50, box.y + box.height / 2 + 2, { steps: 6 })
    await panel.mouse.up()
    const offset = async () => (await d.snapshot()).boosts[0].darkOffset
    await expect.poll(offset).toBeGreaterThan(175)
    const start = (await offset())!
    expect(start).toBeLessThan(180)
    await knob.press('ArrowRight')
    await expect.poll(offset, { timeout: 3500 }).toBeCloseTo(start + 5 - 360, 3)
    await knob.press('ArrowLeft')
    await expect.poll(offset).toBeCloseTo(start, 3)
    await editor.getByLabel('Undo').click()
    await expect.poll(offset).toBeCloseTo(start + 5 - 360, 3)
    await editor.getByLabel('Done', { exact: true }).click()
    await expect.poll(() => panel.isClosed()).toBe(true)
  } finally {
    await handle.dispose()
  }
})

test('the floating editor keeps a Boost draft isolated across CSS edits, cancel and discard', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  data.onboarded = true
  const host = new URL(d.url).hostname
  const styleDraft = { host, text: 'h1 { color: rebeccapurple !important; }' }
  const scriptDraft = { host, text: 'document.body.dataset.unapproved = "draft"' }
  data.boosts.push({
    ...originalBoostEdits(),
    id: 'paper',
    host,
    profileId: data.profiles[0].id,
    enabled: false,
    name: 'Paper',
    styleDraft,
    scriptDraft,
  })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  const opening = d.app.waitForEvent('window')
  await p.getByLabel('Edit Paper').click()
  const panel = await opening
  const editor = panel.getByRole('dialog', { name: 'Boost Editor' })
  await editor.getByRole('button', { name: 'Code', exact: true }).click()
  const style = 'h1 { color: #c8537a !important; }'
  const field = editor.getByLabel('Boost CSS')
  await expect(field).toBeFocused()
  await expect(editor.locator('.view-lines')).toContainText('rebeccapurple')
  const ink = () => d.guest('getComputedStyle(document.querySelector("h1")).color')
  const original = await ink()
  expect(original).not.toBe('rgb(102, 51, 153)')
  await panel.keyboard.press(mod + '+a')
  await panel.keyboard.insertText(style)
  await panel.keyboard.press(mod + '+s')
  const prompt = editor.getByRole('alertdialog')
  await expect(prompt).toContainText('live preview')
  await expect(prompt).toContainText(new URL(d.url).origin)
  const model = async () => (await d.snapshot()).boosts[0]
  expect(await model()).toMatchObject({ styleDraft, scriptDraft, css: '', js: '' })
  expect(await ink()).toBe(original)
  await prompt.getByRole('button', { name: 'Apply CSS' }).click()
  await expect.poll(ink).toBe('rgb(200, 83, 122)')
  expect(await model()).toMatchObject({
    css: style,
    cssOrigin: new URL(d.url).origin,
    enabled: false,
    scriptDraft,
    js: '',
  })
  expect((await model()).styleDraft).toBeUndefined()
  await expect(editor.locator('.boost-draft')).toContainText(
    'CSS applies only on ' + new URL(d.url).origin,
  )
  await editor.getByRole('tab', { name: 'JS', exact: true }).click()
  await expect(editor.locator('.view-lines')).toContainText('unapproved')
  await expect(editor.getByRole('switch', { name: 'Run on this site' })).toHaveCount(0)
  await editor.getByRole('button', { name: 'Review Script…' }).click()
  await expect(prompt).toContainText('imported from Arc')
  await expect(prompt).toContainText(new URL(d.url).origin)
  await expect(prompt.getByRole('button', { name: 'Save for Later' })).toBeVisible()
  await panel.screenshot({ path: info.outputPath('boost-draft-panel.png') })
  await panel.keyboard.press('Escape')
  await expect(prompt).toHaveCount(0)
  expect(await model()).toMatchObject({ jsEnabled: false, js: '', scriptDraft })
  await editor.getByRole('button', { name: 'Discard Draft' }).click()
  await expect(editor.locator('.view-lines')).not.toContainText('unapproved')
  await expect(editor.getByRole('switch', { name: 'Run on this site' })).toBeDisabled()
  await expect.poll(async () => (await model()).scriptDraft).toBeUndefined()
  expect(await model()).toMatchObject({ css: style, js: '', jsEnabled: false })
  expect(await d.guest('document.body.dataset.unapproved')).toBeUndefined()
})
