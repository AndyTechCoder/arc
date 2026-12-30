import { test } from 'node:test'
import { insecureDownload } from '../../src/main/insecureDownload'
import assert from 'node:assert/strict'
import { downloadDescription, downloadKind, downloadItems } from '../../src/shared/downloadMenu'
import {
  flightGeometry,
  trayClock,
  fitDownloadName,
  transferStatus,
  transferSize,
  downloadFraction,
  runningDownload,
  downloadSpeed,
  openableDownload,
} from '../../src/shared/downloads'

function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 0.01, a + ' ≠ ' + b)
}
test('download flight uses constant horizontal speed, a 90-point apex and the Library bin', () => {
  const flight = flightGeometry({ x: 1394, y: 207 }, 1728, 1084)
  const { frame, apex, contact, duration } = flight
  close(frame(0).x, 1394)
  close(frame(0).y, 207)
  close(frame(0).opacity, 0)
  close(frame(0).angle, -45)
  close(frame(0).diameter, 32)
  close(frame(apex).y, 117)
  close(frame(apex).diameter, 48)
  close(frame(apex).opacity, 1)
  close(frame(contact / 2).x, (1394 + 33) / 2)
  close(frame(contact / 2).angle, 0)
  close(frame(contact).x, 33)
  close(frame(contact).y, 1084 - 37)
  close(((1394 - 33) / contact) * 1000, 1361 / (Math.sqrt(180 / 2630) + Math.sqrt(1860 / 2630)))
  assert.ok(frame(duration).y - frame(duration).diameter / 2 > 1084)
  assert.ok(frame(duration).x < 33)
  assert.deepEqual(frame(duration + 400), frame(duration))
})
test('a short throw rises above the tray and continues through the bin without slowing down', () => {
  const { frame, apex, contact, duration } = flightGeometry({ x: 323, y: 537 }, 502, 592)
  close(contact, 1190)
  const peak = frame(apex)
  assert.ok(Math.abs(peak.x - 179.5) < 1 && Math.abs(peak.y - 89) < 1)
  for (const [x, y] of [
    [271, 270],
    [241.5, 173],
    [179.5, 89],
    [55.5, 423.5],
    [33, 556],
    [31, 569],
  ]) {
    const at = frame((contact * (323 - x)) / 290)
    close(at.x, x)
    assert.ok(Math.abs(at.y - y) < 2, x + ' at ' + at.y)
  }
  close(frame(contact).diameter, 10)
  assert.ok(frame(duration).y > 592)
  close((frame(duration).x - 33) / (duration - contact), -290 / contact)
})
test('off-window origins are constrained and hidden sidebars use a floating bin', () => {
  const flight = flightGeometry({ x: -350, y: 2000 }, 800, 500, true)
  assert.deepEqual(flight.start, { x: 0, y: 500 })
  close(flight.frame(flight.duration).x, 71)
  close(flight.frame(flight.duration).y, 429)
  assert.deepEqual(flightGeometry({ x: 2500, y: -200 }, 800, 500).start, { x: 800, y: 0 })
  const reversed = flightGeometry({ x: -10, y: 15 }, 800, 500)
  close(reversed.frame(reversed.contact).x, 33)
  assert.ok(reversed.end.x > 33)
  const vertical = flightGeometry({ x: 33, y: 15 }, 800, 500)
  close(vertical.end.x, 33)
})
test('a low click follows the observed high arc and rebounds onto the floating Library button', () => {
  const { frame, duration, apex } = flightGeometry({ x: 983, y: 612 }, 1200, 840, true)
  const contact = duration - 400
  assert.ok(Math.abs(contact - 1100) < 10)
  assert.ok(Math.abs(frame(apex).y - 300) < 1)
  // Measured positions in logical points. Compare heights at a fixed
  // x so skipped/repeated frames in the 30 Hz recording have no weight.
  for (const [x, bottom] of [
    [819, 429],
    [677, 521],
    [557, 540],
    [382, 476],
    [228, 325],
    [116, 160],
  ]) {
    const actual = frame((contact * (983 - x)) / (983 - 53))
    assert.ok(Math.abs(actual.y - (840 - bottom)) < 5, x + ' at ' + actual.y)
  }
  close(frame(contact).x, 53)
  close(frame(contact).y, 787)
  close(frame(contact + 100).x, 40)
  close(frame(contact + 100).y, 822)
  close(frame(duration).x, 71)
  close(frame(duration).y, 769)
  close(frame(duration).diameter, 21)
  assert.deepEqual(frame(duration + 400), frame(duration))
})
test('the tray uses full units, floors elapsed time and tolerates a backward clock change', () => {
  for (const [sec, label] of [
    [-60, 'Just now'],
    [0, 'Just now'],
    [54.5, '54 seconds ago'],
    [60, '1 minute ago'],
    [3720, '1 hour ago'],
    [175000, '2 days ago'],
  ] as const) {
    assert.equal(trayClock(0, sec * 1000, 'en-US'), label)
  }
})

test('the Library progress row uses a common decimal unit and clips the ring independently of rounding', () => {
  assert.equal(transferSize(310, 1000), '0/1 KB')
  assert.equal(transferSize(879, 1000), '1/1 KB')
  assert.equal(transferSize(5_400_000, 8_500_000), '5.4/8.5 MB')
  assert.equal(transferSize(174_112, 0), '174 KB')
  assert.equal(transferSize(12_200_000, 181_900_000), '12.2/181.9 MB')
  assert.equal(downloadFraction({ bytes: 879, size: 1000 }), 0.879)
  assert.equal(downloadFraction({ bytes: 3000, size: 1000 }), 1)
  assert.equal(downloadFraction({ bytes: -1, size: 256 }), 0)
  assert.equal(downloadFraction({ bytes: 1, size: 0 }), undefined)
})

test('the hover list keeps cancelled and interrupted labels free of URL paths and query parameters', () => {
  const d = {
    id: '1',
    profileId: 'profile',
    path: '',
    name: 'Guide',
    source: 'https://www.example.com/invoices?ref=private',
    size: 1000,
    bytes: 300,
    started: 0,
    bytesPerSecond: 100,
    state: 'progressing' as const,
  }
  assert.equal(transferStatus(d, 5000), '0/1 KB · 7s')
  assert.equal(downloadSpeed(d), '100 B/s')
  assert.equal(downloadSpeed({ ...d, bytesPerSecond: 3000000 }), '3 MB/s')
  assert.equal(downloadSpeed({ ...d, bytesPerSecond: 0 }, 5000), '60 B/s')
  const large = { ...d, bytes: 2570000000, size: 5000000000, bytesPerSecond: 9720000 }
  assert.equal(downloadSpeed(large), '9.7 MB/s')
  assert.equal(transferStatus(large), '2.57/5.00 GB · 4min 10s')
  assert.equal(downloadSpeed({ ...large, state: 'paused' }), undefined)
  assert.equal(transferStatus({ ...d, openWhenDone: true }), '0/1 KB · Open when done')
  assert.equal(downloadSpeed({ ...d, state: 'interrupted' }), undefined)
  assert.equal(transferStatus({ ...d, state: 'paused' }), '0/1 KB · Paused')
  assert.equal(transferStatus({ ...d, state: 'cancelled' }), 'Cancelled · from example.com')
  assert.equal(
    transferStatus({ ...d, state: 'interrupted', source: 'blob:opaque' }),
    'Failed to Download',
  )
  assert.equal(transferStatus({ ...d, bytes: 1000 }), '1/1 KB')
  assert.equal(transferStatus({ ...d, bytesPerSecond: 0 }, 6000), '0/1 KB · 14s')
  assert.ok(runningDownload(d))
  assert.ok(runningDownload({ state: 'paused' }))
  assert.ok(!runningDownload({ state: 'interrupted' }))
})

test('completed downloads use the kind and website, preserving warnings and Arc provenance', () => {
  const movie = {
    name: '384550_medium.mp4',
    source: 'https://www.pixabay.com:443/a/movie?private#fragment',
  }
  assert.equal(downloadDescription(movie), 'Movie from pixabay.com')
  assert.equal(
    downloadDescription({ name: 'rex.dmg', source: 'https://superlogical.com/rex.dmg' }),
    'Disk Image from superlogical.com',
  )
  assert.equal(
    downloadDescription({ ...movie, name: 'MUSIC.ZIP', source: 'blob:https://files.test/id' }),
    'Zip Archive from files.test',
  )
  assert.equal(downloadDescription({ ...movie, name: 'Lagoon.PNG' }), 'Image')
  assert.equal(downloadDescription({ ...movie, imported: true }), 'From Arc · Movie from pixabay.com')
  assert.equal(
    downloadDescription({ ...movie, arcDownload: { linked: true } }, 'Audio'),
    'From Arc · Audio from pixabay.com',
  )
  assert.equal(
    downloadDescription({ ...movie, insecure: true }),
    'Downloaded insecure file · pixabay.com',
  )
  for (const name of ['README', 'Tables.Example', 'a', 'unknown.€']) {
    assert.equal(downloadDescription({ ...movie, name }), 'Download from pixabay.com')
  }
  assert.equal(downloadDescription(movie, ''), 'Download from pixabay.com')
  for (const source of [
    'data:text/plain,sensitive',
    'file:///Users/folder',
    'blob:null/id',
    'https://user:pass@example.org/',
    'blob:https://name@example.org/',
  ]) {
    assert.equal(downloadDescription({ ...movie, source }), 'Movie')
    assert.equal(downloadDescription({ ...movie, source, insecure: true }), 'Downloaded insecure file')
  }
})

test('download actions name the file kind and never grant a file action to a history-only record', () => {
  for (const [file, kind] of [
    ['Photo.AVIF', 'Image'],
    ['Browser.dmg', 'Disk Image'],
    ['ticket.PDF', 'PDF'],
    ['clip.MOV', 'Movie'],
    ['Sound.aiff', 'Audio'],
    ['album.zip', 'Zip Archive'],
    ['album.tar.gz', 'Archive'],
    ['README', 'File'],
    ['travel.Txt', 'Txt'],
    ['travel.\u202eexe', 'File'],
  ])
    assert.equal(downloadKind(file), kind)
  assert.equal(downloadKind('registered.sample', 'Image'), 'Image')
  assert.equal(downloadKind('system-unknown.rar', ''), 'rar')
  const item = {
    id: 'id',
    profileId: 'p',
    state: 'completed' as const,
    size: 15,
    bytes: 15,
    started: 0,
    fileVersion: '1:2:3:4:5',
    source: 'https://example.test/guide',
    name: 'Guide.txt',
    path: '/Guide.txt',
  }
  const menu = downloadItems(item, true)
  assert.deepEqual(
    menu.map((a) => a.label),
    ['Open txt', 'Copy txt', 'Show in Finder', undefined, 'Hide from Arc', 'Move to Trash'],
  )
  assert.equal(menu[1].optionId, 'link')
  assert.equal(menu.at(-1)?.disabled, false)
  assert.equal(downloadItems({ ...item, fileVersion: undefined }, true).at(-1)?.disabled, true)
  assert.deepEqual(
    downloadItems({ ...item, imported: true }, true).map((a) => a.id),
    ['link', undefined, 'remove'],
  )
  assert.deepEqual(
    downloadItems({ ...item, state: 'paused' }, true).map((a) => a.id),
    ['show', undefined, 'resume', 'cancel'],
  )
  assert.deepEqual(downloadItems({ ...item, state: 'cancelled', source: 'blob:abc' }, true), [
    { label: 'Hide from Arc', id: 'remove' },
  ])
})

test('only an individual document or media transfer can be set to open when done', () => {
  for (const path of ['story.TXT', 'folder/ticket.pdf', '/portrait.JpG', 'example.mp4'])
    assert.ok(openableDownload({ path }))
  for (const path of [
    'setup.pkg',
    'Browser.dmg',
    'archive.zip',
    'audio.mp3.app',
    'test.command',
    'test.js',
    'image.png.exe',
    '',
  ])
    assert.ok(!openableDownload({ path }))
  assert.ok(!openableDownload({ imported: true, path: 'report.pdf' }))
})

test('a steep download launch stretches, turns through vertical and settles without a size jump', () => {
  const hidden = flightGeometry({ x: 983, y: 612 }, 1200, 840, true)
  // Inner diameters from the 30 Hz recording, measured independently
  // on each axis. The CSS disc has a 3.5 pt ring on each side at 48 pt.
  for (const [x, opacity, w, h, angle] of [
    [910, 0.55, 26.2, 34.1, -31.8],
    [819, 0.93, 28.4, 34.1, -24.4],
    [734.4, 1, 32.2, 36, -16.9],
    [614.3, 1, 37.9, 38.8, -8.7],
    [558.1, 1, 39.2, 39.2, -6.1],
    [410.3, 1, 32.2, 31.9, -0.4],
    [227.2, 1, 24.6, 24.6, 3.2],
    [86.4, 1, 18.4, 18.4, 3.8],
  ]) {
    const f = hidden.frame(((983 - x) / 930) * hidden.contact)
    assert.ok(Math.abs(f.opacity - opacity) < 0.025, 'opacity at ' + x)
    assert.ok(Math.abs((f.diameter * 41) / 48 - w) < 1.3, 'width at ' + x)
    assert.ok(Math.abs((f.height * 41) / 48 - h) < 1.3, 'height at ' + x)
    assert.ok(Math.abs(f.angle - angle) < 3.2, 'tilt at ' + x)
  }
  const short = flightGeometry({ x: 323, y: 537 }, 502, 592)
  for (const [x, w, h] of [
    [283.3, 30.8, 38.7],
    [255.3, 35.1, 40.8],
    [203.6, 42.8, 44.7],
    [146.5, 38.5, 38.5],
  ]) {
    const f = short.frame(((323 - x) / 290) * short.contact)
    assert.ok(Math.abs(f.diameter - w) < 2, 'width at ' + x)
    assert.ok(Math.abs(f.height - h) < 2, 'height at ' + x)
  }
  for (const flight of [hidden, short]) {
    const top = flight.frame(flight.apex)
    close(top.height, top.diameter)
    close(top.opacity, 1)
  }
  close(hidden.frame(hidden.duration).angle, 0)
  close(hidden.frame(hidden.duration).height, 21)
})

test('an insecure download never advertises a file, pause, or open-on-completion action', () => {
  const d = {
    id: 'one',
    name: 'Report.pdf',
    profileId: 'p',
    state: 'blocked' as const,
    size: 12,
    bytes: 0,
    started: 100,
    source: 'http://example.test/Report.pdf',
    path: '',
  }
  assert.equal(transferStatus(d), 'Insecure download blocked')
  assert.equal(downloadSpeed(d), undefined)
  assert.equal(runningDownload(d), true)
  assert.deepEqual(
    downloadItems(d, true).map((item) => item.id),
    ['review', 'cancel'],
  )
  assert.deepEqual(
    downloadItems(d, false).map((item) => item.label),
    ['Download insecure file…', 'Discard'],
  )
  const saved = { ...d, state: 'completed' as const, insecure: true as const, path: '/saved/Report.pdf' }
  assert.equal(transferStatus(saved), 'Downloaded insecure file')
  assert.equal(openableDownload(saved), false)
})

test('insecure download decisions cover the initiating site, final URL and intervening redirects', () => {
  const http = 'http://files.example.test:8080/doc?secret=1234'
  const https = 'https://files.example.test/doc'
  const host = 'files.example.test:8080'
  const classify = (name: string, url = http, start = http, via: string[] = []) =>
    insecureDownload(name, url, via, start, undefined)
  for (const name of [
    'Arc.dmg',
    'Guide.zip',
    'Notes.PDF',
    'Image.png.zip',
    'file',
    'Code.js',
    'test.svg',
    'Page.html',
  ]) {
    assert.equal(classify(name), host)
    assert.equal(classify(name, https), host)
    assert.equal(classify(name, https, https), undefined)
    assert.equal(classify(name, https, https, [https, http, https]), host)
    assert.equal(classify(name, 'blob:http://files.example.test:8080/key'), host)
  }
  for (const name of ['Photo.jpg', 'Clip.MP4', 'Read Me.txt', 'Mail.csv', 'Clip.webm', 'Photo.avif']) {
    assert.equal(classify(name), undefined)
    assert.equal(classify(name, http, https), host)
    assert.equal(classify(name, https, https, [http]), host)
    assert.equal(insecureDownload(name, http, [], http, 'strict'), host)
    assert.equal(insecureDownload(name, http, [], http, 'balanced'), undefined)
  }
  assert.equal(classify('Guide.zip', 'http://name:password@openwrt:8888/a?q=1', https), 'openwrt:8888')
  for (const local of ['127.1', '127.0.0.1', '[::1]', 'localhost.', 'app.localhost']) {
    const site = 'http://' + local + ':9090'
    assert.equal(classify('Local.zip', site, https), undefined)
    assert.equal(classify('Local.zip', https, site), undefined)
  }
  assert.equal(classify('Guide.zip', 'http://localhost.example/', https), 'localhost.example')
  assert.equal(classify('Guide.zip', 'http://127.1.example/', https), '127.1.example')
  assert.equal(classify('Guide.zip', 'blob:https://files.example.test/key', https), undefined)
})

test('Little Arc trims filenames in the middle and preserves composed characters', () => {
  const size = (label: string) => Array.from(new Intl.Segmenter().segment(label)).length
  assert.equal(fitDownloadName('Guide.txt', 9, size), 'Guide.txt')
  const name = 'opencode-desktop-darwin-arm64.dmg'
  assert.equal(fitDownloadName(name, 21, size), 'opencode-d…-arm64.dmg')
  assert.equal(fitDownloadName(name, 18, size), 'opencode-…rm64.dmg')
  assert.equal(fitDownloadName('🇵🇹é🧑‍🍳playlist.txt', 7, size), '🇵🇹é🧑‍🍳…txt')
  assert.equal(fitDownloadName('notes.pdf', 0, size), '…')
})
