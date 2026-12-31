import { test, expect, mod, primary, type Desktop } from './browser'
import { applicationAction, focusNativeWindow } from './nativeMenu'
import { sampleCommandLabels } from './commandLabels'
import { activePage, tabById } from '../../src/shared/workspace'

test('Delete Suggestion uses the hovered visit, keeps keyboard focus and forgets only that address', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const visited = 'https://history.com/this-day-in-history/1906/san-francisco-earthquake'
  const other = 'https://travel.example/rome'
  await p.evaluate(
    async ({ profileId, visited, other }) => {
      for (const [url, title] of [
        [other, 'The history of Rome'],
        [visited, 'The Great San Francisco Earthquake'],
      ]) {
        await window.arc.request('visit', { profileId, page: { url, title }, count: true })
      }
      await window.arc.request('recordPick', { profileId, query: 'quake', choice: visited })
    },
    { profileId, visited, other },
  )
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('history')
  const selected = p.locator('.result.selected')
  const visit = p.getByRole('option').filter({ hasText: 'Francisco' })
  await expect(visit).toBeVisible()
  await expect(selected).toContainText('View History')
  await expect(selected.locator('kbd')).toHaveText(process.platform === 'darwin' ? '⌘Y' : 'Ctrl+Y')
  await expect(selected.locator('kbd')).toHaveCSS('height', '23px')
  const keyBox = (await selected.locator('kbd').boundingBox())!
  const rowBox = (await selected.boundingBox())!
  expect(keyBox.y - rowBox.y).toBe(11)
  expect(rowBox.x + rowBox.width - keyBox.x - keyBox.width).toBeCloseTo(10, 1)
  if (process.platform === 'darwin') expect(Math.abs(keyBox.width - 34)).toBeLessThan(2)
  await expect(selected.locator('.result-arrow')).toHaveCount(0)
  const remove = visit.getByRole('button', { name: 'Delete Suggestion' })
  await expect(remove).toBeHidden()
  await visit.hover()
  await expect(remove).toBeVisible()
  await remove.hover()
  await expect(selected).toContainText('View History')
  const tip = p.getByRole('tooltip').filter({ hasText: 'Delete Suggestion' })
  await expect(tip).toBeVisible()
  await expect(tip.locator('kbd')).toHaveCount(3)
  const button = (await remove.boundingBox())!
  const bubble = (await tip.boundingBox())!
  const width = await p.evaluate(() => innerWidth)
  expect(bubble.height).toBe(28)
  expect(bubble.y).toBeCloseTo(button.y + button.height / 2 + 6, 0)
  expect(bubble.x).toBeCloseTo(Math.min(button.x + button.width / 2 + 6, width - bubble.width - 3), 0)
  await expect(tip).toHaveCSS('border-top-left-radius', '4px')
  if (process.platform === 'darwin')
    await expect(p.locator('.command-leading [data-system-symbol="commandFieldBook"]')).toBeVisible()
  const dial = visit.locator('.history-clock')
  await expect(dial).toBeVisible()
  expect(await dial.boundingBox()).toMatchObject({ width: 14, height: 14 })
  const hand = await dial.locator('path').evaluate((el: SVGPathElement) => {
    const tip = el.getPointAtLength(el.getTotalLength())
    return (Math.atan2(tip.x - 7, 7.09 - tip.y) * 6) / Math.PI
  })
  expect(hand).toBeCloseTo(4, 0)
  await d.snap(info.outputPath('command-history-hover.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    await sampleCommandLabels(d, info)
    await visit.hover()
    await remove.hover()
  }
  await remove.click()
  await expect(visit).toHaveCount(0)
  await expect(field).toBeFocused()
  await expect(selected).toContainText('View History')
  await expect
    .poll(() =>
      p.evaluate(
        async (profileId) =>
          (await window.arc.request('commandMemory', { profileId, query: 'quake' })).choice,
        profileId,
      ),
    )
    .toBeUndefined()
  const keystroke = mod + '+Alt+Backspace'
  await field.press(keystroke)
  await expect(field).toHaveValue('history')
  const rome = p.getByRole('option').filter({ hasText: 'history of Rome' })
  await expect(rome).toBeVisible()
  const index = await rome.evaluate((el) => Array.from(el.parentElement!.children).indexOf(el))
  for (let i = 0; i < index; i++) await field.press('ArrowDown')
  await expect(rome).toHaveAttribute('aria-selected', 'true')
  await field.press(keystroke)
  await expect(rome).toHaveCount(0)
  await expect(field).toHaveValue('history')
  await field.press('Escape')
  await d.restart()
  const found = await d.page.evaluate(
    (profileId) => window.arc.request('history', { profileId, query: 'history' }),
    profileId,
  )
  expect(found.filter((row) => row.url === visited || row.url === other)).toEqual([])
})

test('Replace Pin with Current Page keeps the live document and goes away at home', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestKey('D', [primary])
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  const id = (await d.snapshot()).spaces[0].activeId!
  const page = async () => activePage(tabById(await d.snapshot(), id)!)
  expect((await page()).home?.url).toBe(d.url)
  await d.guest("document.querySelector('input').value='Keep this draft'")
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.fill('repla')
  const selected = p.locator('.result.selected')
  await expect(selected).toHaveText('Replace Pin with Current Page')
  await expect(selected.locator('.result-arrow')).toHaveCount(0)
  await d.snap(info.outputPath('command-replace.png'))
  await field.press('Enter')
  await expect(field).toHaveCount(0)
  await expect.poll(page).toMatchObject({ home: { url: d.url + 'next', title: 'Italian Gardens' } })
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep this draft')
  await d.guestKey('T', [primary])
  await field.fill('replace')
  await expect(p.getByText('Replace Pin with Current Page')).toHaveCount(0)
  await field.press('Escape')
  await d.restart()
  expect((await page()).home?.url).toBe(d.url + 'next')
})

test('IME marked text updates the preview without committing, completing or moving its composing range', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const p = d.page
  await d.app.evaluate(({ nativeTheme }) => {
    nativeTheme.themeSource = 'dark'
  })
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const selected = p.locator('.result.selected')
  const cdp = await p.context().newCDPSession(p)
  try {
    await cdp.send('Input.insertText', { text: '花束' })
    await cdp.send('Input.imeSetComposition', { text: 'さわ', selectionStart: 2, selectionEnd: 2 })
    await expect(field).toHaveValue('花束さわ')
    await expect(p.locator('.command-caret')).toBeHidden()
    await expect(field).not.toHaveCSS('caret-color', 'rgba(0, 0, 0, 0)')
    await expect(selected).toHaveText('花束さわ')
    await expect(selected.locator('.result-arrow')).toHaveCount(0)
    await expect(selected.locator('.result-search')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await d.snap(info.outputPath('command-composition.png'))
    await cdp.send('Input.imeSetComposition', { text: '渡され', selectionStart: 3, selectionEnd: 3 })
    await expect(selected).toHaveText('花束渡され')
    await cdp.send('Input.insertText', { text: '渡された' })
    await expect(field).toHaveValue('花束渡された')
    await expect(p.locator('.command-caret')).toBeVisible()
    await expect(selected).toHaveText('花束渡された')
    await field.press('Escape')
    await expect(field).toHaveCount(0)
  } finally {
    await cdp.detach()
  }
})

test('double-click edits one host label in the Command Bar and triple-click selects the address', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const address = 'https://beta.example.test:8443/path?q=7'
  await field.fill(address)
  await expect(field).toHaveValue(address)
  const position = await field.evaluate((input: HTMLInputElement) => {
    const canvas = document.createElement('canvas').getContext('2d')!
    const style = getComputedStyle(input)
    canvas.font = style.font
    canvas.letterSpacing = style.letterSpacing
    return { x: canvas.measureText('https://be').width, y: input.clientHeight / 2 }
  })
  const selection = () =>
    field.evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart!, input.selectionEnd!),
    )
  await field.dblclick({ position })
  await expect.poll(selection).toBe('beta')
  await field.pressSequentially('developer')
  const next = address.replace('beta', 'developer')
  await expect(field).toHaveValue(next)
  await field.click({ position, clickCount: 3 })
  await expect.poll(selection).toBe(next)
})

test('editing a long address offers matching visits and bookmarks with or without the scheme', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  const start = d.url + 'search?q=' + 'a%20walk%20through%20Rome%20'.repeat(12) + 'on%20'
  await p.evaluate(
    async ({ profileId, start }) => {
      await window.arc.request('visit', {
        profileId,
        page: { url: start + 'Tuesday', title: 'Previous walk' },
        count: true,
      })
      const { snapshot } = await window.arc.request('bookmarks', { profileId, op: { kind: 'read' } })
      await window.arc.request('bookmarks', {
        profileId,
        op: {
          kind: 'edit',
          revision: snapshot!.revision,
          edits: [
            {
              kind: 'create',
              entry: { parentId: '1', url: start + 'Friday', title: 'Friday itinerary' },
            },
          ],
        },
      })
    },
    { profileId, start },
  )
  await d.open(start + 'M')
  await d.ready('A postcard from Rome')
  await p.keyboard.press(mod + '+l')
  const field = p.locator('.command input')
  await expect(field).toHaveValue(start + 'M')
  await field.press('ArrowRight')
  await field.press('Backspace')
  const bookmark = p.locator('.result').filter({ hasText: 'Friday itinerary' })
  const previous = p.locator('.result').filter({ hasText: 'Previous walk' })
  await expect(field).toHaveValue(start)
  await expect(previous).toBeVisible()
  await expect(bookmark).toBeVisible()
  await field.fill(start.slice('http://'.length) + 'F')
  await expect(previous).toHaveCount(0)
  await expect(bookmark).toBeVisible()
  await bookmark.click()
  await expect(field).toHaveCount(0)
  await expect.poll(() => d.guest('location.href')).toBe(start + 'Friday')
})

test('address completion preserves native editor undo and redo', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.pressSequentially('twit')
  await expect(field).toHaveValue('twitch.tv')
  await field.press(mod + '+z')
  await expect(field).toHaveValue('')
  await field.press(mod + '+Shift+z')
  await expect(field).toHaveValue('twitch.tv')
  await field.press('Backspace')
  await expect(field).toHaveValue('twit')
})

test('selecting the whole completion clears the Command Bar in one Delete', async ({ desktop: d }) => {
  await d.skip()
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const selection = () => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])
  const toStart = process.platform === 'darwin' ? 'Meta+Shift+ArrowLeft' : 'Shift+Home'
  for (const shortcut of [mod + '+a', toStart]) {
    await field.pressSequentially('twitch')
    await expect(field).toHaveValue('twitch.tv')
    expect(await selection()).toEqual([6, 9])
    if (shortcut === toStart) {
      await field.press(mod + '+z')
      await expect(field).toHaveValue('')
      await field.press(mod + '+Shift+z')
      await expect(field).toHaveValue('twitch.tv')
    }
    await field.press(shortcut)
    expect(await selection(), shortcut).toEqual([0, 9])
    await field.press('Backspace')
    await expect(field).toHaveValue('')
    await field.press(mod + '+z')
    await expect(field).toHaveValue('twitch.tv')
    expect(await selection()).toEqual([0, 9])
    await field.press('Backspace')
    await expect(field).toHaveValue('')
  }
})

async function cycleResults(d: Desktop) {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  await p.evaluate(async (profileId) => {
    for (let i = 1; i <= 20; i++)
      await window.arc.request('visit', {
        profileId,
        page: { title: 'Joo Gallery ' + i, url: 'https://joodaloop.example/art/' + i },
        count: true,
      })
  }, profileId)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  const list = p.getByRole('listbox')
  const items = list.getByRole('option')
  const selected = list.locator('.result.selected')
  await field.pressSequentially('joo')
  await expect(items).toHaveCount(15)
  await expect(field).toHaveValue(/^joodaloop\.example\/art\/\d+$/)
  return { p, field, list, items, selected }
}

test('holding Down keeps the Command Bar wrap on its original path and the wheel takes over', async ({
  desktop: d,
}) => {
  const { p, field, list, selected } = await cycleResults(d)
  const start = Date.now()
  await p.clock.install({ time: start })
  await p.clock.pauseAt(start + 4096)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  // Sample the renderer clock on its frame boundaries. The video frames
  // are not uniformly spaced, so the recorded positions are tested in the unit suite.
  const tick = async (ms: number) => {
    await p.clock.runFor(ms)
    return list.evaluate((el) => el.scrollTop)
  }
  await field.press('ArrowUp')
  await expect(selected).toHaveAttribute('id', 'result-14')
  await tick(192)
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(500)
  const path = async (held: boolean) => {
    await field.press('ArrowDown')
    const y: number[] = []
    for (let i = 0; i < 5; i++) {
      y.push(await tick(32))
      if (held && i < 4) await field.press('ArrowDown')
    }
    y.push(await tick(32))
    await expect(selected).toHaveAttribute('id', held ? 'result-4' : 'result-0')
    return y
  }
  const ordinary = await path(false)
  await field.press('ArrowUp')
  await tick(192)
  const held = await path(true)
  expect(held).toEqual(ordinary)
  expect(held.at(-1)).toBe(0)
  expect(held[1] - held[3]).toBeGreaterThan(205)
  await field.press('ArrowDown')
  expect(await tick(32)).toBe(50)
  await field.press('ArrowUp')
  for (let i = 0; i < 5; i++) await field.press('ArrowUp')
  const middle = await tick(64)
  expect(middle).toBeGreaterThan(100)
  expect(middle).toBeLessThan(400)
  await list.evaluate((el) => {
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }))
    el.scrollTop = 117
  })
  expect(await tick(224)).toBe(117)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await field.press('ArrowDown')
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0)
  await p.clock.resume()
})

test('fifteen matches cycle behind a five-row window and preview URLs without searching for the preview', async ({
  desktop: d,
}, info) => {
  const { p, field, list, items, selected } = await cycleResults(d)
  const texts = await items.allTextContents()
  const selection = () => field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])
  expect(await selection()).toEqual([3, (await field.inputValue()).length])
  await expect(list).toHaveCSS('height', '264px')
  await expect(list).toHaveCSS('padding-top', '6px')
  await expect(list).toHaveCSS('padding-bottom', '12px')
  await expect(p.locator('.command')).toHaveCSS('height', '328px')
  const scroll = () => list.evaluate((el) => el.scrollTop)
  await d.snap(info.outputPath('command-prefix.png'))
  // Scrolling can leave the keyboard selection at zero. A refinement
  // with just as many results must reveal the first suggestion again.
  await list.evaluate((el) => {
    el.scrollTop = 218
  })
  await expect.poll(scroll).toBe(218)
  await expect(selected).toHaveAttribute('id', 'result-0')
  await field.fill('jood')
  await expect(items).toHaveCount(15)
  await expect.poll(scroll).toBe(0)
  await field.fill('joo')
  await expect(field).toHaveValue(/^joodaloop\.example\/art\/\d+$/)
  await expect.poll(selection).toEqual([3, (await field.inputValue()).length])
  await field.press('ArrowUp')
  await expect(selected).toHaveAttribute('id', 'result-14')
  await expect(field).toHaveValue(/^joodaloop\.example\/art\/\d+$/)
  expect(await selection()).toEqual([3, (await field.inputValue()).length])
  await expect.poll(scroll).toBe(500)
  await expect(selected).toBeInViewport({ ratio: 1 })
  await d.snap(info.outputPath('command-last.png'))
  const short = await field.inputValue()
  const clipboard = () => p.evaluate(() => window.arc.request('clipboard', {}))
  await field.press(mod + '+c')
  await expect.poll(clipboard).toBe(short.slice(3))
  await field.press(mod + '+a')
  await field.press(mod + '+c')
  await expect.poll(clipboard).toBe('https://' + short)
  await expect(field).toHaveValue(short)
  await field.press('ArrowDown')
  await expect(selected).toHaveAttribute('id', 'result-0')
  await expect.poll(scroll).toBe(0)
  await field.press('ArrowDown')
  await expect(selected).toHaveAttribute('id', 'result-1')
  await expect(field).toHaveValue('joo')
  for (let i = 0; i < 4; i++) await field.press('ArrowDown')
  await expect.poll(scroll).toBe(50)
  await expect(selected).toHaveAttribute('id', 'result-5')
  await expect(items).toHaveText(texts)
  await field.press('u')
  await expect(field).toHaveValue('joou')
  await expect.poll(scroll).toBe(0)
  await expect(selected).toHaveText('joou')
})

test('a visited root completes from one letter, and an unrelated letter falls back to Search', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const profileId = (await d.snapshot()).profiles[0].id
  await p.evaluate(
    (profileId) =>
      window.arc.request('visit', {
        profileId,
        page: { title: 'YouTube', url: 'https://www.youtube.com/' },
        count: true,
      }),
    profileId,
  )
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.press('y')
  await expect(field).toHaveValue('youtube.com')
  await expect(p.locator('.result.selected')).toHaveText('YouTube — youtube.com')
  await expect(p.locator('.result').nth(1)).toHaveText('y')
  await field.pressSequentially('ou')
  await expect(field).toHaveValue('youtube.com')
  await expect(p.locator('.result.selected')).toHaveText('YouTube — youtube.com')
  await expect(p.locator('.result').filter({ hasText: /youtube\.com/i })).toHaveCount(1)
  await expect(p.locator('.result').nth(1)).toHaveText('you')
  await field.pressSequentially('zzq')
  await expect(field).toHaveValue('youzzq')
  await expect(p.locator('.result.selected')).toHaveText('youzzq')
})

test('offline host suggestions send no requests before Return and leave the typed text available', async ({
  desktop: d,
}, info) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, profile) => {
    const ses = session.fromPartition('persist:arc-' + profile)
    const hits: string[] = []
    Object.assign(ses, { completionRequests: hits })
    ses.protocol.handle('https', (req) => {
      hits.push(req.url)
      return new Response('<!doctype html><title>Music fixture</title><h1>Listen</h1>', {
        headers: { 'Content-Type': 'text/html' },
      })
    })
  }, profile)
  const requests = () =>
    d.app.evaluate(
      ({ session }, profile) =>
        Reflect.get(session.fromPartition('persist:arc-' + profile), 'completionRequests') as string[],
      profile,
    )
  const p = d.page
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.pressSequentially('medi')
  await expect(field).toHaveValue('medium.com')
  await expect(p.locator('.result').nth(2)).toContainText('MediaFire')
  await field.pressSequentially('af')
  await expect(field).toHaveValue('mediafire.com')
  expect(await field.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual([
    6, 13,
  ])
  await field.press(mod + '+a')
  await field.pressSequentially('xk')
  await expect(field).toHaveValue('xk')
  await field.press('c')
  await expect(field).toHaveValue('xkcd.com')
  expect(await requests()).toEqual([])
  await field.press(mod + '+a')
  await field.pressSequentially('ga')
  await expect(field).toHaveValue('ga')
  await field.pressSequentially('llica')
  await expect(field).toHaveValue('gallica.bnf.fr')
  await expect(p.locator('.result').nth(1)).toHaveText('gallica')
  await field.press('Backspace')
  await expect(field).toHaveValue('gallica')
  await field.press(mod + '+a')
  await field.pressSequentially('bandca')
  await expect(field).toHaveValue('bandcamp.com')
  await expect(p.locator('.result').nth(1)).toHaveText('bandca')
  expect(await field.evaluate((e: HTMLInputElement) => [e.selectionStart, e.selectionEnd])).toEqual([
    6, 12,
  ])
  await field.press('Backspace')
  await expect(field).toHaveValue('bandca')
  await expect(p.locator('.result.selected')).toHaveText('bandca')
  await field.press('m')
  await expect(field).toHaveValue('bandcamp.com')
  await d.snap(info.outputPath('local-completion.png'))
  expect(await requests()).toEqual([])
  await field.press('Enter')
  await d.ready('Music fixture')
  expect((await requests())[0]).toBe('https://bandcamp.com/')
  await p.keyboard.press(mod + '+t')
  await field.pressSequentially('wiki')
  await expect(field).toHaveValue('wikipedia.org')
  const rows = p.locator('.command .result')
  await expect(rows.nth(1)).toHaveText('wiki')
  await expect(rows.nth(2)).toContainText('Wikimedia')
  await expect(rows.nth(3)).toContainText('Fandom')
  await expect(rows.nth(4)).toContainText('wikiHow')
  await field.press('ArrowDown')
  await field.press('ArrowDown')
  await expect(rows.nth(2)).toHaveClass(/selected/)
  await expect(field).toHaveValue('wikimedia.org')
  await d.snap(info.outputPath('local-completion-choices.png'))
  expect((await requests()).filter((url) => url.includes('wiki'))).toEqual([])
  await field.press('Enter')
  await expect.poll(requests).toContain('https://wikimedia.org/')
  expect((await requests()).some((url) => url.includes('wikipedia.org'))).toBe(false)
  await p.keyboard.press(mod + '+t')
  await field.pressSequentially('lin')
  await expect(field).toHaveValue('linkedin.com')
  await expect(rows.nth(1)).toHaveText('lin')
  await expect(rows.nth(2)).toContainText('Linear — linear.app')
  await field.press('ArrowDown')
  await field.press('ArrowDown')
  await expect(field).toHaveValue('linear.app')
  await expect(rows.nth(2)).toHaveClass(/selected/)
  await d.snap(info.outputPath('local-completion-linear.png'))
  await expect(field).toHaveValue('linear.app')
  const visited = async () =>
    (await requests()).filter((url) =>
      /^https:\/\/(linkedin\.com|linear\.app|line\.me|linktr\.ee)\//.test(url),
    )
  expect(await visited()).toEqual([])
  await field.press('Enter')
  await expect
    .poll(async () => (await visited()).filter((url) => !url.endsWith('/favicon.ico')))
    .toEqual(['https://linear.app/'])
  await p.keyboard.press(mod + '+t')
  await field.fill('例え。テスト')
  await expect(field).toHaveValue('例え。テスト')
  await expect(rows.first()).toContainText('例え。テスト')
  const intended = 'https://xn--r8jz45g.xn--zckzah/'
  expect(await requests()).not.toContain(intended)
  await field.press('Enter')
  await expect.poll(requests).toContain(intended)
})

test('Copy URL follows the chosen address and leaves the completion and undo history intact', async ({
  desktop: d,
}, info) => {
  const p = d.page
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  const clipboard = () => p.evaluate(() => window.arc.request('clipboard', {}))
  const copy = () => field.press(mod + '+Shift+c')
  await field.pressSequentially('you')
  await expect(field).toHaveValue('youtube.com')
  await copy()
  await expect.poll(clipboard).toBe('https://youtube.com/')
  await expect(p.locator('.toast.copied')).toHaveText('Copied Current URL')
  await expect(field).toBeFocused()
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    3, 11,
  ])
  await d.snap(info.outputPath('command-copy-url.png'))
  await field.press(mod + '+z')
  await expect(field).toHaveValue('')
  await field.fill('https://example.com/rome?utm_source=abc&q=trip#hotel')
  await copy()
  await expect.poll(clipboard).toBe('https://example.com/rome?q=trip#hotel')
  await field.fill('you')
  await expect(field).toHaveValue('youtube.com')
  await field.press('ArrowDown')
  await expect(p.locator('.result.selected .result-search')).toHaveCount(1)
  await copy()
  await expect.poll(clipboard).toBe(d.url + 'next')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  await d.ready('Italian Gardens')
})

test('Copy URL in an empty Space is available only for a web result in the current editor', async ({
  desktop: d,
}) => {
  await d.skip()
  const p = d.page
  const canCopy = () =>
    d.app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById('copy')!.enabled)
  const field = p.locator('.command input')
  await p.keyboard.press(mod + '+Alt+ArrowRight')
  await expect(p.locator('.space-name').first()).toHaveText('Work')
  await expect.poll(canCopy).toBe(false)
  const profileId = (await d.snapshot()).profiles[0].id
  const url = 'https://garden.example/plants?view=grid&ref_src=app'
  await p.evaluate(
    ({ profileId, url }) =>
      window.arc.request('visit', {
        profileId,
        page: { url, title: 'Botanical records' },
        count: true,
      }),
    { profileId, url },
  )
  await p.keyboard.press(mod + '+t')
  await field.pressSequentially('botanical')
  await expect(p.locator('.result.selected')).toContainText('Botanical records')
  await expect.poll(canCopy).toBe(true)
  await field.press(mod + '+Shift+c')
  await expect
    .poll(() => p.evaluate(() => window.arc.request('clipboard', {})))
    .toBe('https://garden.example/plants?view=grid')
  await field.press('Escape')
  await expect(field).toHaveCount(0)
  await expect.poll(canCopy).toBe(false)
  expect((await d.snapshot()).spaces[1].today).toEqual([])
})

test('Copy URL as Markdown agrees with Copy URL after a literal closing parenthesis', async ({
  desktop: d,
}) => {
  await d.skip()
  const url = d.url + 'map?n=item)&id=7'
  await d.open(url + '&utm_source=mail')
  await d.ready('A postcard from Rome')
  const clipboard = () => d.app.evaluate(({ clipboard }) => clipboard.readText())
  await applicationAction(d, 'copy')
  await expect.poll(clipboard).toBe(url)
  await applicationAction(d, 'markdown')
  await expect.poll(clipboard).toBe('[A postcard from Rome](<' + url + '>)')
})

test('Copy URL keeps the Command Bar draft selected and History gives the keys to the new tab', async ({
  desktop: d,
}) => {
  const p = d.page
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  await d.guestKey('T', [primary])
  const field = p.locator('.command input')
  await field.fill('where in rome')
  await field.evaluate((input: HTMLInputElement) => input.setSelectionRange(9, 13))
  await field.press(mod + '+Shift+c')
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toBe(d.url + 'next')
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('where in rome')
  expect(
    await field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
  ).toEqual([9, 13])
  await field.press(mod + '+c')
  await expect.poll(() => p.evaluate(() => window.arc.request('clipboard', {}))).toBe('rome')
  await field.press(mod + '+y')
  await expect(p.locator('.web-history')).toBeVisible()
  await expect(field).toHaveCount(0)
})

test('Copy URL removes escaped trackers from text and Mac links and leaves the live address unchanged', async ({
  desktop: d,
}) => {
  await d.skip()
  const url = d.url + 'map?n=share&id=a%2Fb&id=a%2fb#top'
  const original =
    d.url +
    'map?n=share&%75tm_source=mail&%66bclid=123&id=a%2Fb&utM%5Fcampaign=ad&id=a%2fb&m%73clkid=x#top'
  await d.open(original)
  await d.ready('A postcard from Rome')
  const id = (await d.snapshot()).spaces[0].activeId!
  const current = async () => activePage(tabById(await d.snapshot(), id)!)
  const title = 'Budget [draft] To do] \\'
  await d.guest('document.title=' + JSON.stringify(title))
  await expect.poll(async () => (await current()).title).toBe(title)
  const clipboard = () => d.app.evaluate(({ clipboard }) => clipboard.readText())
  await applicationAction(d, 'copy')
  await expect.poll(clipboard).toBe(url)
  if (process.platform === 'darwin') {
    const contents = await d.app.evaluate(async ({ clipboard }) => {
      const item = (await clipboard.read())[0]
      return {
        declared: await clipboard.has('electron application/osclipboard;format="public.url"'),
        link: await item.getType('electron application/bookmark'),
      }
    })
    expect(contents).toMatchObject({ declared: true, link: { url } })
    expect(JSON.stringify(contents)).not.toContain('Budget')
    // A native link on the pasteboard does not turn on the optional hint.
    const hint = () => d.page.evaluate(() => window.arc.request('pasteURLHint', undefined))
    expect(await hint()).toBeNull()
    await d.open('arc://settings/system')
    const offer = d.page.getByRole('switch', { name: 'Offer Paste and Go', exact: true })
    await expect(offer).toHaveAttribute('aria-checked', 'false')
    await offer.click()
    await expect(offer).toHaveAttribute('aria-checked', 'true')
    await d.page.evaluate(() => window.arc.request('command', { id: 'close' }))
    await expect(offer).toHaveCount(0)
    await focusNativeWindow(d, d.page)
    await d.ready(title)
    const change = await hint()
    expect(typeof change).toBe('number')
    expect(await d.page.evaluate((change) => window.arc.request('pasteURL', { change }), change!)).toBe(
      url,
    )
  }
  await applicationAction(d, 'markdown')
  await expect.poll(clipboard).toBe('[Budget \\[draft\\] To do\\] \\\\](' + url + ')')
  if (process.platform === 'darwin')
    expect(
      await d.app.evaluate(({ clipboard }) =>
        clipboard.has('electron application/osclipboard;format="public.url"'),
      ),
    ).toBe(false)
  expect((await current()).url).toBe(original)
  expect(await d.guest('location.href')).toBe(original)
})
