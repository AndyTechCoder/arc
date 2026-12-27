import assert from 'node:assert/strict'
import test from 'node:test'
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { noticeId, noticeImage, noticeContent } from '../../src/main/extensionNotice'

const message = { type: 'basic', title: 'Rome', message: 'Today' }
test('extension notifications keep Unicode IDs within Chromium’s 500 byte limit', () => {
  assert.equal(noticeId('🎒'.repeat(125)), '🎒'.repeat(125))
  assert.throws(() => noticeId('🎒'.repeat(125) + 'a'))
  assert.throws(() => noticeId(10))
  assert.equal(noticeId('with-dashes'), 'with-dashes')
})

test('partial updates preserve fields, false and zero, and remove unrelated platform options', () => {
  const { values } = noticeContent({
    ...message,
    type: 'progress',
    progress: 90,
    silent: true,
    priority: 2,
    contextMessage: 'Archive',
    buttons: [{ title: 'Defer' }],
    toastXml: 'raw',
    sound: 'raw',
    hasReply: true,
  })
  const changed = noticeContent({ progress: 0, priority: 0, silent: false }, values)
  assert.deepEqual(changed.values, {
    ...message,
    type: 'progress',
    progress: 0,
    silent: false,
    priority: 0,
    requireInteraction: false,
    contextMessage: 'Archive',
    buttons: [{ title: 'Defer' }],
  })
  assert.equal(changed.body, 'Today\n0%\nArchive')
  assert.equal(values.progress, 90)
  const picture = noticeContent({ ...message, type: 'image', imageUrl: 'photo.png' })
  assert.equal('imageUrl' in picture.values, false)
  assert.equal(noticeContent({ message: 'Tomorrow' }, picture.values).body, 'Tomorrow')
  assert.equal(
    noticeContent({
      ...message,
      type: 'list',
      items: [
        { title: 'Market', message: 'Lunch' },
        { title: 'F\u202Corum', message: 'Visit' },
      ],
    }).body,
    'Today\nMarket — Lunch\nF orum — Visit',
  )
})

test('invalid notification templates are rejected before creating native controls', () => {
  for (const sample of [
    { type: 'other' },
    { type: 'image' },
    { imageUrl: 'photo.png' },
    { type: 'list' },
    { items: [] },
    { progress: 2 },
    { type: 'progress', progress: -1 },
    { type: 'progress', progress: 101 },
    { type: 'progress', progress: 1.2 },
    { buttons: [{}] },
    { buttons: [{ title: '1' }, { title: '2' }, { title: '3' }] },
    { silent: 'false' },
    { title: null },
    { priority: -1 },
    { priority: 3 },
    { message: 'x'.repeat(4097) },
  ])
    assert.throws(() => noticeContent({ ...message, ...sample }))
  assert.throws(() => noticeContent({}))
})

test('notification icons accept bounded PNGs inside the package and inline, with no external reads', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'arc-reminder-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ext = { path: join(root, 'local'), id: 'b'.repeat(32) }
  const folder = join(ext.path, 'icons')
  mkdirSync(folder, { recursive: true })
  const data = 'data:image/png;base64,'
  const encoded =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const png = Buffer.from(encoded, 'base64')
  writeFileSync(join(folder, 'App Icon.png'), png)
  writeFileSync(join(root, 'other.png'), png)
  symlinkSync(root, join(folder, 'elsewhere'), 'dir')
  linkSync(join(root, 'other.png'), join(folder, 'other.png'))
  const prefix = 'chrome-extension://' + ext.id + '/'
  for (const source of [
    data + encoded,
    'icons/App Icon.png',
    './icons/App%20Icon.png',
    prefix + 'icons/App%20Icon.png',
    '/icons/App Icon.png',
  ])
    assert.deepEqual(noticeImage(ext, source), png)
  const oversized = Buffer.from(png)
  oversized.writeUInt32BE(1025, 16)
  for (const source of [
    '../other.png',
    'file:///tmp/other.png',
    'https://example.test/other.png',
    'icons/other.png',
    'icons/elsewhere/other.png',
    prefix + '%2E%2E/other.png',
    prefix + 'icons%2FApp%20Icon.png',
    'chrome-extension://' + 'c'.repeat(32) + '/icons/App%20Icon.png',
    data + oversized.toString('base64'),
    data + 'a'.repeat(700000),
    'data:image/svg+xml,<svg/>',
    null,
  ])
    assert.throws(() => noticeImage(ext, source))
})
