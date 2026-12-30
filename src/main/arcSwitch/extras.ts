import { basename } from 'node:path'
import { draftReviewSize, type DraftReviewItem } from '../../shared/arcSwitch'
import { validLayout, type CaptureLayout } from '../../shared/capture'
import { list, dict, records, string, unwrap, type Dict } from '../../shared/arcFormat'
import { hostOf, webURL } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { sharedCSS, zapSelector } from '../../shared/boostRules'
import { boostFonts, boostSizes, extraFamily } from '../../shared/boost'
import type { Boost, MediaItem } from '../../shared/types'
import { boostCache } from './boostCache'
import { arcMillis } from './layout'
import { validHost } from './profiles'
import { savedOwner } from '../../shared/arcProfile'
import { type SourceFolder, MB, label } from './files'

function sourceRecords(items: unknown) {
  if (Array.isArray(items) && items.every((v) => v && typeof v === 'object' && !Array.isArray(v)))
    return items.map(dict)
  return records(items)
}

// Arc BoostData stores the host, title and owner outside InternalData.
// Older exports can instead put everything directly on the row. Preserve
// the binding through both envelopes, rejecting contradictory identities.
function localBoost(row: Dict) {
  const sources: Dict[] = []
  let current = row
  for (let depth = 0; depth < 3; depth++) {
    sources.push(current)
    const inner = dict(unwrap(current))
    if (inner !== current) sources.push(inner)
    if (inner.data != null && inner.boostData != null) return
    const next = inner.data ?? inner.boostData
    if (next == null) {
      const owner = savedOwner(...sources)
      if (owner === null) return
      let host: string | undefined
      let title: string | undefined
      for (const layer of sources) {
        title ||= label(layer.title ?? layer.name, 80)
        for (const name of ['hostPattern', 'host', 'domain']) {
          if (!Object.hasOwn(layer, name)) continue
          const value = validHost(string(layer[name]).toLowerCase())
          if (!value || (host && value !== host)) return
          host = value
        }
      }
      if (!host) return
      return { owner, data: { ...inner, hostPattern: host, title } }
    }
    if (typeof next === 'string') {
      if (next.length > 2 * MB) return
      try {
        current = dict(JSON.parse(next))
      } catch {
        return
      }
    } else current = dict(next)
    if (!Object.keys(current).length) return
  }
  return
}

function boostRows(raw: unknown) {
  // A dictionary keyed by a Codable BoostID alternates {value: ...} and
  // an object. Do not treat either side of a malformed pair as a Boost.
  const key = (v: unknown) => Object.keys(dict(v)).length === 1 && typeof dict(v).value === 'string'
  if (!Array.isArray(raw) || !key(raw[0])) return sourceRecords(raw)
  const rows: Dict[] = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    if (!key(raw[i])) continue
    const id = string(dict(raw[i]).value)
    const data = dict(raw[i + 1])
    if (
      !id ||
      !Object.keys(data).length ||
      (Object.hasOwn(data, 'id') && (dict(data.id).value ?? data.id) !== id)
    )
      continue
    rows.push({ ...data, id })
  }
  return rows
}

function value(x: unknown, base: number, min: number, max: number) {
  return typeof x === 'number' && Number.isFinite(x) ? Math.max(min, Math.min(x, max)) : base
}
function localDraft(text: unknown) {
  if (
    typeof text !== 'string' ||
    text.length > MB / 2 ||
    !text.trim() ||
    /[\p{Bidi_Control}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text)
  )
    return
  const bytes = Buffer.byteLength(text)
  if (bytes <= MB / 2) return { text, bytes }
  return
}

type BoostDraft = {
  boost: Boost
  host: string
  bytes: number
  text: string
  design: boolean
}

export function reviewBoosts(
  drafts: BoostDraft[],
  profileId: string,
  offset: number,
): DraftReviewItem[] {
  if (!Number.isSafeInteger(offset) || offset < 0) return []
  return drafts
    .filter((d) => d.boost.profileId === profileId)
    .slice(offset, offset + draftReviewSize)
    .map(({ boost, host, bytes, design }) => ({ id: boost.id, name: boost.name, host, bytes, design }))
}

function boostCandidate(input: unknown, profileId: string) {
  const b = dict(unwrap(input))
  const pattern = string(b.hostPattern ?? b.host ?? b.domain)
  // Broad patterns have no lossless equivalent in the per-site editor.
  if (!validHost(pattern) || /[*]/.test(pattern)) return
  const host = hostOf('https://' + pattern)
  if (!host) return
  const variant = dict(unwrap(b.colorScheme))
  const scheme = dict(unwrap(variant.colorWheelDriven ?? variant))
  const advanced = dict(unwrap(scheme.advancedSettings))
  const family = string(dict(b.font).family ?? b.font).trim()
  const quoted = '"' + family + '"'
  const font =
    boostFonts.find(([name]) => name.toLowerCase() === family.toLowerCase())?.[1] ??
    (extraFamily(quoted) ? quoted : '')
  const transform = string(b.textTransform ?? b.case) || Object.keys(dict(b.textTransform))[0]
  const mode =
    transform === 'uppercase' || transform === 'lowercase' || transform === 'capitalize'
      ? transform
      : 'none'
  const rawSize = unwrap(dict(b.textZoom).level ?? b.textZoom ?? b.size)
  const size =
    typeof rawSize === 'number' && rawSize > 0 && rawSize <= 2 ? Math.round(rawSize * 100) : rawSize
  const rawCSS = string(b.css)
  const css = sharedCSS(rawCSS)
  const selectors = list(b.zaps ?? b.hidden ?? b.hiddenSelectors)
  const hidden = selectors
    .slice(0, 200)
    .map(zapSelector)
    .filter((s): s is string => !!s)
  const saturation = scheme.primarySaturation ?? b.strength
  const strength =
    typeof saturation === 'number' && Number.isFinite(saturation)
      ? value(saturation, 0, 0, 1)
      : undefined
  // Arc saves normalized slider positions. Existing local workspace
  // designs and links store whole units from 0 to 200.
  const slider = (raw: unknown, fallback: unknown, shift = false) =>
    typeof raw === 'number' && Number.isFinite(raw)
      ? Math.round(shift ? 100 * (1 + value(raw, 0, -1, 1)) : 200 * value(raw, 0.5, 0, 1))
      : value(fallback, 100, 0, 200)
  const boost: Boost = {
    id: uid(),
    profileId,
    name: label(b.title ?? b.name, 80) || 'Imported Boost',
    host,
    enabled: false,
    hue: value(scheme.primaryHueDegrees ?? b.hue, 0, 0, 360),
    strength,
    darkOffset: value(scheme.secondaryHueOffset ?? b.darkOffset, 45, -360, 360),
    brightness: slider(advanced.lightnessShift, advanced.brightness ?? b.brightness, true),
    contrast: slider(advanced.preservedLightness, advanced.contrast ?? b.contrast),
    saturation: slider(advanced.preservedSaturation, advanced.saturation ?? b.saturation),
    invert: (scheme.invertLightness ?? b.invert) === true,
    font,
    size: typeof size === 'number' && boostSizes.includes(size) ? size : 100,
    case: mode,
    hidden,
    css: css ?? '',
    js: '',
    jsEnabled: false,
  }
  const design = !(
    !font &&
    !boost.invert &&
    mode === 'none' &&
    !boost.css &&
    !hidden.length &&
    boost.size === 100 &&
    strength === undefined &&
    [boost.brightness, boost.contrast, boost.saturation].every((v) => v === 100)
  )
  const draft =
    b.js != null && b.javascript != null && b.js !== b.javascript
      ? undefined
      : localDraft(b.js ?? b.javascript)
  // Shared CSS has a small grammar. Keep personal styles outside that
  // grammar inert, even while the user is previewing a disabled Boost.
  const style = css === undefined ? localDraft(rawCSS) : undefined
  if (!design && !draft && !style) return
  return {
    boost,
    design,
    draft: draft && { ...draft, host: pattern, boost, design },
    style: style && { ...style, host: pattern, boost, design },
    partial: !!(
      (!draft && (b.js || b.javascript || b.hasJS)) ||
      hidden.length < selectors.length ||
      (css === undefined && !style) ||
      b.omittedStyles ||
      (family && !font) ||
      variant.themeDriven ||
      (size && size !== boost.size)
    ),
  }
}

export function readBoosts(files: SourceFolder, profiles: Map<string, string>, standard?: string) {
  const data = files.json(['StorableBoostsData.json'])
  const boosts: Boost[] = []
  const sharedBoosts: Boost[] = []
  const boostScripts: BoostDraft[] = []
  const boostCSS: BoostDraft[] = []
  let bytes = 0,
    accepted = 0
  let skipped = 0,
    partial = 0
  const local = boostRows(data.boosts ?? data.boostData)
  const cache = standard ? files.optional('Cached Boosts', () => boostCache(files, standard)) : undefined
  const found = new Set<string>()
  const reference = (id: unknown) => string(dict(id).value ?? id)
  const add = (input: unknown, profile: string, target: Boost[]) => {
    if (accepted >= 1000) {
      skipped++
      return false
    }
    const result = boostCandidate(input, profile)
    if (!result) {
      skipped++
      return false
    }
    let included = result.design
    let omitted = result.partial
    for (const [draft, group] of [
      [result.draft, boostScripts],
      [result.style, boostCSS],
    ] as const) {
      if (!draft) continue
      if (bytes + draft.bytes > 4 * MB) {
        omitted = true
        continue
      }
      group.push(draft)
      bytes += draft.bytes
      included = true
    }
    if (!included) {
      skipped++
      return false
    }
    if (omitted) partial++
    if (result.design) target.push(result.boost)
    accepted++
    return true
  }
  for (const row of local.slice(0, 1000)) {
    const resolved = localBoost(row)
    const key = reference(row.id)
    if (!resolved || (key && found.has(key))) {
      skipped++
      continue
    }
    const { owner, data } = resolved
    const profile = owner === undefined ? '' : profiles.get(owner)
    if (profile === undefined) {
      skipped++
      continue
    }
    if (add(data, profile, profile ? boosts : sharedBoosts) && key) found.add(key)
  }
  for (const [key, row] of cache ?? []) {
    if (!found.has(key) && add(row, '', sharedBoosts)) found.add(key)
  }
  const enabled = data.locallyEnabledBoostIDs
  const refs = Array.isArray(enabled) ? enabled : Object.keys(dict(enabled))
  const missing = refs.filter((id) => !found.has(reference(id))).length
  if (missing)
    files.problem(
      missing +
        (missing === 1 ? ' Boost reference has' : ' Boost references have') +
        ' no compatible local design. No online Boosts are fetched.',
    )
  if (local.length > 1000) skipped += local.length - 1000
  if (skipped) files.problem(skipped + ' Boost designs had no compatible local content.')
  if (partial)
    files.problem(
      partial +
        ' Boosts have unsupported styles or scripts. The available visual changes will be imported turned off.',
    )
  return { boosts, sharedBoosts, boostScripts, boostCSS }
}

export type Capture = {
  data: Omit<MediaItem, 'profileId'> & { profileId?: string }
  bytes: Uint8Array
}
export function localPNG(bytes: Uint8Array) {
  if (bytes.length < 33 || bytes.length > 20 * MB) return false
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const w = buffer.readUInt32BE(16),
    h = buffer.readUInt32BE(20)
  return (
    buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    buffer.toString('ascii', 12, 16) === 'IHDR' &&
    !!(w && h) &&
    w * h <= 24_000_000 &&
    w <= 16384 &&
    h <= 32768
  )
}

// Codable geometry can be a pair, or an object with named fields.
// Keep only a complete, bounded viewport. The bitmap itself is always
// usable even when the original page cannot be reconstructed.
function readCaptureLayout(value: unknown): CaptureLayout | undefined {
  const info = dict(unwrap(value))
  function pair(raw: unknown, size = false) {
    const source = unwrap(raw)
    const item = dict(source)
    const [x, y] = Array.isArray(source) ? source : size ? [item.width, item.height] : [item.x, item.y]
    return typeof x === 'number' && typeof y === 'number' ? [x, y] : undefined
  }
  const view = pair(info.webContentSize, true)
  const scroll = pair(info.webContentOffset)
  const raw = unwrap(info.frameRelativeToViewport)
  const frame = dict(raw)
  const origin = pair(list(raw)[0] ?? frame.origin ?? raw)
  const size = pair(list(raw)[1] ?? frame.size ?? raw, true)
  if (!view || !scroll || !origin || !size) return
  const layout = {
    viewport: { width: view[0], height: view[1] },
    scroll: { x: scroll[0], y: scroll[1] },
    rect: { x: origin[0], y: origin[1], width: size[0], height: size[1] },
  }
  return validLayout(layout) ? layout : undefined
}

// URLs in backups can still name the old Mac. Use only a single
// filename from that URL, always under the chosen Captures directory.
function captureFilename(item: Dict) {
  const raw = string(unwrap(item.imagePath ?? item.fileName ?? item.path))
  if (!raw) return string(unwrap(item.id)) + '.png'
  if (!/^file:/i.test(raw)) return basename(raw)
  const name = basename(URL.parse(raw)?.pathname ?? '')
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

export function readCaptures(files: SourceFolder, profiles: Map<string, string>) {
  const captures = files.json(['StorableCaptures.json'], 48 * MB)
  const rows = sourceRecords(captures.captures ?? captures.items ?? captures.data)
  const taken = new Set<string>()
  const output: Capture[] = []
  let size = 0
  const attach = (name: string, record: Dict, outer: Dict = {}) => {
    if (
      !/^[^/\\:\p{Cc}]{1,250}\.png$/iu.test(name) ||
      taken.has(name) ||
      output.length >= 1500 ||
      size >= 128 * MB
    )
      return
    const owner = savedOwner(record, outer)
    if (owner === null) return
    const profileId = owner === undefined ? undefined : profiles.get(owner)
    if (owner !== undefined && !profileId) return
    const bytes = files.optional('Capture', () => files.bytes(['Captures', name], 20 * MB))
    if (!bytes || !localPNG(bytes) || size + bytes.length > 128 * MB) return
    const source = string(unwrap(record.sourceURL ?? record.url ?? record.pageURL))
    const url = source.length <= 4096 ? webURL(source)?.href : undefined
    const layout = url && readCaptureLayout(record.captureLayoutInfo)
    size += bytes.length
    taken.add(name)
    output.push({
      bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      data: {
        id: uid(),
        name: label(record.title ?? record.name, 200) || label(name.slice(0, -4), 200) || 'Arc Capture',
        url: url && url.length <= 4096 ? url : '',
        ...(layout && { layout }),
        created: arcMillis(record.dateCreated ?? record.createdAt ?? record.capturedAt) || Date.now(),
        profileId,
      },
    })
  }
  const claimed = new Set<string>()
  for (const source of rows.slice(0, 10000)) {
    const item = dict(unwrap(source.capture ?? source))
    const file = captureFilename(item)
    claimed.add(file)
    attach(file, item, source)
  }
  // Some backups keep only the local capture folder. Include unclaimed
  // images in the group that needs a destination in the review.
  const names = files.optional('Capture folder', () => files.filenames(['Captures'])) ?? []
  for (const name of names) if (!claimed.has(name) && /\.png$/i.test(name)) attach(name, {})
  const count = new Set([...claimed, ...names.filter((n) => /\.png$/i.test(n))]).size - taken.size
  if (count > 0) files.problem(count + ' captures were missing, too large or in an unsupported format.')
  return output
}
