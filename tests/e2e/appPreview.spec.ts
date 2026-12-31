import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { test, expect, mod, primary, type Desktop } from './browser'
import { sampleEntrance } from './entrance'
import { applicationAction, pick } from './nativeMenu'

const mailBase = 'https://mail.google.com/mail/u/2/'

async function enable(d: Desktop, label: string, capture?: string) {
  const wait = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Comma')
  const settings = await wait
  await settings.getByRole('tab', { name: 'General' }).click()
  await settings.getByRole('button', { name: 'Previews Settings…' }).click()
  const sheet = settings.getByRole('dialog', { name: 'Show Arc Previews' })
  await expect(sheet.getByRole('checkbox')).toHaveCount(7)
  const option = sheet.getByRole('checkbox', { name: label, exact: true })
  await expect(option).not.toBeChecked()
  await option.click()
  await expect(option).toBeChecked()
  if (capture) await settings.screenshot({ path: capture, animations: 'disabled' })
  await sheet.getByRole('button', { name: 'Done' }).click()
  await settings.close()
  await d.page.bringToFront()
  const win = await d.app.browserWindow(d.page)
  await win.evaluate((w) => w.focus())
  await win.dispose()
}

async function pin(d: Desktop, url: string) {
  await d.open(url)
  await d.ready('Inbox')
  await d.page.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const tile = d.page.locator('.favorite')
  await expect(tile).toHaveClass(/current/)
  await d.page.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  return tile
}

async function fixture(d: Desktop, body = '') {
  await d.skip()
  return interceptPreview(d, body)
}

async function interceptPreview(d: Desktop, body: string) {
  const id = (await d.snapshot()).profiles[0].id
  await d.app.evaluate(
    ({ session }, { id, body }) => {
      const ses = session.fromPartition('persist:arc-' + id)
      const preview = { urls: [] as string[], count: 5 }
      Object.assign(ses, { preview })
      ses.protocol.handle('https', (req) => {
        const url = new URL(req.url)
        if (url.pathname.endsWith('feed/atom')) {
          preview.urls.push(req.url)
          const entries = Array.from(
            { length: preview.count },
            (_, i) =>
              '<entry><author><name>Renée Barbier</name></author><title>Working together in Rome ' +
              i +
              '</title><summary>The details for our meeting on Saturday are now available in the agenda.</summary><modified>' +
              new Date(Date.now() - 60_000 * (1 + i)).toISOString() +
              '</modified><link href="https://mail.google.com/?message_id=f69acb' +
              i +
              '"/></entry>',
          ).join('')
          return new Response(
            '<feed xmlns="http://purl.org/atom/ns#"><fullcount>' +
              preview.count +
              '</fullcount>' +
              entries +
              '</feed>',
            { headers: { 'Content-Type': 'application/atom+xml; charset=utf-8' } },
          )
        }
        return new Response('<!doctype html><meta charset="utf-8"><title>Inbox</title>' + body, {
          headers: { 'Content-Type': 'text/html' },
        })
      })
    },
    { id, body },
  )
  return (count?: number) =>
    d.app.evaluate(
      ({ session }, { id, count }) => {
        const preview = Reflect.get(session.fromPartition('persist:arc-' + id), 'preview')
        if (count !== undefined) preview.count = count
        return preview.urls as string[]
      },
      { id, count },
    )
}

test('mail requires consent and an inactive pin, anchors to the tile and keeps the right Gmail account', async ({
  desktop: d,
}, info) => {
  const feeds = await fixture(d)
  const p = d.page
  const tile = await pin(d, mailBase + '#inbox')
  const card = p.getByRole('dialog', { name: 'Gmail Preview' })
  await tile.hover()
  await p.waitForTimeout(360)
  await expect(card).toHaveCount(0)
  expect(await feeds()).toEqual([])
  await p.mouse.move(40, 550)
  await enable(d, 'Google Mail', info.outputPath('preview-settings.png'))
  await tile.click()
  await d.ready('Inbox')
  await p.mouse.move(45, 530)
  await tile.hover()
  await p.waitForTimeout(360)
  expect(await feeds()).toEqual([])
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  await tile.hover()
  const letters = card.locator('.mail-letter')
  await expect(letters).toHaveCount(5)
  expect(await feeds()).toEqual([mailBase + 'feed/atom'])
  await expect(letters.first()).toContainText('Renée Barbier')
  await expect(letters.first().locator('time')).toHaveText('1m')
  const at = (await tile.boundingBox())!
  const origin = { x: at.x + at.width - 3, y: at.y + at.height - 3 }
  // Move like a person crossing from the Favorite. A locator hover can
  // scroll the second letter to the top while the card scales in.
  await card.evaluate((card) => Promise.allSettled(card.getAnimations().map((a) => a.finished)))
  await p.mouse.move(origin.x + 115, origin.y + 127)
  await d.snap(info.outputPath('mail.png'))
  expect(await letters.nth(1).evaluate((row) => row.matches(':hover'))).toBe(true)
  expect(await card.locator('.mail-rows').evaluate((list) => list.scrollTop)).toBe(0)
  expect(await card.boundingBox()).toMatchObject({ width: 238, height: 270, ...origin })
  expect(await letters.first().boundingBox()).toMatchObject({ height: 84 })
  expect(await letters.first().locator('small').boundingBox()).toMatchObject({ height: 30 })
  expect(await letters.nth(3).boundingBox()).toMatchObject({ y: origin.y + 255 })
  await letters.nth(1).click()
  await d.ready('Inbox')
  await expect.poll(() => d.guest('location.href')).toBe(mailBase + '#inbox/f69acb1')
  await expect(card).toHaveCount(0)
  await feeds(0)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await tile.hover()
  await expect(card).toContainText('No unread emails, you can exhale!')
  const expected = [0, 0.21, 0.47, 0.76, 0.95, 1]
  const reveal = await sampleEntrance(
    card,
    expected.map((_, i) => i / 5),
  )
  expect(reveal.duration).toBeCloseTo((5 * 1000) / 60, 1)
  for (const [i, opacity] of expected.entries()) {
    const frame = reveal.frames[i]
    expect(frame.opacity).toBeCloseTo(opacity, 3)
    expect(frame.left).toBeCloseTo(origin.x, 1)
    expect(frame.top).toBeCloseTo(origin.y, 1)
    expect(frame.width).toBeCloseTo(238 * (0.8 + 0.2 * opacity), 1)
  }
  await d.snap(info.outputPath('mail-empty.png'))
  expect(await card.boundingBox()).toMatchObject({ width: 238, height: 62 })
  const leaf = card.locator('.mail-leaf')
  const retina =
    process.platform === 'darwin' &&
    (await p.evaluate(() => matchMedia('(min-resolution: 1.5dppx)').matches))
  await expect(leaf).toHaveCSS('font-size', retina ? '16.25px' : '16px')
  expect(await leaf.boundingBox()).toMatchObject({ height: 16 })
  if (process.platform === 'darwin') {
    // The ink on the Retina card ends 32 px above the bottom border.
    const mark = (await leaf.boundingBox())!,
      box = (await card.boundingBox())!
    expect(mark.y).toBeCloseTo(box.y + (retina ? 32 : 31), 1)
    expect(mark.x + mark.width / 2).toBeCloseTo(box.x + box.width / 2 - (retina ? 0.5 : 0), 1)
  }
  await p.mouse.move(30, 520)
  await expect(card).toHaveCount(0)
  if (process.env.ARC_DETAIL_SAMPLES) {
    await applicationAction(d, 'dark')
    await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe('dark')
    await tile.hover()
    await expect(card).toContainText('No unread emails, you can exhale!')
    await expect(card).toHaveCSS('color-scheme', 'dark')
    await card.evaluate((card) => Promise.allSettled(card.getAnimations().map((a) => a.finished)))
    await d.snap(info.outputPath('mail-empty-dark.png'))
    // A hosted Mac's window server captures at 1×. Also sample the
    // renderer at its actual device scale, including the outer stroke.
    const box = (await card.boundingBox())!
    await p.screenshot({
      path: info.outputPath('mail-empty-detail.png'),
      clip: { x: Math.floor(box.x) - 13, y: Math.floor(box.y) - 13, width: 260, height: 90 },
    })
    await p.mouse.move(30, 520)
    await expect(card).toHaveCount(0)
  }
  await feeds(1)
  await tile.hover()
  await card.getByRole('button', { name: 'Compose Email' }).click()
  await expect.poll(() => d.guest('location.href')).toBe(mailBase + '?view=cm&fs=1')
  expect(JSON.stringify(await d.snapshot())).not.toContain('Renée Barbier')
})

test('Outlook shows only unread rendered rows and never follows a link outside the account', async ({
  desktop: d,
}) => {
  const feeds = await fixture(
    d,
    `<div role="listbox">
    <div role="option" data-is-unread="true" data-convid="AAMk=/A"><span data-testid="Sender">Nadia</span><span data-testid="Subject">Itinerary</span><a href="https://invalid.test/message">Another link</a></div>
    <div role="option" data-convid="other" data-is-unread="false"><span data-testid="Sender">Not unread</span></div></div>`,
  )
  await enable(d, 'Outlook Mail')
  const tile = await pin(d, 'https://outlook.office.com/mail/1/inbox')
  await tile.hover()
  const card = d.page.getByRole('dialog', { name: 'Outlook Mail Preview' })
  await expect(card.locator('.mail-letter')).toHaveCount(1)
  await expect(card).toContainText('Nadia')
  await card.locator('.mail-letter').click()
  await expect
    .poll(() => d.guest('location.href'))
    .toBe('https://outlook.office.com/mail/1/inbox/id/AAMk%3D%2FA')
  expect(await feeds()).toEqual([])
})
const calendarHome = 'https://calendar.google.com/calendar/u/2/r'
const meetingLink = 'https://meet.google.com/abc-defg-hij'
function calendar() {
  const now = Date.now()
  return (
    '<div role="main"><div data-calendar-view>' +
    '<div data-title="Meet in Rome" data-eventid="example123" data-start="' +
    (now - 60_000) +
    '" data-end="' +
    (now + 30 * 60_000) +
    '" data-color="#528cff"><a href="' +
    meetingLink +
    '">Join</a></div>' +
    '<div data-title="Invitation declined" data-status="declined" data-start="' +
    (now - 60_000) +
    '" data-end="' +
    (now + 15 * 60_000) +
    '"></div>' +
    '<div data-title="Train to Milan" data-eventid="example000" data-start="' +
    (now + 45 * 60_000) +
    '" data-end="' +
    (now + 105 * 60_000) +
    '" data-color="#e03c50"></div>' +
    '<div data-title="Check-in" data-status="tentative" data-start="' +
    (now + 115 * 60_000) +
    '" data-end="' +
    (now + 150 * 60_000) +
    '" data-color="#74b152"></div>' +
    '</div></div>'
  )
}

test('Live Calendar drops stale cards at midnight and follows the clock back to today', async ({
  desktop: d,
}) => {
  await fixture(
    d,
    `<div data-calendar-view data-day="Today">
    <div data-eventid="reminder" data-all-day data-start="00:00" data-end="23:59" data-title="Reminder"><a href="${meetingLink}">Join</a></div>
    <div data-event-id="visit" data-all-day="false" aria-label="11 a.m. to 1, Lunch">Lunch</div>
    <div data-eventid="train"><time datetime="16:00">4</time><time datetime="16:30">4:30</time><span data-event-title>Train</span></div>
  </div>`,
  )
  const p = d.page
  const morning = new Date().setHours(10, 45, 0, 0)
  await p.clock.setFixedTime(morning)
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  const countdown = tile.locator('.calendar-countdown')
  await expect(countdown).toHaveText('15m')
  await tile.hover()
  const card = p.getByRole('dialog', { name: 'Google Calendar Preview' })
  await expect(card).toContainText('Lunch')
  await expect(card).toContainText('Train')
  await expect(card).not.toContainText('Reminder')
  await expect(p.getByRole('button', { name: 'Join Meeting', exact: true })).toHaveCount(0)
  // The service stays on today's date as the local display crosses midnight.
  // Show no events from yesterday, then re-read the changed page on return.
  await p.clock.setFixedTime(new Date(morning).setHours(24, 0))
  await expect(card.locator('.calendar-now')).toHaveAttribute('aria-label', /Now, 12:00\sAM/)
  await expect(card.locator('.calendar-block')).toHaveCount(0)
  await expect(countdown).toHaveCount(0)
  await d.guest(
    "document.querySelector('[data-event-title]').textContent = 'Return'",
    '.page-frame.sleep webview',
  )
  await p.clock.setFixedTime(morning)
  await expect(card).toContainText('Return')
  await expect(countdown).toHaveText('15m')
})

test('Live Calendar anchors to the hour, refreshes on request and respects per-Favorite settings', async ({
  desktop: d,
}, info) => {
  const feeds = await fixture(d, calendar())
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  const p = d.page
  const time = tile.locator('.calendar-countdown')
  await expect(time).toHaveText('Now')
  const tileBox = (await tile.boundingBox())!
  const tray = tile.locator('[data-tray-icon="calendar"]')
  const icon = (await tray.boundingBox())!
  const subtitle = (await time.boundingBox())!
  expect(tileBox.height).toBe(47)
  expect(icon).toMatchObject({ width: 14, height: 14 })
  expect(icon.y + icon.height / 2 - tileBox.y).toBe(
    (await p.evaluate(() => devicePixelRatio)) >= 1.5 ? 16.5 : 16,
  )
  expect(subtitle.y - tileBox.y).toBe(26.5)
  expect(Math.abs(icon.x + icon.width / 2 - subtitle.x - subtitle.width / 2)).toBeLessThanOrEqual(0.5)
  expect(subtitle.y - icon.y - icon.height).toBeGreaterThanOrEqual(3)
  const join = p.getByRole('button', { name: 'Join Meeting', exact: true })
  await expect(join).toBeVisible()
  await tile.hover()
  const card = p.getByRole('dialog', { name: 'Google Calendar Preview' })
  const event = card.getByRole('button', { name: /^Meet in Rome/ })
  await expect(event).toBeVisible()
  await expect(card).not.toContainText('Invitation declined')
  await d.snap(info.outputPath('calendar.png'))
  const bounds = (await card.boundingBox())!
  expect(bounds).toMatchObject({ height: 255, width: 238 })
  const hour = card.locator('.calendar-hour')
  const lines = await hour.evaluateAll((nodes) => nodes.map((e) => e.getBoundingClientRect().top))
  expect(lines).toContain(bounds.y + 12)
  expect(lines[1] - lines[0]).toBe(42)
  expect(await card.locator('.calendar-now').boundingBox()).toMatchObject({
    x: bounds.x + 41,
    width: 192,
    height: 2,
  })
  expect(JSON.stringify(await d.snapshot())).not.toContain('Meet in Rome')
  await d.guest(
    "document.querySelector('[data-eventid]').dataset.title='New meeting title'",
    '.page-frame.sleep webview',
  )
  const gear = card.getByRole('button', { name: 'Calendar Settings' })
  await pick(d, gear, ['Refresh'], false, 'left')
  await expect(card).toContainText('New meeting title')
  await p.mouse.move(30, 555)
  await expect(card).toHaveCount(0)
  await pick(d, tile, ['Live Calendar', 'Show Time to Next Meeting'])
  await expect(time).toHaveCount(0)
  expect((await tray.boundingBox())!.y - icon.y).toBe(7)
  expect(await tile.boundingBox()).toEqual(tileBox)
  await pick(d, tile, ['Live Calendar', 'Show Next Meeting Link', 'Never'])
  await expect(join).toHaveCount(0)
  await pick(d, tile, ['Live Calendar', 'Show Next Meeting Link', 'On Start'])
  await expect(join).toBeVisible()
  await pick(d, tile, ['Live Calendar', 'Show Hover Preview'])
  await p.mouse.move(50, 540)
  await tile.hover()
  await p.waitForTimeout(330)
  await expect(card).toHaveCount(0)
  await pick(d, tile, ['Live Calendar', 'Show Hover Preview'])
  await p.mouse.move(50, 540)
  await tile.hover()
  await pick(d, gear, ['Disable Live Calendar'], false, 'left')
  await expect(join).toHaveCount(0)
  await expect(card).toHaveCount(0)
  await pick(d, tile, ['Enable Live Calendar'])
  await expect(join).toBeVisible()
  await join.click()
  await expect.poll(() => d.guest('location.href')).toBe(meetingLink)
  expect(await feeds()).toEqual([])
})

test('Join Meeting in Actions follows accepted calls even when the automatic link is off', async ({
  desktop: d,
}) => {
  const feeds = await fixture(
    d,
    `<div data-calendar-view data-day="Today">
      <div data-eventid="morning" data-title="Morning conference" data-start="10:30" data-end="11:00"><a href="${meetingLink}">Join</a></div>
      <div data-eventid="no-link" data-title="In person" data-start="11:30" data-end="12:30"></div>
      <div data-eventid="maybe" data-status="tentative" data-title="Maybe" data-start="12:30" data-end="13:00"><a href="${meetingLink}">Join</a></div>
    </div>`,
  )
  const p = d.page
  const morning = new Date().setHours(10, 0, 0, 0)
  await p.clock.setFixedTime(morning)
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  const countdown = tile.locator('.calendar-countdown')
  await expect(countdown).toHaveText('30m')
  await pick(d, tile, ['Live Calendar', 'Show Next Meeting Link', 'Never'])
  await p.mouse.move(30, 555)
  await p.keyboard.press(mod + '+t')
  const field = p.locator('.command input')
  await field.fill('/ Join Meeting')
  const action = p.locator('.command .result strong').filter({ hasText: /^Join Meeting$/ })
  await expect(action).toBeVisible()
  await p.clock.setFixedTime(new Date(morning).setHours(10, 45))
  await expect(countdown).toHaveText('Now')
  await expect(p.getByRole('button', { name: 'Join Meeting', exact: true })).toHaveCount(0)
  await expect(action).toBeVisible()
  await p.clock.setFixedTime(new Date(morning).setHours(11, 0))
  await expect(countdown).toHaveText('30m')
  await expect(action).toHaveCount(0)
  await expect(field).toBeFocused()
  await p.clock.setFixedTime(morning)
  await expect(action).toBeVisible()
  expect(await feeds()).toEqual([])
})

test('Join Meeting opens the active call and clicking New Event uses the account of this pin', async ({
  desktop: d,
}) => {
  await fixture(d, calendar())
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  await expect(tile.locator('.calendar-countdown')).toBeVisible()
  if (process.platform === 'darwin') await d.page.keyboard.press('Control+Meta+j')
  else {
    await d.page.keyboard.press(mod + '+t')
    await d.page.getByRole('combobox', { name: /Search or Enter URL/ }).fill('Join Meeting')
    await d.page
      .getByRole('option', { name: /Join Meeting/ })
      .first()
      .click()
  }
  await expect.poll(() => d.guest('location.href')).toBe(meetingLink)
  await tile.hover()
  const card = d.page.getByRole('dialog', { name: 'Google Calendar Preview' })
  await card.getByRole('button', { name: 'New Event' }).click()
  await expect.poll(() => d.guest('location.href')).toBe(calendarHome + '/eventedit')
})

for (const [name, url] of [
  ['Notion Calendar', 'https://calendar.notion.so/'],
  ['Outlook Calendar', 'https://outlook.office.com/calendar/0/view/day'],
]) {
  test(
    name +
      ' uses an existing calendar document, clears on navigation and never presents an empty login as a new day',
    async ({ desktop: d }) => {
      await fixture(d, calendar())
      await enable(d, name)
      const tile = await pin(d, url)
      await expect(tile.locator('.calendar-countdown')).toBeVisible()
      await tile.click()
      await d.guest('location.href="https://example.org/";true').catch(() => {})
      await expect.poll(() => d.guest('location.href')).toBe('https://example.org/')
      await expect(tile.locator('.calendar-countdown')).toHaveCount(0)
      await d.page.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
      await tile.hover()
      const card = d.page.getByRole('dialog', { name: name + ' Preview' })
      await expect(card).toContainText('Failed to update')
      await expect(card).not.toContainText('Meet in Rome')
    },
  )
}

test('the floating sidebar stays with its mail card through the gap, releases both on exit and reopens', async ({
  desktop: d,
}, info) => {
  const feeds = await fixture(d)
  await enable(d, 'Google Mail')
  const tile = await pin(d, mailBase + '#inbox')
  const p = d.page
  const app = p.locator('.app')
  const card = p.getByRole('dialog', { name: 'Gmail Preview' })
  const letter = card.locator('.mail-letter').first()
  await p.keyboard.press(mod + '+s')
  await expect(app).toHaveClass(/sidebar-hidden/)
  const show = async () => {
    await p.mouse.move(3, 188)
    await expect(app).toHaveClass(/\bedge\b/)
    await tile.hover()
    await expect(letter).toHaveText(/Renée Barbier/)
  }
  await show()
  const anchor = (await tile.boundingBox())!
  await expect.poll(() => card.boundingBox()).toMatchObject({ width: 238, height: 270 })
  const bounds = (await card.boundingBox())!
  expect(bounds.x).toBeCloseTo(anchor.x + anchor.width - 3, 0)
  expect(bounds.y).toBeCloseTo(anchor.y + anchor.height - 3, 0)
  await p.mouse.move(bounds.x - 2, bounds.y + 86)
  await p.mouse.move(bounds.x + 16, bounds.y + 86)
  await letter.hover()
  await p.waitForTimeout(355)
  await expect(app).toHaveClass(/\bedge\b/)
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Compose Email' }).hover()
  await d.snap(info.outputPath('floating-mail.png'))
  await p.mouse.move(bounds.x + bounds.width + 30, bounds.y + 60)
  await expect(card).toHaveCount(0)
  await expect(app).not.toHaveClass(/\bedge\b/)
  await show()
  // Moving back to the original tile and out a second time cannot leave a
  // stale preview over the next page.
  await letter.hover()
  await tile.hover()
  await p.mouse.move(750, 450)
  await expect(card).toHaveCount(0)
  await expect(app).not.toHaveClass(/\bedge\b/)
  expect((await feeds()).every((url) => url === mailBase + 'feed/atom')).toBe(true)
})

test('Site Control Center toggles the matching Preview and the change takes effect on the next hover', async ({
  desktop: d,
}, info) => {
  const feeds = await fixture(d)
  const p = d.page
  const tile = await pin(d, mailBase + '#inbox')
  const toggle = p.getByRole('switch', { name: 'Previews', exact: true })
  const card = p.getByRole('dialog', { name: 'Gmail Preview' })
  for (const on of [true, false]) {
    await tile.click()
    await d.ready('Inbox')
    await p.locator('.sidebar .address').hover()
    await p.locator('.sidebar .site-trigger').click()
    await expect(toggle).toHaveAttribute('aria-checked', String(!on))
    const before = (await feeds()).length
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', String(on))
    if (on) await d.snap(info.outputPath('site-previews.png'))
    expect((await d.snapshot()).settings).toMatchObject({
      gmailPreview: on,
      googleCalendarPreview: false,
    })
    expect((await feeds()).length).toBe(before)
    await p.keyboard.press('Escape')
    await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
    await tile.hover()
    if (on) {
      await expect(card).toBeVisible()
      await expect(card.locator('.mail-letter')).toHaveCount(5)
      await p.mouse.move(42, 560)
      await expect(card).toHaveCount(0)
    } else {
      await p.waitForTimeout(425)
      await expect(card).toHaveCount(0)
      expect((await feeds()).length).toBe(before)
    }
  }
})

test('the Calendar grid, clock and gears use the active appearance and track the favorite corner', async ({
  desktop: d,
}, info) => {
  // A fixed Space appearance must not override the browser's
  // appearance for the Calendar panel, including after a live switch.
  await d.shutdown()
  const data = createWorkspace()
  data.spaces[0].theme = { ...data.spaces[0].theme, appearance: 'dark' }
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await fixture(d, '<div role="main"><div data-calendar-view></div></div>')
  // Match the reference capture's clock, including the 25 on the tile.
  // Leave native events and the preview reveal animation on real time.
  await d.page.clock.setFixedTime(new Date(2030, 11, 25, 16, 42))
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  const p = d.page
  const panel = p.getByRole('dialog', { name: 'Google Calendar Preview' })
  for (const mode of ['light', 'dark'] as const) {
    await applicationAction(d, mode)
    await expect.poll(async () => (await d.snapshot()).settings.appearance).toBe(mode)
    await expect(p.locator('.app')).toHaveClass(/\bdark\b/)
    await tile.hover()
    await expect(panel).toBeVisible()
    await expect(panel).toHaveCSS('color-scheme', mode)
    await expect(panel.locator('.calendar-now')).toHaveCSS(
      'background-color',
      mode === 'light' ? 'rgb(116, 83, 0)' : 'rgb(255, 246, 212)',
    )
    const at = (await tile.boundingBox())!
    await expect
      .poll(() => panel.boundingBox())
      .toEqual({ width: 238, height: 255, x: at.x + at.width - 3, y: at.y + at.height - 3 })
    const [bounds, gear, plus] = await Promise.all([
      panel.boundingBox(),
      panel.getByRole('button', { name: 'Calendar Settings' }).boundingBox(),
      panel.getByRole('button', { name: 'New Event' }).boundingBox(),
    ])
    await expect
      .poll(async () => (await panel.locator('.calendar-now').boundingBox())!.y - bounds!.y)
      .toBeCloseTo(41.4, 1)
    expect(gear!.x - bounds!.x).toEqual(157)
    expect(plus!.x - gear!.x).toEqual(39.5)
    expect(gear!.y - bounds!.y).toEqual(213.5)
    await d.snap(info.outputPath('calendar-' + mode + '.png'))
    await p.mouse.move(750, 570)
    await expect(panel).toHaveCount(0)
  }
})

test('Outlook keeps pending replies out of Join Meeting and refreshes a changed RSVP', async ({
  desktop: d,
}, info) => {
  const now = Date.now()
  const invitation = (name: string, status: string, id: string, response: string = '') =>
    '<div style="width:60px;height:40px" data-title="' +
    name +
    '" data-itemid="' +
    id +
    '" data-start="' +
    (now - 60_000) +
    '" data-end="' +
    (now + 55 * 60_000) +
    '" data-status="' +
    status +
    '" data-response-status="' +
    response +
    '"><a href="' +
    meetingLink +
    '">Video</a></div>'
  await fixture(
    d,
    '<div role="main"><div data-calendar-view>' +
      invitation('Open review', 'confirmed', 'review', 'notResponded') +
      invitation('Museum tour', 'confirmed', 'tour', 'tentativelyAccepted') +
      invitation('Cancelled tour', 'cancelled', 'cancel', 'accepted') +
      invitation('Old copy', 'confirmed', 'decline') +
      invitation('Old copy', 'confirmed', 'decline', 'declined') +
      '</div></div>',
  )
  await enable(d, 'Outlook Calendar')
  const p = d.page
  const tile = await pin(d, 'https://outlook.office.com/calendar/0/view/day')
  const card = p.getByRole('dialog', { name: 'Outlook Calendar Preview' })
  const join = p.getByRole('button', { name: 'Join Meeting', exact: true })
  const countdown = tile.locator('.calendar-countdown')
  await tile.hover()
  await expect(card).toContainText('Open review')
  await expect(card.locator('.calendar-block.invited')).toContainText('Open review')
  await expect(card.locator('.calendar-block.tentative')).toContainText('Museum tour')
  await expect(card).not.toContainText('Cancelled tour')
  await expect(card).not.toContainText('Old copy')
  await expect(card.locator('.calendar-block')).toHaveCount(2)
  await d.snap(info.outputPath('calendar-responses.png'))
  await expect(join).toHaveCount(0)
  await expect(countdown).toHaveCount(0)
  await p.mouse.move(30, 555)
  await expect(card).toHaveCount(0)
  const shortcut = () => p.evaluate(() => window.arc.request('command', { id: 'joinMeeting' }))
  await shortcut()
  await expect(p.locator('.toast')).toHaveText('No upcoming meetings with a video link.')
  await d.guest(
    "document.querySelector('[data-itemid=review]').dataset.responseStatus='accepted'",
    '.page-frame.sleep webview',
  )
  await tile.hover()
  await pick(d, card.getByRole('button', { name: 'Calendar Settings' }), ['Refresh'], false, 'left')
  await expect(card.locator('.calendar-block.accepted')).toContainText('Open review')
  await expect(countdown).toHaveText('Now')
  await expect(join).toBeVisible()
  await expect(p.locator('.meeting-description')).toContainText('Open review')
  await p.mouse.move(30, 555)
  await shortcut()
  await expect.poll(() => d.guest('location.href')).toBe(meetingLink)
  expect(JSON.stringify(await d.snapshot())).not.toContain('Open review')
})

test('Outlook clears a visible inbox preview immediately when the pinned page changes accounts', async ({
  desktop: d,
}) => {
  const feeds = await fixture(
    d,
    `<div role="listbox"><div role="option" data-is-unread="true" data-convid="some456"><span data-testid="Sender">Nadia</span><span data-testid="Subject">Itinerary</span></div></div>`,
  )
  await enable(d, 'Outlook Mail')
  const tile = await pin(d, 'https://outlook.office.com/mail/1/inbox')
  const p = d.page
  await tile.hover()
  const card = p.getByRole('dialog', { name: 'Outlook Mail Preview' })
  await expect(card).toContainText('Nadia')
  const account = (id: number, name: string) =>
    d.guest(
      `document.querySelector('[data-testid=Sender]').textContent=${JSON.stringify(name)};history.replaceState(null,'','/mail/${id}/inbox');location.href`,
      '.page-frame.sleep webview',
    )
  expect(await account(2, 'Private appointment')).toBe('https://outlook.office.com/mail/2/inbox')
  await expect(card.getByRole('button', { name: 'Open Outlook Mail' })).toBeVisible({ timeout: 4000 })
  await expect(card).not.toContainText('Nadia')
  await expect(card).not.toContainText('Private appointment')
  expect(await account(1, 'Bianca')).toBe('https://outlook.office.com/mail/1/inbox')
  await expect(card).toContainText('Bianca', { timeout: 4000 })
  await expect(card).not.toContainText('Nadia')
  await card.locator('.mail-letter').click()
  await expect
    .poll(() => d.guest('location.href'))
    .toBe('https://outlook.office.com/mail/1/inbox/id/some456')
  expect(await feeds()).toEqual([])
})

test('cloud.microsoft calendar and inbox previews use the approved Outlook origin and account path', async ({
  desktop: d,
}) => {
  const origin = 'https://outlook.cloud.microsoft'
  const inbox =
    '<div role="listbox"><div role="option" data-is-unread="true" data-convid="AAMk=/A"><span data-testid="Sender">Nadia</span><span data-testid="Subject">Itinerary</span></div></div>'
  const feeds = await fixture(d, inbox + calendar())
  await enable(d, 'Outlook Calendar')
  await enable(d, 'Outlook Mail')
  const p = d.page
  const tile = await pin(d, origin + '/calendar/3/view/day')
  await expect(tile.locator('.calendar-countdown')).toHaveText('Now')
  await tile.hover()
  const card = p.getByRole('dialog', { name: 'Outlook Calendar Preview' })
  await expect(card).toContainText('Meet in Rome')
  await card.getByRole('button', { name: 'New Event' }).click()
  await expect.poll(() => d.guest('location.href')).toBe(origin + '/calendar/3/deeplink/compose')
  await d.open(origin + '/mail/1/inbox')
  await d.ready('Inbox')
  await p.evaluate(() => window.arc.request('command', { id: 'favorite' }))
  const mail = p.locator('.favorite.current')
  await expect(mail).toHaveCount(1)
  const index = await mail.evaluate((el) => [...document.querySelectorAll('.favorite')].indexOf(el))
  await p.locator('.side-row.tab').filter({ hasText: 'Getting Started' }).click()
  await p.locator('.favorite').nth(index).hover()
  const messages = p.getByRole('dialog', { name: 'Outlook Mail Preview' })
  await expect(messages).toContainText('Nadia')
  await messages.locator('.mail-letter').click()
  await expect.poll(() => d.guest('location.href')).toBe(origin + '/mail/1/inbox/id/AAMk%3D%2FA')
  expect(await feeds()).toEqual([])
})

test('Outlook reads visible unread inbox rows and ignores listbox actions, explicit read markers and other folders', async ({
  desktop: d,
}) => {
  const messages = `<div role="listbox" aria-label="Contacts"><div role="option" aria-label="Unread, contact"><span data-testid="Subject">Directory</span></div></div>
  <div data-app-section="MailList">
   <div role="option" data-itemid="ex1" aria-label="Unread, Reference" data-is-unread="false"><span data-testid="Subject">Already read</span></div>
   <div role="option" data-itemid="ex2" aria-label="Sender, Mark as unread"><span data-testid="Subject">Action</span></div>
   <div role="option" data-itemid="ex3" aria-label="Unseen previously"><button aria-label="Mark as unread"><i data-icon-name="MailUnread"></i></button><span data-testid="Subject">Flag</span></div>
   <div role="option" data-itemid="ex4" data-is-unread="true" style="visibility:hidden"><span data-testid="Subject">Hidden</span></div>
   <div style="opacity:0"><div role="option" data-itemid="ex7" data-is-unread="true"><span data-testid="Subject">Transparent</span></div></div>
   <div role="option" data-itemid="ex5" data-is-unread="true"><span data-testid="Sender">Marta</span><span data-testid="Subject" hidden>Stale subject</span><span data-testid="Subject">Welcome</span><span style="opacity:0" data-testid="Preview">Stale preview</span></div>
   <div role="option" data-itemid="ex6" aria-label="Unread, Info"><span data-testid="Sender">Aki</span><span data-testid="Subject">Info</span></div>
  </div>`
  const feeds = await fixture(d, messages)
  await enable(d, 'Outlook Mail')
  const tile = await pin(d, 'https://outlook.live.com/mail/1/inbox')
  const card = d.page.getByRole('dialog', { name: 'Outlook Mail Preview' })
  await tile.hover()
  await expect(card).toContainText('Welcome')
  await expect(card).not.toContainText('Stale')
  await expect(card).toContainText('Info')
  await expect(card.locator('.mail-letter')).toHaveCount(2)
  await d.guest("history.replaceState(null,'','/mail/1/drafts');true", '.page-frame.sleep webview')
  await expect(card.getByRole('button', { name: 'Open Outlook Mail' })).toBeVisible()
  await expect(card.locator('.mail-letter')).toHaveCount(0)
  expect(await feeds()).toEqual([])
})

test('Live Calendar ignores hidden calendars, event rows and meeting links until they are shown', async ({
  desktop: d,
}) => {
  const now = Date.now()
  const block = (name: string, extra = '', link = '') =>
    `<div data-title="${name}" data-start="${now - 60_000}" data-end="${now + 50 * 60_000}" ${extra}>${name}
      <span style="opacity:0">${meetingLink}</span><a ${link} href="${meetingLink}">Video</a></div>`
  await fixture(
    d,
    `<main><div data-calendar-view>
    <div style="visibility:hidden">${block('Dormant')}</div>
    <div style="opacity:0">${block('Transparent')}</div>
    ${block('Hidden', 'aria-hidden="true"')}
    ${block('Pending', 'data-response-status="notResponded"')}
    ${block('On site', 'id="visible"', 'style="visibility:hidden"')}
  </div></main>`,
  )
  await enable(d, 'Google Calendar')
  const tile = await pin(d, calendarHome)
  const p = d.page
  const card = p.getByRole('dialog', { name: 'Google Calendar Preview' })
  const join = p.getByRole('button', { name: 'Join Meeting', exact: true })
  const refresh = () =>
    pick(d, card.getByRole('button', { name: 'Calendar Settings' }), ['Refresh'], false, 'left')
  await tile.hover()
  await expect(card).toContainText('On site')
  await expect(card).toContainText('Pending')
  await expect(card.locator('.calendar-block')).toHaveCount(2)
  await expect(card.getByRole('button', { name: 'Join On site' })).toHaveCount(0)
  await expect(join).toHaveCount(0)
  await d.guest(
    "document.querySelector('#visible a').style.visibility='visible'",
    '.page-frame.sleep webview',
  )
  await refresh()
  await expect(join).toBeVisible()
  await expect(card.getByRole('button', { name: 'Join On site' })).toBeVisible()
  await d.guest("document.querySelector('main').style.opacity='0'", '.page-frame.sleep webview')
  await refresh()
  await expect(card.getByRole('button', { name: 'Open Google Calendar' })).toBeVisible()
  await expect(card.locator('.calendar-block')).toHaveCount(0)
  await expect(join).toHaveCount(0)
  await expect(tile.locator('.calendar-countdown')).toHaveCount(0)
})

for (const [service, home] of [
  ['Google Calendar', calendarHome],
  ['Notion Calendar', 'https://calendar.notion.so/'],
  ['Outlook Calendar', 'https://outlook.office.com/calendar/0/view/day'],
] as const) {
  test(
    service + ' reads local clocks and replies from the rendered calendar language',
    async ({ desktop: d }) => {
      const feeds = await fixture(
        d,
        `<div data-calendar-view lang="fr-CA">
      <div role="button" aria-label="10 h 00 à 11 h 30, Accueil, Aujourd’hui" data-join-url="${meetingLink}">Event</div>
      <div role="button" aria-label="10 h 35 à 11 h 20, Rendez-vous, Aujourd’hui, Refusé" data-join-url="${meetingLink}">Event</div>
      <div data-eventid="chat" aria-label="10 h 40 à 11 h 45, Réunion, Aujourd’hui" data-join-url="${meetingLink}" data-response-status="Sans réponse">Event</div>
      <div lang="de" data-day="Heute"><div data-eventid="later" aria-label="11:30 bis 12:00 Uhr, Atelier, Vielleicht">Event</div></div>
    </div>`,
      )
      const p = d.page
      await p.clock.setFixedTime(new Date().setHours(10, 45, 0, 0))
      await enable(d, service)
      const tile = await pin(d, home)
      await expect(tile.locator('.calendar-countdown')).toHaveText('Now')
      await tile.hover()
      const card = p.getByRole('dialog', { name: service + ' Preview' })
      await expect(card.locator('.calendar-block.accepted')).toContainText('Accueil')
      await expect(card.locator('.calendar-block.invited')).toContainText('Réunion')
      await expect(card.locator('.calendar-block.tentative')).toContainText('Atelier')
      await expect(card).not.toContainText('Rendez-vous')
      await expect(p.locator('.meeting-description')).toContainText('Accueil')
      expect(await feeds()).toEqual([])
      expect(JSON.stringify(await d.snapshot())).not.toMatch(/Accueil|Réunion|Rendez-vous|Atelier/)
    },
  )
}

test('a three-column Calendar Favorite lines up with its preview on the 349-point sidebar', async ({
  desktop: d,
}, info) => {
  const data = createWorkspace()
  const space = data.spaces[0]
  data.items = {}
  space.pinned = []
  space.activeId = null
  space.name = 'test'
  space.collapsed = true
  openTab(
    data,
    'https://pin.example.org/',
    { spaceId: space.id, zone: 'pinned' },
    'Pin',
    false,
  ).sleeping = true
  space.theme = { ...space.theme, colors: ['#fbecc3'], appearance: 'light', grain: 0, intensity: 1 }
  data.settings.toolbar = false
  data.settings.sidebarWidth = 349
  data.settings.appearance = 'light'
  data.settings.googleCalendarPreview = true
  data.onboarded = true
  const favorites = [
    mailBase + '#inbox',
    calendarHome,
    'https://app.slack.com/client',
    'https://www.youtube.com/',
    'https://preview.example.org/',
    'https://departments.example.org/',
    'https://scholar.google.com/',
    'https://tasks.google.com/',
    'https://example.net/',
  ]
  for (const [index, url] of favorites.entries()) {
    const tab = openTab(data, url, { spaceId: space.id, zone: 'favorites', index }, '', false)
    tab.sleeping = true
  }
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await interceptPreview(d, '<div role="main"><div data-calendar-view></div></div>')
  const p = d.page
  await p.clock.setFixedTime(new Date(2030, 11, 25, 16, 42))
  await p.evaluate(() => window.dispatchEvent(new Event('focus')))
  await d.resizeSidebar(349)
  const tiles = p.locator('.favorite')
  await expect(tiles).toHaveCount(9)
  const scholar = tiles.nth(6).locator('[data-site-icon="scholar"]')
  await expect(scholar).toHaveCSS('width', '16px')
  await expect(scholar).toHaveCSS('height', '16px')
  const tile = tiles.nth(1)
  await tile.click()
  await d.ready('Inbox')
  await d.guestKey('W', [primary])
  await expect(tile).not.toHaveClass(/\bcurrent\b/)
  await p.mouse.move(656, 400)
  await tile.hover()
  const panel = p.getByRole('dialog', { name: 'Google Calendar Preview' })
  await expect(panel.locator('.calendar-now')).toBeVisible()
  await panel.evaluate((card) => Promise.allSettled(card.getAnimations().map((a) => a.finished)))
  const frame = info.outputPath('calendar-grid.png')
  const scale = await p.evaluate(() => devicePixelRatio)
  const positions = await tiles.evaluateAll((elements) =>
    elements.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return [x, y, width, height]
    }),
  )
  const card = (await panel.boundingBox())!
  if (scale === 1) {
    for (let n = 0; n < 9; n++)
      expect(positions[n]).toEqual([[8, 122, 235][n % 3], 90 + Math.floor(n / 3) * 55, 106, 47])
    expect(card).toEqual({ x: 225, y: 134, width: 238, height: 255 })
    // Compare the falloff against the unobscured page on the same scan
    // line. The sidebar color and the display profile can vary.
    const measure = () =>
      d.app.evaluate(({ nativeImage }, file) => {
        const strip = nativeImage.createFromPath(file).crop({ x: 463, y: 240, width: 60, height: 32 })
        const { width, height } = strip.getSize()
        const pixels = strip.toBitmap()
        const green = (x: number) => {
          let total = 0
          for (let y = 0; y < height; y++) total += pixels[(y * width + x) * 4 + 1]
          return total
        }
        return [2, 8, 16, 24].map((offset) => Math.round(1000 * (1 - green(offset) / green(56))))
      }, frame)
    // The Mac window server can still be presenting the frame from
    // before hover. Wait for a non-flat scan, then check it as-is.
    let attenuation: number[] = []
    await expect
      .poll(
        async () => {
          await d.snap(frame)
          attenuation = await measure()
          return attenuation.some((value) => value !== 0)
        },
        { timeout: 3000 },
      )
      .toBe(true)
    for (const [i, target] of [185, 127, 63, 27].entries())
      expect(Math.abs(attenuation[i] - target), JSON.stringify(attenuation)).toBeLessThan(16)
    const date = tile.locator('[data-tray-icon="calendar"]')
    await expect(date).toHaveText('25')
    expect(await date.boundingBox()).toEqual({ x: 168, y: 106, width: 14, height: 14 })
  } else {
    await d.snap(frame)
    expect(positions.slice(0, 3).map((row) => row[0])).toEqual([8, 121.5, 235.5])
    expect(card.x).toBeCloseTo(positions[1][0] + positions[1][2] - 3)
  }
})

test('Live Calendar aligns a half-hour clock change with the hour labels and now marker', async ({
  desktop: d,
}, info) => {
  // Lord Howe advances from 2 AM to 2:30 AM on this date.
  const now = Date.parse('2026-10-04T14:15:00+11:00')
  const start = Date.parse('2026-10-04T15:00:00+11:00')
  await fixture(
    d,
    `<div data-calendar-view><div data-title="Island time" data-eventid="island" data-start="${start}" data-end="${start + 30 * 60_000}"></div></div>`,
  )
  const p = d.page
  const cdp = await p.context().newCDPSession(p)
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Australia/Lord_Howe' })
  await p.clock.setFixedTime(now)
  const restore = await d.app.evaluateHandle((_, time) => {
    const original = Date.now
    Date.now = () => time
    return () => {
      Date.now = original
    }
  }, now)
  try {
    await enable(d, 'Google Calendar')
    const tile = await pin(d, calendarHome)
    await expect(tile.locator('.calendar-countdown')).toHaveText('45m')
    await tile.hover()
    const card = p.getByRole('dialog', { name: 'Google Calendar Preview' })
    const event = card.locator('.calendar-block').filter({ hasText: 'Island time' })
    await expect(event).toBeVisible()
    const line = card
      .locator('.calendar-hour')
      .filter({ hasText: /^3 PM$/ })
      .first()
    await expect(line.locator('time')).toHaveAttribute('datetime', new Date(start).toISOString())
    const y = async (selector: string) =>
      card.locator(selector).evaluate((node) => node.getBoundingClientRect().top)
    await expect.poll(async () => (await card.boundingBox())?.height).toBe(255)
    const top = (await card.boundingBox())!.y
    expect((await line.boundingBox())!.y - top).toBe(54)
    expect((await y('.calendar-block')) - top).toBe(54)
    expect((await y('.calendar-now')) - top).toBe(22.5)
    await d.snap(info.outputPath('calendar-clock.png'))
  } finally {
    await restore.evaluate((fn) => fn())
    await restore.dispose()
    await cdp.detach()
  }
})
