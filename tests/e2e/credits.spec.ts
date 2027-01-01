import { test, expect, mod } from './browser'
import { applicationAction as menu } from './nativeMenu'

test('Chromium credits open locally with keyboard disclosures, printing and app acknowledgements', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open('chrome://credits/')
  const frame = p.frameLocator('iframe[title="Credits"]')
  const rows = frame.locator('.product')
  const first = rows.first()
  await expect(first).toContainText('Fourier')
  expect(await rows.count()).toBeGreaterThan(300)
  await expect(p.locator('.side-row.current')).toContainText('Credits')
  await expect(frame.locator('script, [src]')).toHaveCount(0)
  const disclosure = first.getByRole('button')
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await expect(first.locator('pre')).not.toBeVisible()
  await disclosure.press('Enter')
  await expect(first.locator('pre')).toBeVisible()
  await expect(first.locator('pre')).toContainText('Copyright')
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
  await d.snap(info.outputPath('chromium-credits.png'))
  await p.keyboard.press(mod + '+f')
  const search = p.getByRole('search', { name: 'Find in page' })
  await search.locator('input').fill('ooura')
  await expect(search.getByRole('status')).toHaveText('1/2')
  await search.locator('input').press('Enter')
  await expect(search.getByRole('status')).toHaveText('2/2')
  await search.locator('input').press('Escape')
  await expect(search).toHaveCount(0)
  await disclosure.press('Space')
  await expect(first.locator('pre')).not.toBeVisible()
  await frame.getByRole('button', { name: 'Show all licenses' }).click()
  await expect(first.locator('pre')).toBeVisible()
  await expect(rows.last().locator('pre')).toBeVisible()
  await frame.getByRole('button', { name: 'Hide all licenses' }).click()
  await expect(first.locator('pre')).not.toBeVisible()
  await p.locator('iframe[title="Credits"]').evaluate((frame: HTMLIFrameElement) => {
    frame.contentWindow!.print = () => (frame.dataset.printed = 'true')
  })
  // Scope the lookup to the header. Walking every license for a text
  // match can stall a Mac runner just after expanding the entire list.
  const print = frame.locator('#print-link')
  await expect(print).toHaveText('Print')
  await print.click()
  await expect(p.locator('iframe[title="Credits"]')).toHaveAttribute('data-printed', 'true')
  await p.keyboard.press(mod + '+r')
  await expect(p.locator('iframe[title="Credits"]')).not.toHaveAttribute('data-printed', 'true')
  await expect(first).toContainText('Fourier')
  await d.open('arc://acknowledgements')
  const thanks = p.frameLocator('iframe[title="Acknowledgements"]')
  await expect(thanks.getByRole('heading', { name: 'Acknowledgements', exact: true })).toBeVisible()
  await expect(thanks.locator('h2').filter({ hasText: /^electron \d/ })).toHaveCount(1)
  await expect(thanks.locator('h2').filter({ hasText: /^react \d/ })).toHaveCount(1)
  await expect(thanks.locator('pre').first()).toContainText('Chromium Authors')
  await expect(thanks.locator('script, [src]')).toHaveCount(0)
  await d.snap(info.outputPath('acknowledgements.png'))
})

test('Credits expansion can jump to a match at the far end of all licenses', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await d.open('arc://credits')
  const frame = p.frameLocator('iframe[title="Credits"]')
  const all = frame.locator('.show-all')
  await expect(all).toHaveAccessibleName('Show all licenses')
  await all.click()
  await expect(all).toHaveAccessibleName('Hide all licenses')
  const last = frame.locator('.license pre').last()
  await expect(last).toHaveCSS('content-visibility', 'auto')
  await p.keyboard.press(mod + '+f')
  const search = p.getByRole('search', { name: 'Find in page' })
  await search.locator('input').fill('Copyright')
  const count = await all.evaluate(
    (label) => label.ownerDocument.body.textContent?.match(/copyright/gi)?.length ?? 0,
  )
  expect(count).toBeGreaterThan(1200)
  await expect(search.getByRole('status')).toHaveText('1/' + count)
  await search.locator('input').press('Shift+Enter')
  await expect(search.getByRole('status')).toHaveText(count + '/' + count)
  const focus = () =>
    all.evaluate((label) => {
      const view = label.ownerDocument.defaultView!
      const match = [...(view.CSS.highlights.get('current') ?? [])][0] as Range | undefined
      const rect = match?.getBoundingClientRect()
      return !!rect && rect.width > 0 && rect.top >= 0 && rect.bottom <= view.innerHeight
    })
  await expect.poll(focus).toBe(true)
  await search.locator('input').press('Enter')
  await expect(search.getByRole('status')).toHaveText('1/' + count)
  await expect.poll(focus).toBe(true)
  await search.locator('input').press('Escape')
  await p.emulateMedia({ media: 'print' })
  await expect(last).toHaveCSS('content-visibility', 'visible')
  await expect(last).toBeVisible()
})

test('Find and Print in the application menu belong to the active information document', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const supported = () =>
    d.app.evaluate(({ Menu }) => {
      const menu = Menu.getApplicationMenu()!
      return ['findSelection', 'jumpSelection', 'findNext', 'findPrev', 'print'].map(
        (id) => menu.getMenuItemById(id)?.enabled,
      )
    })
  await d.open('arc://acknowledgements')
  const box = p.locator('iframe[title="Acknowledgements"]')
  const thanks = p.frameLocator('iframe[title="Acknowledgements"]')
  const last = thanks.locator('h2').last()
  await expect(last).toBeAttached()
  await expect.poll(supported).toEqual([true, true, true, true, true])
  const label = await last.evaluate((el) => {
    const doc = el.ownerDocument
    doc.getSelection()!.selectAllChildren(el)
    doc.defaultView!.scrollTo(0, 0)
    return el.textContent!
  })
  await expect(last).not.toBeInViewport()
  await menu(d, 'jumpSelection')
  await expect(last).toBeInViewport()
  await menu(d, 'findSelection')
  const search = p.getByRole('search', { name: 'Find in page' })
  await expect(search.locator('input')).toHaveValue(label)
  await expect(search.getByRole('status')).toHaveText('1/1')
  await search.locator('input').fill('Copyright')
  await expect(search.getByRole('status')).toHaveText(/^1\/[1-9]\d+$/)
  const total = (await search.getByRole('status').innerText()).split('/')[1]
  await menu(d, 'findPrev')
  await expect(search.getByRole('status')).toHaveText(total + '/' + total)
  await menu(d, 'findNext')
  await expect(search.getByRole('status')).toHaveText('1/' + total)
  await search.locator('input').press('Escape')
  // Keep the system print panel closed and check its actual target.
  await box.evaluate((frame: HTMLIFrameElement) => {
    frame.contentWindow!.print = () => {
      frame.dataset.printed = 'true'
    }
  })
  await menu(d, 'print')
  await expect(box).toHaveAttribute('data-printed', 'true')
  await d.open('arc://settings')
  await expect.poll(supported).toEqual([false, false, false, false, false])
})

test('keyboard focus in a split targets Find and Print to that document', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await d.open('arc://acknowledgements')
  const thanks = p.frameLocator('iframe[title="Acknowledgements"]')
  const left = thanks.locator('h2').first()
  await expect(left).toBeVisible()
  await p.evaluate(() => window.arc.request('command', { id: 'splitRight' }))
  await d.enter('arc://credits')
  const credits = p.frameLocator('iframe[title="Credits"]')
  const right = credits.locator('.product').first().getByRole('button')
  await expect(right).toBeVisible()
  const active = p.locator('.page-frame.active iframe[data-notices]')
  await expect(p.locator('.page-frame.split.visible iframe[data-notices]')).toHaveCount(2)
  await p.locator('.page-frame.split.visible iframe[data-notices]').evaluateAll((frames) => {
    for (const frame of frames as HTMLIFrameElement[]) {
      frame.contentWindow!.print = () => {
        frame.dataset.printed = 'yes'
      }
    }
  })
  await left.click()
  await expect(active).toHaveAttribute('title', 'Acknowledgements')
  await left.evaluate((el) => el.ownerDocument.getSelection()!.selectAllChildren(el))
  // Keyboard navigation can enter a document without any pointer event.
  await right.focus()
  await expect(right).toBeFocused()
  await expect(active).toHaveAttribute('title', 'Credits')
  await menu(d, 'print')
  await expect(active).toHaveAttribute('data-printed', 'yes')
  await expect(p.locator('iframe[title="Acknowledgements"]')).not.toHaveAttribute('data-printed', 'yes')
  const label = credits.locator('.product .title').first()
  await label.evaluate((el) => el.ownerDocument.getSelection()!.selectAllChildren(el))
  await menu(d, 'findSelection')
  await expect(p.locator('.page-frame.active .find input')).toHaveValue((await label.innerText()).trim())
  await expect(p.locator('.page-frame:not(.active) .find')).toHaveCount(0)
  await left.click()
  await expect(active).toHaveAttribute('title', 'Acknowledgements')
  await expect(p.getByRole('search', { name: 'Find in page' })).toHaveCount(0)
  await p.evaluate(() => window.arc.request('command', { id: 'focusNextPane' }))
  await expect.poll(() => right.evaluate((e) => e.ownerDocument.hasFocus())).toBe(true)
  await expect(active).toHaveAttribute('title', 'Credits')
  await p.evaluate(() => window.arc.request('command', { id: 'focusPreviousPane' }))
  await expect.poll(() => left.evaluate((e) => e.ownerDocument.hasFocus())).toBe(true)
  await expect(active).toHaveAttribute('title', 'Acknowledgements')
})
