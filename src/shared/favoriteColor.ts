// A Favorite's border belongs to the artwork on its tile. The same site's
// sidebar tabs, history and Command Bar entries keep their own colors.
type RGB = [number, number, number]
type Spot = { rgb: RGB; x: number; y: number; weight: number }

export type FavoriteTint = { lightRim: string; darkRim: string; darkFill: string }

function ink(rgb: RGB, alpha: number) {
  return 'rgb(' + rgb.join(' ') + ' / ' + alpha + ')'
}
function tile(rgb: RGB, tint = 0.18): FavoriteTint {
  const rim = ink(rgb, 0.5)
  return {
    lightRim: rim,
    darkRim: rim,
    darkFill: ink(rgb.map((v) => Math.round(255 + (v - 255) * tint)) as RGB, 0.56),
  }
}

function gradient(a: string, b: string, degrees: number) {
  return 'linear-gradient(' + degrees + 'deg, ' + a + ', ' + b + ')'
}
function blend(a: FavoriteTint, b: FavoriteTint, angle: number): FavoriteTint {
  return {
    lightRim: gradient(a.lightRim, b.lightRim, angle),
    darkRim: gradient(a.darkRim, b.darkRim, angle),
    darkFill: gradient(a.darkFill, b.darkFill, angle),
  }
}

// Sampled at the four edges, including the red-to-gold top of the envelope.
const gmail: FavoriteTint = {
  lightRim: 'conic-gradient(#ea433580, #fbbc0480, #34a85380, #4285f480, #ea433580)',
  darkRim:
    'conic-gradient(#ba776e, #c8875d 60deg, #9f8e78 120deg, #a67e7f, #a282a1 240deg, #c2747b 300deg, #ba776e)',
  darkFill: gradient('rgb(243 210 226 / 54%)', 'rgb(246 212 198 / 54%)', 40),
}

const youtube: FavoriteTint = {
  ...tile([252, 13, 27]),
  darkFill: 'rgb(254 207 209 / 56%)',
  darkRim: 'linear-gradient(112deg,#ff666a,#ff7c7e 46%,#ff575c)',
}
const claude: FavoriteTint = { ...tile([217, 119, 87], 0.33), darkRim: 'rgb(222 134 108 / 50%)' }
const spotify = { ...tile([30, 215, 96]), lightRim: 'rgb(27 222 72 / 46%)' }
const slack = blend(tile([54, 197, 240]), tile([224, 30, 90]), 135)
const calendar = blend(tile([66, 133, 244]), tile([52, 168, 83]), 145)
const whatsApp = tile([37, 211, 102])

export function favoriteMark(host: string) {
  switch (host) {
    case 'youtube.com':
      return youtube
    case 'claude.ai':
      return claude
    case 'spotify.com':
    case 'open.spotify.com':
      return spotify
    case 'mail.google.com':
      return gmail
    case 'calendar.google.com':
      return calendar
    case 'web.whatsapp.com':
      return whatsApp
    case 'x.com':
    case 'twitter.com':
    case 'github.com':
    case 'chatgpt.com':
    case 'chat.openai.com':
      return null
    default:
      return host === 'slack.com' || host.endsWith('.slack.com') ? slack : undefined
  }
}

// Quantize a 32 px square once per icon. Ignore transparent padding and
// achromatic text. A second substantial color can carry across the tile
// following the direction of the two regions in the original artwork.
export function favoriteImageTint(pixels: Uint8ClampedArray): FavoriteTint | undefined {
  if (pixels.length !== 32 * 32 * 4) return
  const bins = new Map<number, Spot>()
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      a = pixels[i + 3]
    if (a < 128) continue
    const spread = Math.max(r, g, b) - Math.min(r, g, b)
    if (spread < 32) continue
    const weight = a / 255
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
    const spot = bins.get(key) ?? { rgb: [0, 0, 0], x: 0, y: 0, weight: 0 }
    spot.weight += weight
    spot.x += ((i / 4) % 32) * weight
    spot.y += Math.floor(i / 128) * weight
    for (let j = 0; j < 3; j++) spot.rgb[j] += weight * pixels[i + j]
    bins.set(key, spot)
  }
  const colors = [...bins.values()].filter((s) => s.weight >= 10).sort((a, b) => b.weight - a.weight)
  const first = colors[0]
  if (!first) return
  for (const spot of colors) {
    spot.x /= spot.weight
    spot.y /= spot.weight
    for (let i = 0; i < 3; i++) spot.rgb[i] = Math.round(spot.rgb[i] / spot.weight)
  }
  const second = colors.find(
    (s) =>
      s.weight >= first.weight * 0.34 &&
      Math.hypot(s.x - first.x, s.y - first.y) > 3 &&
      Math.hypot(...s.rgb.map((v, i) => v - first.rgb[i])) >= 96,
  )
  const main = tile(first.rgb)
  if (!second) return main
  const degrees = Math.round((Math.atan2(second.x - first.x, first.y - second.y) * 180) / Math.PI)
  return blend(main, tile(second.rgb), degrees)
}
