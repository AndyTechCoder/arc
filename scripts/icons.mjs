import { Resvg } from '@resvg/resvg-js'
import { writeFile } from 'node:fs/promises'

// Original vector construction in a 256-point coordinate space. Rendering all
// resolutions from paths keeps the outer keyline crisp at small Dock sizes.
const palettes = [
  ['#fff', '#fdfdfd', '#ff6576', '#ff9294', '#193fcd', '#180882', '#e7485a'],
  ['#ffddf5', '#ff9ec9', '#ff4184', '#ff69b3', '#4be3e1', '#6c44cd', '#ff3879'],
  ['#bdfeff', '#c09ef4', '#9c6bff', '#e582d9', '#49ccfe', '#5762bb', '#b37be6'],
  ['#251f49', '#090826', '#fc398d', '#ffac6f', '#15d6f2', '#0272ff', '#b955ec'],
  ['#e7fcff', '#90afcf', '#fff', '#dbe9fe', '#bfd7f9', '#566e9c', '#cfdeee'],
  ['#faf3d7', '#efd19c', '#ee3b31', '#ee6542', '#2660a5', '#0b315a', '#d62d30'],
  ['#fff2b9', '#ffb653', '#e45389', '#ff9163', '#0c97ed', '#533cce', '#bf50b4'],
]
function svg(i, surface = 'tile') {
  const [top, bottom, leg, end, curve, foot, cross] = palettes[i]
  const blur = i === 3 ? '#59e8ff' : '#0c0c10'
  const trim = i === 3 ? '#1a1557' : i === 5 ? '#fffbec' : 'white'
  const arch = 'M81.5 173.5 L124.6 82.3 L167.8 173.5'
  const smile = 'M70.5 120.2 C83.6 149.3 113.7 161.5 143.9 149.3 C164.5 141 181.3 125.6 185.6 102.1'
  const garnish =
    i === 5
      ? Array.from(
          { length: 12 },
          (_, k) =>
            '<path d="M22 ' +
            (36 + k * 17) +
            'h208" stroke="#5276a7" stroke-width=".65" opacity=".36"/>',
        ).join('') + '<path d="M62 22v208" stroke="#e55e59"/>'
      : i === 4
        ? Array.from(
            { length: 26 },
            (_, k) =>
              '<path d="M' + (25 + k * 8) + ' 24v208" stroke="white" stroke-width="2.5" opacity=".25"/>',
          ).join('')
        : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2=".46" y2="1">
      <stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/>
    </linearGradient>
    <clipPath id="foot"><path d="M40 115L116 145L116 200L40 200Z"/></clipPath>
    <clipPath id="shade"><path d="M99 97L128.1 111L90 191L61 178Z"/></clipPath>
    <clipPath id="coral"><path d="M90 80L143 80L198 197L145 197Z"/></clipPath>
    <clipPath id="right"><path d="M142 80L215 80L215 197L197 197Z"/></clipPath>
    <filter id="shadow" x="-40%" y="-40%" width="180%" height="190%">
      <feGaussianBlur stdDeviation="4.8"/><feOffset dy="4.5"/>
    </filter>
    <path id="tilePath" d="M79 25H177C211 25 231 43 231 78V177Q231 230 178 230H78Q25 230 25 177V78Q25 25 79 25Z"/>
    <clipPath id="cutout"><use href="#tilePath"/></clipPath>
    <g id="mount"><path d="${arch}"/><path d="${smile}"/></g>
  </defs>
  ${
    surface === 'mark'
      ? ''
      : `<use href="#tilePath" fill="#000" opacity=".17" filter="url(#shadow)"/>
  <use href="#tilePath" fill="${surface === 'dim' ? '#a3a5af' : 'url(#tile)'}" stroke="#ffffff" stroke-opacity=".5" stroke-width=".6"/>`
  }
  <g clip-path="url(#cutout)">${garnish}</g>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <use href="#mount" stroke-width="47" stroke="${blur}" opacity=".31" filter="url(#shadow)"/>
    <use href="#mount" stroke-width="46.6" stroke="${trim}"/>
    <path d="${arch}" stroke="${leg}" stroke-width="31.8"/>
    <path d="${arch}" stroke="${foot}" stroke-width="31.8" clip-path="url(#foot)"/>
    <path d="${smile}" stroke="${curve}" stroke-width="31.8"/>
    <path d="${smile}" stroke="${foot}" stroke-opacity=".32" stroke-width="31.8" clip-path="url(#shade)"/>
    <path d="${smile}" stroke="${cross}" stroke-width="31.8" clip-path="url(#coral)"/>
    <path d="${smile}" stroke="${end}" stroke-width="31.8" clip-path="url(#right)"/>
  </g>
 </svg>`
}

function image(i, size, surface) {
  return new Resvg(svg(i, surface), { fitTo: { mode: 'width', value: size } }).render().asPng()
}
function record(code, bytes) {
  const buffer = Buffer.alloc(8)
  buffer.write(code, 0, 'ascii')
  buffer.writeUInt32BE(bytes.length + 8, 4)
  return Buffer.concat([buffer, bytes])
}
export async function buildIcons() {
  const sizes = { ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 }
  const cache = new Map(Object.values(sizes).map((size) => [size, image(0, size)]))
  const chunks = Object.entries(sizes).map(([code, size]) => record(code, cache.get(size)))
  await Promise.all([
    writeFile('dist/icon.icns', record('icns', Buffer.concat(chunks))),
    writeFile('dist/icon.png', cache.get(512)),
    writeFile('dist/icon-sheet.png', image(0, 256, 'dim')),
    writeFile('dist/icon-mark.png', image(0, 256, 'mark')),
    ...palettes.slice(1).map((_, i) => writeFile('dist/icon-' + (i + 1) + '.png', image(i + 1, 256))),
  ])
}
