import { tsImport } from 'tsx/esm/api'
import { Resvg } from '@resvg/resvg-js'
import { PNG } from 'pngjs'
import { writeFile } from 'node:fs/promises'

// Draw the Dock and Settings pictures from the same paths in 128 units.
// The previews sit flush. Only the Dock versions cast a shadow on the desktop.
const tile =
  'M41 12H87C107.5 12 116 20.5 116 41V87C116 107.5 107.5 116 87 116H41C20.5 116 12 107.5 12 87V41C12 20.5 20.5 12 41 12Z'
const arch = 'M40.47 86.9L62.32 40.95L84.15 86.9'
const bowl = 'M35.01 60.16C39.52 70.2 50.41 77.33 62.13 77.09C76.63 76.8 89.58 65.81 93.07 50.97'
const outline = arch + bowl
const line = (path, color, width = 16, attrs = '') =>
  `<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${attrs}/>`
const mark = (color, width, attrs) => line(outline, color, width, attrs)
const paint = (color, attrs = '') => `<path d="${tile}" fill="${color}" ${attrs}/>`
const gradient = (id, from, to, attrs = '') =>
  `<linearGradient id="${id}" ${attrs}><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`
function pool(x, y, r, color, opacity = 1) {
  const id = 'g' + x + '-' + y
  return (
    `<defs><radialGradient id="${id}" cx="${x}" cy="${y}" r="${r}" gradientUnits="userSpaceOnUse"><stop stop-color="${color}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>` +
    paint('url(#' + id + ')', 'opacity="' + opacity + '"')
  )
}

function ribbon([leg, foot, middle, left, right, tail]) {
  // Darken the two intersections separately. Cut along the sides of the legs,
  // not at a fixed x, so the colour boundaries stay aligned at high scales.
  return (
    line(arch, leg) +
    line(arch, foot, 16, 'clip-path="url(#base)"') +
    line(bowl, middle) +
    line(bowl, left, 16, 'clip-path="url(#left)"') +
    line(bowl, right, 16, 'clip-path="url(#right)"') +
    line(bowl, tail, 16, 'clip-path="url(#tip)"')
  )
}

function hollow(outer, inner, color, attrs = '') {
  // The legs weave under the left end and over the right. A single mask
  // over the whole silhouette would fill both crossings.
  const id = 'h' + Math.round(inner * 100)
  const cut = (suffix, path, overpass) => {
    const name = id + suffix
    const mask =
      '<rect width="128" height="128" fill="white"/>' +
      line(path, 'black', inner) +
      line(overpass, 'black', outer - 0.8)
    return (
      `<defs><mask id="${name}" maskUnits="userSpaceOnUse" x="0" y="0" width="128" height="128">${mask}</mask></defs>` +
      line(path, color, outer, 'mask="url(#' + name + ')"')
    )
  }
  return (
    '<g ' +
    attrs +
    '>' +
    cut('a', arch, 'M35 60.2Q41.4 73.8 55 76') +
    cut('b', bowl, 'M62.32 40.95L84.15 86.9') +
    '</g>'
  )
}
const vertical = 'x2="0" y2="1"'
const original =
  mark('#e8e8e8', 24.85) +
  mark('white', 23.5) +
  ribbon(['#ff6479', '#1a007e', '#1943cd', '#0329bf', '#ee4b60', '#ff9397'])
// Early Birds fades the ribbons into the paper. Keep the two outlines
// visible below the fade and use a dashed seam for the hidden ribbon.
function earlyBirds() {
  const sunrise = 'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="55.5" y2="90.2"'
  const ribbonEdge = 'url(#sky)'
  const left = 'M35.01 60.16C39.52 70.2 50.41 77.33 62.13 77.09C66 77 70 76.3 74 74.4'
  const right = 'M62.32 40.95L84.15 86.9'
  function band(path, fill) {
    const ink = 'url(#' + fill + ')'
    return line(path, ink, 16) + line(path, 'url(#trace)', 17.35) + line(path, ink, 14.35)
  }
  return (
    '<defs>' +
    gradient(
      'dawn',
      '#fd304b',
      '#f5f4e3',
      'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="56.5" y2="89.5"',
    ) +
    gradient('day', '#003bff', '#f5f4e3', sunrise) +
    gradient('peach', '#ff7275', '#f5f4e3', sunrise) +
    gradient('paper', '#ffffff', '#f6f4e6', sunrise) +
    gradient(
      'sky',
      '#003dff',
      '#00b5fe',
      'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="48" y2="88"',
    ) +
    gradient(
      'seam',
      '#841c60',
      '#00aefc',
      'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="62" y2="83"',
    ) +
    '<clipPath id="under"><path d="M25 67L58 80V100H25Z"/></clipPath>' +
    '<clipPath id="warm"><path d="M66 31H105V92H87Z"/></clipPath>' +
    '<clipPath id="over"><rect x="62" y="52" width="32" height="46"/></clipPath>' +
    '<linearGradient id="trace" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="53" y2="84">' +
    '<stop stop-color="#003bff" stop-opacity="0"/><stop offset=".35" stop-color="#006cfb" stop-opacity=".55"/><stop offset="1" stop-color="#00b5fe"/></linearGradient>' +
    '<linearGradient id="rim" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="51" y2="76">' +
    '<stop stop-color="#c5deeb"/><stop offset="1" stop-color="#00b5fe"/></linearGradient>' +
    '</defs>' +
    paint('#f5f4e3') +
    mark('#817766', 21.8, 'filter="url(#shadow)" opacity=".34" transform="translate(0 -4)"') +
    mark('url(#rim)', 23.7) +
    mark('url(#paper)', 21.1) +
    band(arch, 'dawn') +
    line(arch, '#f5f4e3', 14.35, 'clip-path="url(#under)"') +
    line(left, '#574b80', 14.3, 'filter="url(#shadow)" opacity=".36" transform="translate(0 1.5)"') +
    band(bowl, 'day') +
    '<g clip-path="url(#warm)">' +
    band(bowl, 'peach') +
    '</g>' +
    '<g clip-path="url(#over)">' +
    band(right, 'dawn') +
    '</g>' +
    line(
      'M37.7 73.8L44.3 60M57.5 68.5L51.2 82.4',
      ribbonEdge,
      1.35,
      'stroke-dasharray="1.85 2.75" opacity=".87"',
    ) +
    line(
      'M66.8 68.1Q74.4 66.4 80.7 59.2M74.3 82.5Q81.7 80.6 87.6 74.4',
      'url(#seam)',
      1.4,
      'stroke-dasharray="1.85 2.75" opacity=".62"',
    )
  )
}
const designs = [
  () => paint('white') + original,
  () =>
    paint('url(#pink)') +
    pool(34, 84, 36, '#b08dfa', 0.56) +
    pool(72, 43, 46, '#ffc5cd', 0.5) +
    mark('#cf4379', 22, 'filter="url(#shadow)" opacity=".43"') +
    mark('#fff1f4', 24.8) +
    '<g transform="translate(0 -2)" filter="url(#soft)">' +
    ribbon(['url(#candy)', '#5941d1', 'url(#violet)', '#4f32fd', '#ff736e', '#ff5893']) +
    '</g>' +
    pool(71, 40, 28, '#ffebce', 0.34) +
    pool(81, 82, 19, '#ffa587', 0.4),
  () =>
    paint('url(#foil)') +
    pool(98, 36, 70, '#ffd1cf') +
    pool(97, 68, 41, '#99fecf') +
    pool(66, 20, 50, '#e5ebff') +
    pool(26, 65, 60, '#ebfbeb') +
    pool(39, 101, 43, '#82b4ff') +
    pool(69, 103, 46, '#54ddcb') +
    `<path d="${tile}" transform="translate(5.1 5.1) scale(.921)" fill="none" stroke="url(#ink)" stroke-width="3.1"/>` +
    hollow(18.5, 11.5, 'url(#ink)', 'transform="translate(1.2 1.1) scale(.98)"'),
  () =>
    paint('url(#night)') +
    pool(39, 122, 82, '#9106a5', 0.83) +
    pool(99, 112, 55, '#4f024a', 0.92) +
    hollow(20.2, 11, '#ff0082') +
    hollow(17.9, 13.1, 'white') +
    pool(94, 48, 11, '#ffbcf5', 0.5) +
    pool(38, 94, 10, '#ffc6f7', 0.64),
  () =>
    paint('#f8f7f2') +
    pool(52, 55, 39, '#9271fd') +
    pool(38, 57, 46, '#fe7ce1', 0.42) +
    pool(90, 79, 50, '#ff984a') +
    hollow(19, 11, '#29121c', 'filter="url(#soft)" transform="translate(-4.5 -4.5) scale(1.07)"'),
  () =>
    paint('#fae5ac') +
    mark('#eed399', 25.6) +
    mark('white', 23.8) +
    ribbon(['url(#blue)', 'url(#berry)', '#ffb201', '#ff7a01', '#4188ef', 'url(#mint)']),
  () =>
    paint('#12004a') +
    mark('#250883', 23) +
    line(arch, 'url(#sunset)') +
    line(bowl, 'url(#rose)') +
    line('M62.32 40.95L84.15 86.9', 'url(#magenta)'),
  () =>
    paint('#ff6479') +
    mark('#4d1321', 23.7, 'filter="url(#shadow)" opacity=".27" transform="translate(0 1)"') +
    mark('white', 23.5) +
    ribbon(['#3c6ffe', '#2804b0', '#1943cd', '#0329bf', '#3363f3', '#3102c7']),
  earlyBirds,
]

function svg(i, surface) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <defs>
      <filter id="shadow" x="-40%" y="-40%" width="180%" height="190%">
        <feGaussianBlur stdDeviation="2.4"/><feOffset dy="2.3"/>
      </filter>
      <filter id="soft" filterUnits="userSpaceOnUse" x="0" y="0" width="128" height="128"><feGaussianBlur stdDeviation=".63"/></filter>
      <clipPath id="base"><path d="M25 59L61 77L52 101H25Z"/></clipPath>
      <clipPath id="left"><path d="M54.99 37.5L69.4 44.3L44 98.2L29.6 91.4Z"/></clipPath>
      <clipPath id="right"><path d="M55 44.3L69.4 37.5L97.9 97.5L83.5 104.3Z"/></clipPath>
      <clipPath id="tip"><path d="M69.4 37.5H110V98H98Z"/></clipPath>
      ${gradient('pink', '#f1d2da', '#e9c5d2', vertical)}
      ${gradient('candy', '#ff7ca3', '#ff917e', 'x2=".85" y2=".2"')}
      ${gradient('violet', '#4d54ff', '#fe59d9', 'x2=".75" y2=".12"')}
      ${gradient('foil', '#95d4be', '#da9fc7', 'x2=".8" y2=".93"')}
      ${gradient('ink', '#616161', '#020202', 'x2=".83" y2=".56"')}
      ${gradient('night', '#070347', '#341256', vertical)}
      ${gradient('blue', '#526ef2', '#263de7', vertical)}
      ${gradient('berry', '#9e2487', '#ff4181')}
      ${gradient('mint', '#00cf76', '#06e9bf', 'x1=".92" x2="1" y2=".25"')}
      ${gradient('rose', '#f01756', '#8915e5')}
      ${gradient('sunset', '#ac179b', '#ffbb7e', vertical)}
      ${gradient('magenta', '#ab179b', '#d215ac', vertical)}
    </defs>
    ${surface === 'mark' ? '' : surface === 'dock' ? paint('#000', 'opacity=".18" filter="url(#shadow)"') : ''}
    ${surface === 'dim' ? paint('#a3a5af') : ''}
    ${surface === 'mark' || surface === 'dim' ? mark('#000', 24, 'opacity=".3" filter="url(#shadow)"') + original : designs[i]()}
  </svg>`
}

// Refract the light across the ridges in the glass. Leave alpha (and
// therefore the silhouette and shadow of the Dock icon) untouched.
function fluted(bytes) {
  const picture = PNG.sync.read(bytes)
  const { width, data } = picture
  const original = Buffer.from(data)
  const scale = width / 128
  for (let x = 0; x < width; x++) {
    const phase = ((x + 0.5) / scale / 3.48) % 1
    const offset = Math.round(scale * (5 * phase - 2.5))
    const amount = phase < 0.33 ? 0.35 : -0.13 * Math.sin((Math.PI * (phase - 0.23)) / 0.77)
    for (let y = 0; y < width; y++) {
      const p = (width * y + x) * 4
      const q = p + offset * 4
      if (data[p + 3] < 240) continue
      for (let c = 0; c < 3; c++) {
        const value = original[(original[q + 3] > 240 ? q : p) + c]
        data[p + c] = Math.round(value + (amount > 0 ? 255 - value : value) * amount)
      }
    }
  }
  return PNG.sync.write(picture)
}
function image(i, size, surface = 'dock') {
  const bytes = new Resvg(svg(i, surface), { fitTo: { mode: 'width', value: size } }).render().asPng()
  return i === 4 ? fluted(bytes) : bytes
}
function record(code, bytes) {
  const buffer = Buffer.alloc(8)
  buffer.write(code, 0, 'ascii')
  buffer.writeUInt32BE(bytes.length + 8, 4)
  return Buffer.concat([buffer, bytes])
}
// The same mask used in a Space tile, rasterized at 2x for native menus.
// All artwork comes from the renderer's finite set of known symbols.
async function menuSymbols() {
  const { glyphImage } = await tsImport('../src/ui/common/SymbolMark.tsx', import.meta.url)
  const { sidebarSymbols } = await tsImport('../src/shared/symbols.ts', import.meta.url)
  const images = {}
  for (const name of sidebarSymbols) {
    const svg = decodeURIComponent(glyphImage(name).split(',')[1])
    images[name] = new Resvg(svg, { fitTo: { mode: 'width', value: 32 } })
      .render()
      .asPng()
      .toString('base64')
  }
  await writeFile('dist/menu-symbols.json', JSON.stringify(images))
}

// Document types visible to a download manager. The browser only needs
// these fallbacks when there is no installed CoreTypes image to draw.
async function documentIcons() {
  const designs = {
    GenericDocumentIcon: '',
    GenericTextDocumentIcon: line('M10 15h12 M10 18h12 M10 21h12 M10 24h7', '#8192a8', 1.45),
    GenericPictureIcon:
      '<rect x="8" y="12" width="16" height="13" rx="2.5" fill="#6ab1ef"/>' +
      '<circle cx="19.5" cy="15.5" r="1.75" fill="#fff"/>' +
      '<path d="M8 21l5-5 5 5 3-3 3 3v1.5Q24 25 21.5 25h-11Q8 25 8 22.5Z" fill="#308078"/>',
    PDFDocumentIcon:
      '<rect x="3" y="13" width="25" height="12" rx="3" fill="#dc3943"/>' +
      line(
        'M7.5 22v-6h2a1.8 1.8 0 0 1 0 3.6h-2 M14 16h1.4c3.6 0 3.6 6 0 6H14Z M21 22v-6h3.2 M21 19h2.5',
        '#fff',
        1.45,
      ),
    GenericMovieIcon:
      '<circle cx="16" cy="18.5" r="7" fill="#735cc6"/><path d="M14 15v7l6-3.5Z" fill="#fff"/>',
    GenericAudioIcon:
      '<path fill="#d84f75" d="M13 14l9-2v10a3 2.5 0 1 1-2-2.4v-4l-5 1.1V24a3 2.5 0 1 1-2-2.4Z"/>',
  }
  await Promise.all(
    Object.entries(designs).map(([name, body]) => {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">' +
        '<defs>' +
        gradient('paper', '#fff', '#e8eef5', 'x2="0" y2="100%"') +
        '</defs>' +
        '<path d="M8 2h11l7 7v18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3Z" fill="url(#paper)" stroke="#a3afbf" stroke-linejoin="round"/>' +
        '<path d="M18.5 2v5a2.5 2.5 0 0 0 2.5 2.5h5Z" fill="#bdcada"/>' +
        body +
        '</svg>'
      return writeFile('dist/file-' + name + '.png', new Resvg(svg).render().asPng())
    }),
  )
}

export async function buildIcons() {
  const { appIcons } = await tsImport('../src/shared/appIcons.ts', import.meta.url)
  if (appIcons.length !== designs.length)
    throw Error('Each app icon needs matching Dock and Settings artwork.')
  const sizes = { ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 }
  const cache = new Map(Object.values(sizes).map((size) => [size, image(0, size)]))
  const chunks = Object.entries(sizes).map(([code, size]) => record(code, cache.get(size)))
  await Promise.all([
    menuSymbols(),
    documentIcons(),
    writeFile('dist/icon.icns', record('icns', Buffer.concat(chunks))),
    writeFile('dist/icon.png', cache.get(512)),
    writeFile('dist/icon-sheet.png', image(0, 256, 'dim')),
    writeFile('dist/icon-mark.png', image(0, 256, 'mark')),
    ...designs.map((_, i) => writeFile('dist/choice-' + i + '.png', image(i, 256, 'preview'))),
    ...designs.slice(1).map((_, i) => writeFile('dist/icon-' + (i + 1) + '.png', image(i + 1, 512))),
  ])
  return designs.length
}
