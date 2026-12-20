import type { Boost, Workspace } from './types'
import { hostOf } from './urls'

export function activeBoost(data: Workspace, profileId: string | undefined, url: string) {
  if (!profileId || !data.settings.boosts || !data.boosts.length) return
  const host = hostOf(url)
  return data.boosts.find((b) => b.profileId === profileId && b.host === host && b.enabled)
}

export type Tint = Pick<
  Boost,
  'hue' | 'darkOffset' | 'brightness' | 'saturation' | 'contrast' | 'strength' | 'invert'
>

export function tintFor(b?: Boost): Tint | undefined {
  if (
    !b?.enabled ||
    (!b.invert &&
      b.strength === undefined &&
      b.brightness === 100 &&
      b.saturation === 100 &&
      b.contrast === 100)
  )
    return
  const { hue, darkOffset, brightness, saturation, contrast, strength, invert } = b
  return { hue, darkOffset, brightness, saturation, contrast, strength, invert }
}
const clamp = (n: number) => Math.min(1, Math.max(0, n))
export function tintColor(css: string, tint: Tint) {
  const components = css.match(/[\d.]+/g)
  if (!css.startsWith('rgb') || !components || components.length < 3) return css
  const [r, g, b, a = 1] = components.map(Number)
  if (!a) return css
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min
  const light = (max + min) / 510
  const sat = delta ? delta / (255 * (1 - Math.abs(2 * light - 1))) : 0
  const angle =
    delta === 0 ? 0 : max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  let l = tint.invert ? 1 - light : light
  let s = sat,
    h = angle * 60
  if (tint.strength !== undefined) {
    const ps = 0.5 * Math.pow(clamp(tint.strength), 1.2)
    h = tint.hue + (tint.darkOffset ?? 45) * (1 - l)
    s = clamp(ps + (0.5 * sat * tint.saturation) / 100)
    l = 0.4 * ps + (1 - 0.6 * ps) * l
  } else s = clamp((s * tint.saturation) / 100)
  l = clamp(((((l - 0.5) * tint.contrast) / 100 + 0.5) * tint.brightness) / 100)
  return 'hsl(' + h + ' ' + s * 100 + '% ' + l * 100 + '% / ' + a + ')'
}
