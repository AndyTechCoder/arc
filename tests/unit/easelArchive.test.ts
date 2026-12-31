import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { imagePath, namedPictures, readCollection } from '../../src/shared/easelArchive'
import { ReviewPictures } from '../../src/ui/setup/ReviewPictures'
import { references, portableBoard } from '../../src/shared/easelExport'
import type { Easel } from '../../src/shared/types'

const frame = { x: 0.1, y: 0.2, width: 0.35, height: 0.3 }
const encoded = (data: unknown) => strToU8(JSON.stringify(data))
const json = (data: unknown) =>
  readCollection({ zip: false, name: 'Board.json', data: encoded(data) }, 'profile')
const zip = (files: Record<string, Uint8Array>) =>
  readCollection({ zip: true, name: 'Easels.zip', data: zipSync(files) }, 'default')
test('Arc viewer geometry, layer order, title and attached pictures import as editable local objects', () => {
  const objects = [
    {
      frame,
      zIndex: 4,
      content: { type: 'text', string: 'Venice', paragraphStyle: 'h2', fontFamily: 'hip' },
    },
    {
      frame,
      zIndex: 9,
      content: {
        type: 'shape',
        kind: 'arrow',
        arrow: { start: { x: 0, y: 1 }, end: { x: 1, y: 0.25 } },
        color: 'yellow',
      },
    },
    {
      frame,
      zIndex: 8,
      content: {
        type: 'webCard',
        url: 'https://example.org/map',
        title: 'Venice map',
        image: { src: 'images/boat.png', altText: 'A boat' },
      },
    },
    { frame, zIndex: 6, content: { type: 'shape', kind: 'circle' } },
    {
      frame,
      zIndex: 11,
      content: {
        type: 'link',
        source: 'https://example.com',
        image: { src: 'images/boat.png' },
        title: 'Schedule',
      },
    },
    {
      frame,
      zIndex: 13,
      content: { type: 'richText', text: 'Walk to the train station', formats: [{ type: 'bold' }] },
    },
    { frame, zIndex: 14, content: { type: 'browser', url: 'https://example.com/station' } },
  ]
  const data = zip({
    'Favorites/Venice/easel.json': encoded({ objects, palette: 'vibrant' }),
    'Favorites/Venice/images/boat.png': new Uint8Array([1, 2, 3]),
    'Favorites/Venice/index.html': strToU8('<script>bad()<\/script>'),
  })
  assert.equal(data.documents.length, 1)
  const doc = data.documents[0]
  assert.equal(doc.title, 'Venice')
  assert.equal(doc.titleFrame?.face, 'hip')
  assert.equal(doc.titleFrame?.width, 350)
  assert.equal(doc.palette, 'vibrant')
  assert.equal(doc.profileId, 'default')
  assert.equal(data.images.length, 1)
  assert.equal(data.flattened, 1)
  assert.deepEqual(doc.objects[5].embed, { type: 'browser' })
  assert.deepEqual(
    doc.objects.map((o) => o.kind),
    ['ellipse', 'image', 'arrow', 'link', 'text', 'link'],
  )
  assert.equal(doc.objects[1].source?.url, 'https://example.org/map')
  assert.equal(doc.objects[1].alt, 'A boat')
  assert.equal(doc.objects[1].href, 'picture:0')
  assert.equal(doc.objects[3].image, doc.objects[1].href)
  assert.deepEqual(doc.objects[2].points, [
    [0, 300],
    [350, 75],
  ])
  assert.equal(doc.objects[2].shade, 'yellow')
  assert.equal(doc.objects[4].text, 'Walk to the train station')
})

test('exported boards retain edits, styles, arrows and thumbnail and contain no private media or Profile IDs', () => {
  const address = 'arc-media://f4ad8571-39b3-4df7-ad5c-634bd14f1512'
  const base = { x: 20, y: 40, width: 250, height: 140, color: '#00c7f3' }
  const board: Easel = {
    type: 'easel',
    id: 'private-board',
    profileId: 'private-profile',
    title: 'Market',
    updated: 2,
    guides: false,
    palette: 'chill',
    thumbnail: 'private-image',
    titleFrame: { ...base, style: 'body', face: 'fancy' },
    objects: [
      { ...base, id: 'private-image', kind: 'image', href: address, alt: 'Lemons' },
      {
        ...base,
        id: 'a',
        kind: 'arrow',
        shade: 'pink',
        points: [
          [0, 0],
          [250, 140],
        ],
      },
      {
        ...base,
        id: 'b',
        kind: 'pen',
        shade: 'black',
        points: [
          [0, 0],
          [125, 35],
          [250, 140],
        ],
      },
      { ...base, id: 'c', kind: 'sticky', text: 'Saturday', color: '#ffe580' },
      { ...base, id: 'd', kind: 'text', text: 'List', style: 'ultra', face: 'mono' },
      {
        ...base,
        id: 'e',
        kind: 'link',
        href: 'https://example.org/market',
        text: 'Shop',
        favicon: address,
        description: 'Italian fruit',
      },
    ],
  }
  assert.deepEqual(references(board), [address])
  const data = portableBoard(board, new Map([[address, 'images/1.png']]))
  assert.doesNotMatch(JSON.stringify(data), /private-|arc-media:/)
  const restored = zip({
    'Folder/easel.json': encoded(data),
    'Folder/images/1.png': new Uint8Array([1, 2, 3]),
  }).documents[0]
  assert.equal(restored.titleFrame?.face, 'fancy')
  assert.equal(restored.titleFrame?.style, 'body')
  assert.equal(restored.guides, false)
  assert.equal(restored.palette, 'chill')
  assert.equal(restored.objects[0].alt, 'Lemons')
  assert.equal(restored.thumbnail, restored.objects[0].id)
  assert.equal(restored.objects[0].href, restored.objects.at(-1)?.favicon)
  assert.deepEqual(
    restored.objects.map((o) => o.kind),
    board.objects.map((o) => o.kind),
  )
  assert.deepEqual(restored.objects[1].points, board.objects[1].points)
  assert.deepEqual(restored.objects[2].points, board.objects[2].points)
  assert.equal(restored.objects[3].text, 'Saturday')
  assert.equal(restored.objects[4].style, 'ultra')
  assert.equal(restored.objects[4].face, 'mono')
  assert.equal(restored.objects[5].description, 'Italian fruit')
})

test('only relative pictures in the selected Easel folder qualify, independent of crafted archive names', () => {
  for (const path of [
    'images/..',
    'images/.hidden',
    'images/../a.png',
    '../images/photo.png',
    '/images/a.png',
    'images/one\\two.png',
    'https://example.org/a.png',
    'arc-media://anything',
    'images/%2e%2e%2Fsomefile',
    'images/C:test',
  ]) {
    assert.equal(imagePath(path), undefined, path)
  }
  const data = {
    objects: [
      { frame, content: { type: 'image', src: 'images/photo.png', altText: 'Photo' } },
      { frame, content: { type: 'image', src: '../images/photo.png', altText: 'Bad' } },
      { frame, content: { type: 'link', source: 'file:///etc/passwd' } },
      { frame, content: { type: 'link', source: 'https://user:password@example.org/' } },
      { frame, content: { type: 'image', src: 'arc-media://123', altText: 'Not a local file' } },
      {
        frame,
        content: { type: 'image', src: 'https://example.com/third-party.png', altText: 'Remote' },
      },
    ],
  }
  assert.deepEqual([...namedPictures(data)], ['images/photo.png'])
  const imported = zip({
    'A/easel.json': encoded(data),
    '../images/photo.png': new Uint8Array([1]),
    'B/images/photo.png': new Uint8Array([2]),
  })
  assert.equal(imported.images.length, 0)
  assert.equal(imported.skipped, 2)
  assert.equal(imported.missing, 4)
  for (const o of imported.documents[0].objects) assert.equal(o.href, undefined)
  assert.throws(() => zip({ '../easel.json': encoded(data) }), /No readable/)
  assert.throws(() => zip({ 'a/easel.json': new Uint8Array(8_000_001) }), /too large/)
})

test('older Arc Rebuilt object arrays remain editable, and embedded HTML is never imported', () => {
  const data = json({
    title: 'Legacy',
    objects: [
      {
        x: 10,
        y: 8,
        width: 125,
        height: 32,
        kind: 'text',
        text: 'Look',
        color: '#272733',
        fontSize: 12,
      },
    ],
  })
  assert.equal(data.documents[0].objects[0].fontSize, 12)
  assert.throws(() => json({ objects: [{ frame, content: { type: 'unknown' } }] }), /No readable/)
  assert.throws(() => zip({ 'index.html': strToU8('<div>Test</div>') }), /No readable/)
})

test('browser, video and unsupported players retain addresses and sizes through two exports', () => {
  const size = { width: 1920, height: 1080 }
  const objects = [
    { type: 'browser', url: 'https://example.net/map', title: 'Map' },
    {
      type: 'link',
      source: 'https://example.net/article',
      title: 'History',
      video: { url: 'https://youtu.be/AbC1234-_5z?t=2m30s', size },
    },
    {
      type: 'link',
      source: 'https://example.net/weather',
      video: { url: 'https://example.net/stream', size: { width: -100, height: 2 } },
    },
    { type: 'link', source: 'https://example.net', video: { url: 'file:///var/boards/demo.mov' } },
    { type: 'browser', url: 'arc://settings' },
  ].map((content, zIndex) => ({ frame, zIndex, content }))
  const result = json({ objects })
  assert.equal(result.flattened, 2)
  let board = result.documents[0]
  for (let i = 0; i < 3; i++) {
    assert.equal(board.objects.length, 4)
    const [browser, player, live, invalid] = board.objects
    assert.deepEqual(browser.embed, { type: 'browser' })
    assert.equal(browser.href, 'https://example.net/map')
    assert.deepEqual(player.embed, { type: 'video', url: 'https://youtu.be/AbC1234-_5z?t=2m30s', size })
    assert.equal(player.href, 'https://example.net/article')
    assert.deepEqual(live.embed, { type: 'video', url: 'https://example.net/stream', size: undefined })
    assert.equal(invalid.embed, undefined)
    board = json(portableBoard(board, new Map())).documents[0]
  }
})

test('ZIP recovery prefers intact boards, uses the inert viewer data and keeps picture paths local to each board', () => {
  const image = { frame, content: { type: 'image', src: 'images/local.png' } }
  const page = (name: string) =>
    strToU8(
      '<!doctype html><script id="easel-data" type="application/json">' +
        JSON.stringify({ title: name, objects: [image] }) +
        '</script><script src="unused.js"></script>',
    )
  const result = zip({
    'index.html': strToU8('Collection'),
    'A/easel.json': encoded({ title: 'Original', objects: [] }),
    'A/index.html': page('Outdated'),
    'B/easel.json': strToU8('{"objects":'),
    'B/index.html': page('Recovered'),
    'B/images/local.png': new Uint8Array([5]),
    'C/index.html': page('Viewer only'),
    'C/images/local.png': new Uint8Array([9]),
    'D/other.html': page('Unused'),
    '../index.html': page('No'),
  })
  assert.deepEqual(
    result.documents.map((d) => d.title),
    ['Original', 'Recovered', 'Viewer only'],
  )
  assert.deepEqual(
    result.recovered,
    result.documents.slice(1).map((d) => d.id),
  )
  assert.deepEqual(
    result.documents.slice(1).map((d) => d.objects[0].href),
    ['picture:0', 'picture:1'],
  )
  assert.deepEqual(
    result.images.map((b) => b[0]),
    [5, 9],
  )
  assert.equal(result.skipped, 0)
})

test('viewer recovery needs exactly one Arc JSON data block and never treats executable scripts as boards', () => {
  const obj = '{"title":"Test","objects":[]}'
  const element = '<script id="easel-data" type="application/json">' + obj + '</script>'
  const reordered = "<script type='application/json'\n id = 'easel-data'>" + obj + '</script>'
  assert.equal(zip({ 'Board/index.html': strToU8(reordered) }).documents[0].title, 'Test')
  for (const markup of [
    obj,
    element + element,
    reordered + element,
    reordered.replace('<script ', '<script src="remote" '),
    element.replace('application/json', 'text/javascript'),
    element.replace('easel-data', 'data'),
    element.replace('</script>', ''),
    element.replace(obj, '{"title":"Test"}'),
    element.replace(obj, 'throw Error("Not JSON")'),
  ])
    assert.throws(() => zip({ 'Board/index.html': strToU8(markup) }), /No readable Easels/)
  assert.throws(
    () => zip({ 'A/index.html': strToU8(element), 'A/INDEX.HTML': strToU8(element) }),
    /Duplicate/,
  )
})

test('export gallery rows restore dates and sharing only for unambiguous sibling boards', () => {
  const row = (folder: string) =>
    '<li data-created="1546300800.5" data-edited="1700000000000" data-shared="true"><a class="row" href="' +
    folder +
    '/index.html">Board</a></li>'
  const result = zip({
    'My export/index.html': strToU8(
      '<ul>' +
        [
          row('Winter%20trip'),
          row('With%20dates'),
          row('Duplicate'),
          row('Duplicate'),
          row('..%2FOther'),
        ].join('') +
        '</ul>',
    ),
    'My export/Winter trip/easel.json': encoded({ title: 'January', objects: [] }),
    'My export/With dates/easel.json': encoded({
      title: 'My plan',
      objects: [],
      updated: 1600000000000,
      shared: false,
    }),
    'My export/Duplicate/easel.json': encoded({ title: 'Duplicate', objects: [] }),
    'Other/easel.json': encoded({ title: 'No matching metadata', objects: [] }),
  })
  const [first, second, third, fourth] = result.documents
  assert.equal(first.created, 1546300800500)
  assert.equal(first.updated, 1700000000000)
  assert.equal(first.wasShared, true)
  assert.equal(second.updated, 1600000000000)
  assert.equal(second.wasShared, undefined)
  assert.equal(third.created, undefined)
  assert.equal(fourth.wasShared, undefined)
})

test('Easel gallery and pictures survive Finder changing Unicode spelling within one folder', () => {
  const gallery = strToU8(
    '<ul><li data-created="1546300800" data-shared="true"><a class="row" href="Caf%C3%A9/index.html">Trip</a></li></ul>',
  )
  const board = 'Café'.normalize('NFD')
  const object = (src: string) => ({ frame, content: { type: 'image', src } })
  const picture = 'images/Curaçao 雲.png'
  const encodedName = 'images/' + encodeURIComponent('Curaçao 雲.png')
  const result = zip({
    'Notes/index.html': gallery,
    ['Notes/' + board + '/easel.json']: encoded({
      title: 'Cake',
      objects: [object(picture), object(encodedName), object(picture.normalize('NFD'))],
    }),
    ['Notes/' + board + '/' + picture.normalize('NFD')]: new Uint8Array([19]),
    ['Other/' + board + '/easel.json']: encoded({ title: 'Postcard', objects: [object(picture)] }),
    ['Other/' + board + '/' + picture]: new Uint8Array([20]),
  })
  assert.equal(result.documents[0].wasShared, true)
  assert.equal(result.documents[0].created, 1546300800000)
  assert.equal(result.documents[1].wasShared, undefined)
  assert.equal(result.missing, 0)
  assert.deepEqual(
    result.documents[0].objects.map((o) => o.href),
    ['picture:0', 'picture:0', 'picture:0'],
  )
  assert.deepEqual(
    result.documents[1].objects.map((o) => o.href),
    ['picture:1'],
  )
  assert.deepEqual(
    result.images.map((b) => b[0]),
    [19, 20],
  )
})

test('Easel lookup rejects ambiguous Unicode names, compatibility lookalikes and encoded path elements', () => {
  const row = (folder: string) =>
    '<li data-created="1546300800" data-shared="true"><a class="row" href="' +
    folder +
    '/index.html">Board</a></li>'
  const composed = 'Café',
    decomposed = composed.normalize('NFD')
  const image = 'images/résumé.png'
  const board = encoded({ title: 'Trip', objects: [{ frame, content: { type: 'image', src: image } }] })
  const result = zip({
    'Gallery/index.html': strToU8('<ul>' + row(composed) + '</ul>'),
    ['Gallery/' + composed + '/easel.json']: board,
    ['Gallery/' + decomposed + '/easel.json']: board,
    ['Gallery/' + composed + '/' + image]: new Uint8Array([1]),
    ['Gallery/' + composed + '/' + image.normalize('NFD')]: new Uint8Array([2]),
    ['Gallery/' + decomposed + '/images/Ｒésumé.png']: new Uint8Array([3]),
    'Other/index.html': strToU8('<ul>' + row(composed) + row(decomposed) + '</ul>'),
    ['Other/' + composed + '/easel.json']: board,
  })
  assert.equal(result.documents.length, 3)
  for (const d of result.documents) {
    assert.equal(d.created, undefined)
    assert.equal(d.wasShared, undefined)
    assert.equal(d.objects[0].href, undefined)
  }
  assert.equal(result.missing, 3)
  assert.deepEqual(result.images, [])
  for (const base of [
    '%2fother',
    '%5cname',
    '%252ename',
    '%00name',
    '%2ehidden',
    '%2e%2e',
    '%3a',
    '%ZZ',
    '%EF%BC%8F%2F',
    '%80',
    '%E0%A4%A',
  ]) {
    assert.equal(imagePath('images/' + base), undefined, base)
  }
  assert.equal(imagePath('im%61ges/icon.png'), undefined)
})

const picturePage = (title: string, contents: string, repeated = false) => {
  const board = {
    title,
    objects: ['images/Caf%C3%A9.png', 'images/Café.png'].map((src) => ({
      frame,
      content: { type: 'image', src },
    })),
  }
  const block = '<script id="easel-pictures" type="application/json">' + contents + '</script>'
  return strToU8(
    '<script id="easel-data" type="application/json">' +
      JSON.stringify(board) +
      '</script>' +
      block +
      (repeated ? block : '') +
      '<script>throw Error("do not run")</script>',
  )
}
const inlinePicture = (last: number) =>
  JSON.stringify({
    ['images/Café.png'.normalize('NFD')]: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, last]).toString(
      'base64',
    ),
  })
test('zipped web page exports keep their own pictures when boards share filenames and directories', () => {
  const owned = picturePage('Blue', inlinePicture(11))
  const result = zip({
    'Trip/index.html': owned,
    'Trip/images/Café.png': new Uint8Array([99]),
    'Trip/Second.htm': picturePage('Green', inlinePicture(15)),
    'Trip/Second.htm/easel.json': encoded({
      title: 'Original',
      objects: [{ frame, content: { type: 'image', src: 'images/Café.png' } }],
    }),
    'Trip/Second.htm/images/Café.png': new Uint8Array([25]),
    'First trip.html': picturePage('Orange', inlinePicture(20)),
    'Trip/Misc.html': strToU8('<title>Help</title>'),
    'Trip/.Hidden.html': owned,
    '.Hidden/Page.html': owned,
    'Other/index.html': picturePage('Stale', inlinePicture(66)),
    'Other/easel.json': encoded({ title: 'Current', objects: [] }),
  })
  assert.equal(result.skipped, 0)
  assert.equal(result.missing, 0)
  assert.equal(result.documents.length, 5)
  assert.equal(result.recovered?.length, 3)
  assert.equal(result.images.length, 4)
  for (const [title, byte] of Object.entries({ Blue: 11, Green: 15, Orange: 20, Original: 25 })) {
    const doc = result.documents.find((d) => d.title === title)!
    assert.equal(doc.objects.length, title === 'Original' ? 1 : 2)
    for (const o of doc.objects) assert.equal(result.images[Number(o.href?.split(':')[1])].at(-1), byte)
  }
})
test('damaged, ambiguous or incomplete picture maps never use adjacent images', () => {
  const good = inlinePicture(12)
  const pages = [
    '{}',
    '{not json}',
    '[]',
    good.replace('iVBOR', 'xVBOR'),
    good.slice(0, -2) + '#$"}',
    good,
    JSON.stringify({
      ...JSON.parse(good),
      'images/Café.png': JSON.parse(good)['images/Café.png'.normalize('NFD')],
    }),
  ]
  for (const [i, raw] of pages.entries()) {
    const result = zip({
      'One/index.html': picturePage('Damaged', raw, i === 5),
      'One/images/Café.png': new Uint8Array([22]),
    })
    assert.equal(result.missing, 2, 'damaged block ' + i)
    assert.equal(result.images.length, 0)
  }
})

test('a bundled PNG can make a ZIP viewer larger than the JSON limit', () => {
  const size = 6_100_000
  const png = Buffer.alloc(size)
  png.set([137, 80, 78, 71, 13, 10, 26, 10])
  const result = zip({
    'Large.html': picturePage('Trip', JSON.stringify({ 'images/Café.png': png.toString('base64') })),
  })
  assert.equal(result.images.length, 1)
  assert.equal(result.images[0].byteLength, size)
  assert.equal(result.missing, 0)
})

test('only selected Easel pictures are converted, reused across edits and bounded as a group', async () => {
  const calls: number[] = []
  const cache = new ReviewPictures(
    [0, 1, 2, 3].map((i) => new Uint8Array([i])),
    async (b) => {
      calls.push(b[0])
      if (b[0] === 3) throw Error('Unreadable')
      return new Uint8Array([b[0] + 10])
    },
    2,
  )
  const { signal } = new AbortController()
  const progress: number[] = []
  const read = (...keys: number[]) => cache.prepare(new Set(keys), signal, (n) => progress.push(n))
  assert.deepEqual(await read(), [null, null, null, null])
  assert.deepEqual(await read(0, 0, 3), [new Uint8Array([10]), null, null, null])
  assert.deepEqual(calls, [0, 3])
  assert.deepEqual(await read(3, 0, 1), [new Uint8Array([10]), new Uint8Array([11]), null, null])
  assert.deepEqual(calls, [0, 3, 1])
  assert.deepEqual(progress, [1, 2, 3])
  assert.equal(await read(2, 1, 0), 'oversize')
  assert.deepEqual(await read(2, 1), [null, new Uint8Array([11]), new Uint8Array([12]), null])
  assert.deepEqual(calls, [0, 3, 1, 2, 2])
  assert.deepEqual(await read(0), [new Uint8Array([10]), null, null, null])
  assert.deepEqual(calls, [0, 3, 1, 2, 2, 0])
})

test('cancelled Easel conversions never update a newer picture selection', async () => {
  const calls: number[] = []
  const previous = new AbortController()
  const cache = new ReviewPictures(
    [1, 2].map((i) => new Uint8Array([i])),
    async (b) => {
      calls.push(b[0])
      if (b[0] === 1) previous.abort()
      return b
    },
  )
  const first = cache.prepare(new Set([0, 1]), previous.signal, () => {})
  const latest = cache.prepare(new Set([1]), new AbortController().signal, () => {})
  assert.equal(await first, undefined)
  assert.deepEqual(await latest, [null, new Uint8Array([2])])
  assert.deepEqual(calls, [1, 2])
  const active = await cache.prepare(new Set([0, 1]), new AbortController().signal, () => {})
  assert.deepEqual(active, [new Uint8Array([1]), new Uint8Array([2])])
  assert.deepEqual(calls, [1, 2, 1])
})
