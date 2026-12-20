import { test } from 'node:test'
import assert from 'node:assert/strict'
import { badgeSite, countedTitle, setBadging, unreadBadge } from '../../src/shared/favoriteBadge'
import { sidebarMenu } from '../../src/shared/sidebarMenu'
import {
  createWorkspace,
  openTab,
  pageFor,
  newProfile,
  tabFor,
  bookmark,
  moveItems,
} from '../../src/shared/workspace'

test('only a counting title on a recognized Favorite produces a badge', () => {
  for (const title of [
    'Inbox (3) - me@example.org - Gmail',
    'Updates (1,230) - Gmail',
    'Archives (21)',
    'الوارد (١٬٢٣٤) - Gmail',
    'सभी (७) - Gmail',
    'Bandeja de entrada (12) – Gmail',
    'Mail (1\u202f210) — Gmail',
  ]) {
    assert.equal(countedTitle('gmail', title), true, title)
  }
  for (const title of [
    'Inbox (0) - Gmail',
    'الوارد (٠) - Gmail',
    'सभी (०) - Gmail',
    'Inbox - Personal - Gmail',
    'Replies (2) for Friday - me@example.org - Gmail',
    'Gmail',
  ]) {
    assert.equal(countedTitle('gmail', title), false, title)
  }
  for (const app of ['x', 'whatsapp'] as const) {
    assert.ok(countedTitle(app, '(1) Home'))
    assert.ok(countedTitle(app, '(20+) New'))
    assert.equal(countedTitle(app, '(0) Inbox'), false)
    assert.equal(countedTitle(app, 'Summer (2026) / X'), false)
  }
  for (const address of [
    'https://mail.google.com.evil.test/',
    'https://notx.com/',
    'https://web.whatsapp.com:8080/',
    'https://calendar.google.com',
    'https://github.com/notifications',
    'https://example.com@x.com/',
    'https://a.test/?mail.google.com',
    'https://facebook.com/messages',
    'file:///inbox',
  ]) {
    assert.equal(badgeSite(pageFor(address)), undefined, address)
  }
  assert.equal(badgeSite(pageFor('https://mobile.twitter.com/home'))?.app, 'x')
})

test('disabled hosts stay within the Profile, one dot covers split panes and an away page cannot spoof an unread count', () => {
  const tab = tabFor(pageFor('https://mail.google.com/mail/u/0/', 'Inbox (19) - Gmail'))
  const other = pageFor('https://x.com/home', '(1) Home / X')
  const wa = pageFor('https://web.whatsapp.com', '(4) WhatsApp')
  tab.pages.push(other, wa)
  tab.pages.forEach((p) => (p.home = bookmark(p)))
  const profile = newProfile(),
    second = newProfile('Work')
  assert.equal(unreadBadge(tab, profile), 'gmail')
  setBadging(profile, 'mail.google.com', false)
  setBadging(profile, 'mail.google.com', false)
  assert.deepEqual(profile.badgingDisabledHosts, ['mail.google.com'])
  assert.equal(unreadBadge(tab, profile), 'x')
  assert.equal(unreadBadge(tab, second), 'gmail')
  other.url = 'https://example.org/'
  assert.equal(unreadBadge(tab, profile), 'whatsapp')
  wa.title = 'WhatsApp'
  assert.equal(unreadBadge(tab, profile), undefined)
  setBadging(profile, 'mail.google.com', true)
  assert.equal(unreadBadge(tab, profile), 'gmail')
  assert.equal(profile.badgingDisabledHosts, undefined)
})

test('a quiet Favorite still offers the host switch and each split pane can control its own site', () => {
  const data = createWorkspace()
  const spaceId = data.lastSpaceId
  const tab = openTab(data, 'https://mail.google.com/mail/u/1/', { spaceId, zone: 'today' }, 'Inbox')
  const id = tab.id
  const menu = () => sidebarMenu(data, { spaceId, id, ids: [id], playing: new Set() })
  const entry = () => menu().find((e) => e.label === 'Show Unread Badge')
  assert.equal(entry(), undefined)
  assert.ok(moveItems(data, [id], { spaceId, zone: 'favorites' }))
  assert.equal(entry()?.checked, true)
  setBadging(data.profiles[0], 'mail.google.com', false)
  assert.equal(entry()?.checked, false)
  const second = pageFor('https://web.whatsapp.com/', 'WhatsApp')
  second.home = bookmark(second)
  tab.pages.push(second)
  tab.weights = [0.5, 0.5]
  assert.equal(entry(), undefined)
  const actions = menu()
    .flatMap((e) => e.submenu ?? [])
    .filter((e) => e.label === 'Show Unread Badge')
  assert.deepEqual(
    actions.map((e) => e.checked),
    [false, true],
  )
})
