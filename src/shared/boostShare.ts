import { boostFonts, boostSizes, extraFamily, setBoostEnabled } from './boost'
import { sharedCSS, zapSelector } from './boostRules'
import { BOOST_SHARE_PREFIX, hostOf, isBoostShareURL } from './urls'
import type { Boost, Workspace } from './types'

export const previewWidth = 192
export const previewHeight = 108
const previewBytes = previewWidth * previewHeight * 2
export const signWidth = 288
export const signHeight = 72
export const maxPoints = 540
export const maxStrokes = 50
export type Signature = number[][]
type Look = Pick<
  Boost,
  | 'host'
  | 'name'
  | 'hue'
  | 'strength'
  | 'darkOffset'
  | 'saturation'
  | 'brightness'
  | 'contrast'
  | 'invert'
  | 'size'
  | 'case'
  | 'css'
  | 'hidden'
  | 'font'
>
export type BoostCard = { design: Look; author: string; signature: Signature; preview?: Uint8Array }
const label = (s: string, n: number) =>
  s
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim()
    .slice(0, n)

function validSignature(raw: unknown): raw is Signature {
  if (!Array.isArray(raw) || raw.length > maxStrokes) return false
  let n = 0
  for (const line of raw) {
    if (!Array.isArray(line) || !line.length || (n += line.length) > maxPoints) return false
    for (const point of line)
      if (!Number.isSafeInteger(point) || point < 0 || point >= signWidth * signHeight) return false
  }
  return true
}

export function exportRules(b: Boost) {
  const css = sharedCSS(b.css)
  const hidden = b.hidden.map(zapSelector)
  if (css === undefined || hidden.length > 40 || hidden.some((s) => !s)) return
  return { css, hidden: hidden as string[] }
}

// Never copy a local Boost object directly. Even disabled scripts, origins,
// document addresses and Profile details must stay off the clipboard.
export function shareCard(
  b: Boost,
  name: string,
  author: string,
  signature: Signature,
  preview?: Uint8Array,
  includeRules = true,
): BoostCard | undefined {
  if (b.styleDraft || b.scriptDraft || b.js.trim()) return
  const rules = includeRules ? exportRules(b) : { css: '', hidden: [] }
  if (!rules) return
  const { host, hue, strength, darkOffset, saturation, brightness, contrast, invert, size, font } = b
  return {
    design: {
      host,
      name: label(name, 72),
      hue,
      strength,
      darkOffset,
      saturation,
      brightness,
      contrast,
      invert,
      size,
      case: b.case,
      font,
      ...rules,
    },
    author: label(author, 64),
    signature,
    ...(preview ? { preview } : {}),
  }
}

function message({ design: d, author, signature }: BoostCard) {
  const font = d.font ? boostFonts.findIndex(([, css]) => css === d.font) : -1
  const family = font === -1 && d.font ? extraFamily(d.font) : undefined
  if (d.font && font < 0 && !family) return
  return JSON.stringify({
    version: 1,
    kind: 'Boost',
    host: d.host,
    name: d.name,
    hue: d.hue,
    strength: d.strength,
    darkOffset: d.darkOffset,
    saturation: d.saturation,
    brightness: d.brightness,
    contrast: d.contrast,
    invert: d.invert,
    size: d.size,
    case: d.case,
    font,
    ...(family && { family }),
    css: d.css,
    hidden: d.hidden,
    author,
    signature,
  })
}

function range(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
}

function readMessage(str: string): BoostCard | undefined {
  const obj = JSON.parse(str)
  if (!obj || obj.kind !== 'Boost' || obj.version !== 1) return
  const {
    host,
    name,
    hue,
    strength,
    darkOffset,
    saturation,
    brightness,
    contrast,
    invert,
    size,
    font,
    author,
    signature,
    hidden,
  } = obj
  if (
    typeof host !== 'string' ||
    !host ||
    host.length > 253 ||
    hostOf('https://' + host) !== host ||
    typeof name !== 'string' ||
    !name ||
    label(name, 72) !== name ||
    typeof author !== 'string' ||
    label(author, 64) !== author ||
    !validSignature(signature) ||
    !range(hue, 0, 360) ||
    (strength !== undefined && !range(strength, 0, 1)) ||
    (darkOffset !== undefined && !range(darkOffset, -360, 360)) ||
    !range(saturation, 0, 200) ||
    !range(brightness, 0, 200) ||
    !range(contrast, 0, 200) ||
    typeof invert !== 'boolean' ||
    !boostSizes.includes(size) ||
    !['none', 'uppercase', 'lowercase', 'capitalize'].includes(obj.case) ||
    !Number.isSafeInteger(font) ||
    font < -1 ||
    font >= boostFonts.length ||
    (obj.family !== undefined &&
      (font !== -1 ||
        typeof obj.family !== 'string' ||
        extraFamily('"' + obj.family + '"') !== obj.family)) ||
    !Array.isArray(hidden) ||
    hidden.length > 40 ||
    !hidden.every((s) => typeof s === 'string' && zapSelector(s) === s)
  )
    return
  const css = sharedCSS(obj.css)
  if (css === undefined) return
  const design: Look = {
    host,
    name,
    hue,
    strength,
    darkOffset,
    saturation,
    brightness,
    contrast,
    invert,
    size,
    case: obj.case,
    font: boostFonts[font]?.[1] ?? (obj.family ? '"' + obj.family + '"' : ''),
    css,
    hidden,
  }
  const card = { design, author, signature }
  // Only our canonical format is accepted, including field order. Extra
  // fields, duplicate properties and noncanonical CSS have no meaning here.
  if (message(card) !== str) return
  return card
}

// Store a fixed RGB565 miniature, not a filename, a URL or a source photo.
// The exact bytes seen in the creator's preview are sent, without metadata.
export function packPreview(rgba: Uint8ClampedArray) {
  if (rgba.length !== previewBytes * 2) throw Error('Unexpected screenshot size')
  const out = new Uint8Array(previewBytes)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 2) {
    const v = ((rgba[i] >> 3) << 11) | ((rgba[i + 1] >> 2) << 5) | (rgba[i + 2] >> 3)
    out[j] = v >> 8
    out[j + 1] = v & 255
  }
  return out
}

export function unpackPreview(preview: Uint8Array) {
  if (preview.length !== previewBytes) throw Error('Unexpected screenshot size')
  const rgba = new Uint8ClampedArray(previewBytes * 2)
  for (let i = 0, j = 0; i < preview.length; i += 2, j += 4) {
    const v = (preview[i] << 8) | preview[i + 1]
    rgba[j] = ((v >> 11) * 255) / 31
    rgba[j + 1] = (((v >> 5) & 63) * 255) / 63
    rgba[j + 2] = ((v & 31) * 255) / 31
    rgba[j + 3] = 255
  }
  return rgba
}

export function boostLink(card: BoostCard) {
  const text = message(card)
  if (!text || text.length > 24000 || !readMessage(text)) return
  const body = new TextEncoder().encode(text)
  if (body.length > 24000 || (card.preview && card.preview.byteLength !== previewBytes)) return
  const bytes = new Uint8Array(body.length + 1 + (card.preview?.length ?? 0))
  bytes.set(body)
  if (card.preview) bytes.set(card.preview, body.length + 1)
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  const url = BOOST_SHARE_PREFIX + btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return url.length <= 65536 ? url : undefined
}

export function readBoost(url: string): BoostCard | undefined {
  if (!isBoostShareURL(url)) return
  try {
    const encoded = url.slice(BOOST_SHARE_PREFIX.length).replaceAll('-', '+').replaceAll('_', '/')
    const raw = atob(encoded)
    if (btoa(raw).replace(/=+$/, '') !== encoded) return
    const split = raw.indexOf('\0')
    if (split <= 0 || split > 24000 || ![0, previewBytes].includes(raw.length - split - 1)) return
    const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0))
    const card = readMessage(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, split)),
    )
    if (!card) return
    if (bytes.length > split + 1) card.preview = bytes.slice(split + 1)
    return card
  } catch {
    return
  }
}

export function previousInstall(data: Workspace, profileId: string, card: BoostCard) {
  const d = card.design
  return data.boosts.find(
    (b) =>
      b.profileId === profileId &&
      b.sharedBy === card.author &&
      !b.js &&
      !b.jsEnabled &&
      !b.styleDraft &&
      !b.scriptDraft &&
      (Object.keys(d) as (keyof Look)[]).every((key) =>
        key === 'hidden'
          ? b.hidden.length === d.hidden.length && b.hidden.every((s, i) => s === d.hidden[i])
          : b[key] === d[key],
      ),
  )
}

export function installBoost(data: Workspace, profileId: string, card: BoostCard, id: string) {
  if (!data.settings.boosts || !data.profiles.some((p) => p.id === profileId)) return
  const installed = previousInstall(data, profileId, card)
  if (!installed)
    data.boosts.push({
      ...card.design,
      hidden: [...card.design.hidden],
      profileId,
      id,
      sharedBy: card.author,
      enabled: true,
      js: '',
      jsEnabled: false,
    })
  setBoostEnabled(data, installed?.id ?? id, true)
  return installed?.id ?? id
}
