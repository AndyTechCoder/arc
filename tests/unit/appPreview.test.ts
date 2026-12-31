import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace, openTab } from '../../src/shared/workspace'
import { letterAge, previewSource, previewTarget, appCardFrame } from '../../src/shared/appPreview'
import { atomMail, mailbox } from '../../src/shared/mailPreview'

const home = 'https://mail.google.com/mail/u/2/'
const google = previewSource(home + '#inbox')!
const office = previewSource('https://outlook.office.com/mail/1/inbox')!

test('account slots are stable and a request cannot choose its own destination', () => {
  assert.equal(google.base, home)
  assert.equal(office.base, 'https://outlook.office.com/mail/1/')
  assert.equal(office.compose, 'https://outlook.office.com/mail/1/deeplink/compose')
  assert.equal(previewSource('https://mail.google.com/?authuser=2')?.base, home)
  for (const invalid of [
    'http://mail.google.com',
    'https://mail.google.com.example.org/',
    'https://mail.google.com:444/mail/u/2/',
    home + '?authuser=1',
    'https://mail.google.com/mail/u/dana@example.org/',
    'https://outlook.live.com/mail/person@example.org/',
    'https://calendar.google.com/calendar/u/04/',
    'https://example.org/mail/u/0/',
  ])
    assert.equal(previewSource(invalid), undefined)
  const state = createWorkspace('blank'),
    spaceId = state.spaces[0].id
  const profileId = state.profiles[0].id
  const { id } = openTab(state, home, { spaceId, zone: 'favorites' })
  const target = (profile = profileId) => previewTarget(state, spaceId, { id, profileId: profile })
  assert.equal(target(), undefined)
  state.settings.gmailPreview = true
  assert.equal(target()?.source.base, home)
  assert.equal(target('another-profile'), undefined)
  const ordinary = openTab(state, home, { spaceId, zone: 'today' })
  assert.equal(previewTarget(state, spaceId, { id: ordinary.id, profileId }), undefined)
})

test('Atom decodes accents and escapes, excludes links outside the account and never confuses a sign-in with zero unread', () => {
  const feed = (items: string) =>
    '<?xml version="1.0"?><feed xmlns="http://purl.org/atom/ns#">' + items + '</feed>'
  const xml = feed(`<fullcount>5</fullcount>
  <entry><author><name>Renée &amp; José</name></author><title>Ci&#224;o</title><summary>First line
  &lt;img src="http://invalid.test"&gt;</summary><modified>2026-05-15T22:30:35Z</modified>
  <link rel="alternate" href="http://mail.google.com/mail?account_id=231&amp;message_id=f69acb&amp;view=conv"/></entry>
  <entry><title>Another</title><id>tag:gmail.google.com,2004:123456789123456789</id>
  <link href="https://other.example/?message_id=cafe"/></entry>
  <entry><title>Three</title><link href="javascript:alert(1)"/></entry>
  <entry><title>Duplicate</title><link href="https://mail.google.com/?message_id=f69acb"/></entry>`)
  const letters = atomMail(google, xml)!
  assert.equal(letters.length, 3)
  assert.deepEqual(letters[0], {
    sender: 'Renée & José',
    subject: 'Ciào',
    summary: 'First line <img src="http://invalid.test">',
    date: Date.parse('2026-05-15T22:30:35Z'),
    href: home + '#inbox/f69acb',
  })
  assert.equal(letters[1].href, home + '#inbox/' + 123456789123456789n.toString(16))
  assert.equal(letters[2].href, home + '#inbox')
  assert.deepEqual(atomMail(google, feed('<fullcount>0</fullcount>')), [])
  for (const input of [
    '<html><body>Sign in</body></html>',
    '<feed>Not Atom</feed>',
    xml.slice(0, -7),
    '<!DOCTYPE feed>' + xml,
    feed('<fullcount>4</fullcount>'),
  ])
    assert.equal(atomMail(google, input), undefined)
})

test('mail links are scoped to the selected account with compact time labels and a 238 point card', () => {
  const letters = mailbox(office, [
    { sender: 'Anna', id: 'AAMk=+/sr' },
    { subject: 'Second', href: 'https://bad.example/mail/id/ITEM%3d' },
  ])
  assert.equal(letters[0].href, 'https://outlook.office.com/mail/1/inbox/id/AAMk%3D%2B%2Fsr')
  assert.equal(letters[1].href, office.base + 'inbox/id/ITEM%3D')
  assert.deepEqual(
    [50, 60, 10800, 172800].map((t) => letterAge(1000, 1000 + t * 1000)),
    ['50s', '1m', '3h', '2d'],
  )
  assert.deepEqual(appCardFrame(228, 115, 270, 1024, 640), {
    width: 238,
    height: 270,
    left: 232,
    top: 18,
  })
})

test('captured Calendar and Gmail cards start three points inside the Favorite and stay inside narrow windows', () => {
  assert.deepEqual(
    appCardFrame(349, 143.5, 255, 1280, 800, { x: 122, y: 120, width: 106, height: 47 }),
    { left: 225, top: 164, width: 238, height: 255 },
  )
  assert.deepEqual(appCardFrame(169, 152, 270, 681, 668, { x: 91, y: 129, width: 70, height: 46 }), {
    left: 158,
    top: 172,
    width: 238,
    height: 270,
  })
  assert.deepEqual(appCardFrame(204, 320, 255, 300, 340, { x: 102, y: 280, width: 92, height: 47 }), {
    left: 44,
    top: 67,
    width: 238,
    height: 255,
  })
})

test('Outlook cloud previews preserve the exact host and numeric account slot for both views', () => {
  const origin = 'https://outlook.cloud.microsoft'
  assert.deepEqual(previewSource(origin + '/calendar/3/view/day?foo=discard'), {
    app: 'outlookCalendarPreview',
    kind: 'calendar',
    base: origin + '/calendar/3/',
    root: origin + '/calendar/3/view/day',
    compose: origin + '/calendar/3/deeplink/compose',
  })
  const mail = previewSource(origin + '/mail/1/inbox?id=discard')!
  assert.equal(mail.root, origin + '/mail/1/inbox')
  assert.equal(mail.compose, origin + '/mail/1/deeplink/compose')
  assert.equal(previewSource(origin + '/mail/inbox')?.base, origin + '/mail/0/')
  assert.notEqual(mail.base, office.base)
  for (const url of [
    origin,
    origin + '.example.org/mail/1/',
    origin + '/mail/person@example.org/',
    origin + '/calendar/100/view/day',
    'https://office.cloud.microsoft/mail/1/',
    'http://outlook.cloud.microsoft/mail/1/',
  ])
    assert.equal(previewSource(url), undefined)
})
