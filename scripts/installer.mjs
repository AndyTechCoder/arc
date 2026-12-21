// Finder supplies both draggable icons and their labels. All coordinates
// here and in electron-builder.yml are points in the same 800 x 400 view.
// Include the 27-point title bar when sizing Finder's window via the TIFF.
import { Resvg } from '@resvg/resvg-js'
import { PNG } from 'pngjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

if (process.platform !== 'darwin' && !process.argv.includes('--preview')) process.exit(0)
const width = 800,
  height = 427
const family =
  process.platform === 'darwin'
    ? 'Helvetica Neue'
    : process.platform === 'win32'
      ? 'Arial'
      : 'Nimbus Sans'
const pixels = new Resvg(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}">
 <defs><filter id="shadow" x="-10%" y="-10%" width="120%" height="130%">
   <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#14106c" flood-opacity=".28"/>
 </filter></defs>
 <path d="M73 48H727Q741 48 746.5 53.5T752 73V278Q752 292 746.5 297.5T727 303H73Q59 303 53.5 297.5T48 278V73Q48 59 53.5 53.5T73 48Z" fill="#fffcea" filter="url(#shadow)"/>
 <path d="M333.5 176.35q8.25 6.8 16.5 0t16.5 0t16.5 0t16.5 0t16.5 0t16.5 0t16.5 0t16.5 0 M452.1 159.5l14.65 15.75-14.65 15.75" stroke="#0c50ff" fill="none" stroke-width="4.45" stroke-linecap="round" stroke-linejoin="round"/>
 <text x="400" y="360" text-anchor="middle" fill="white" stroke="white" stroke-width=".34" font-family="${family}" font-size="29" font-weight="700" letter-spacing="-.89">Drag Arc Rebuilt to Applications</text>
</svg>`,
  { font: { loadSystemFonts: true, defaultFontFamily: family, sansSerifFamily: family } },
).render().pixels

// Stable fine grain in the blue surround. Keep the two image scales
// registered down to the last pixel, including the antialiased edges.
function render() {
  let seed = 0x5bc5c732
  function uniform() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  let white = 0
  const retina = new PNG({ width: width * 2, height: height * 2 })
  for (let i = 0; i < pixels.length; i += 4) {
    const opacity = pixels[i + 3] / 255
    const sample = uniform() + uniform() + uniform() + uniform() - 2
    const tint = Math.min(1, Math.max(0, (12.3 + sample * 22) / 33))
    const blue = [49 + 33 * tint, 57 + 32 * tint, 251 + tint]
    for (let c = 0; c < 3; c++)
      retina.data[i + c] = Math.round(blue[c] * (1 - opacity) + pixels[i + c] * opacity)
    retina.data[i + 3] = 255
    if (i >= retina.width * 670 * 4 && pixels[i] === 255 && pixels[i + 3] === 255) white++
  }
  assert.ok(white > 6500, 'The installer instruction did not render.')
  const normal = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      for (let c = 0; c < 4; c++) {
        const top = (y * retina.width + x) * 8 + c
        const bottom = top + retina.width * 4
        const a = retina.data
        normal.data[p + c] = Math.round((a[top] + a[top + 4] + a[bottom] + a[bottom + 4]) / 4)
      }
    }
  return [normal, retina]
}

await mkdir('dist/installer', { recursive: true })
const [one, two] = render()
await Promise.all(
  [
    ['background.png', one],
    ['background@2x.png', two],
  ].map(([file, image]) => writeFile('dist/installer/' + file, PNG.sync.write(image, { colorType: 2 }))),
)
