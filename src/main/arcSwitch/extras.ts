import { basename } from 'node:path'
import { list, dict, records, string, unwrap, type Dict } from '../../shared/arcFormat'
import { hostOf, webURL } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { sharedCSS, zapSelector } from '../../shared/boostRules'
import { boostFonts, boostSizes } from '../../shared/boost'
import type { Boost, MediaItem } from '../../shared/types'
import { arcMillis } from './layout'
import { profileDirectory, validHost } from './profiles'
import { type SourceFolder, MB, label } from './files'

function sourceRecords(items: unknown) {
  if (Array.isArray(items) && items.every((v) => v && typeof v === 'object' && !Array.isArray(v)))
    return items.map(dict)
  return records(items)
}

function value(x: unknown, base: number, min: number, max: number) {
  return typeof x === 'number' && Number.isFinite(x) ? Math.max(min, Math.min(x, max)) : base
}
function match(entries: Map<string, string>, row: Dict) {
  const raw = row.profile ?? row.profileID ?? row.directoryBasename
  const dir =
    raw == null
      ? entries.has('Default')
        ? 'Default'
        : entries.size === 1
          ? [...entries.keys()][0]
          : undefined
      : profileDirectory(raw)
  return dir && entries.get(dir)
}

export function boostDesign(input: unknown, profileId: string) {
  const b = dict(unwrap(input))
  const pattern = string(b.hostPattern ?? b.host ?? b.domain)
  // Broad patterns have no lossless equivalent in the per-site editor.
  if (!validHost(pattern) || /[*]/.test(pattern)) return
  const host = hostOf('https://' + pattern)
  if (!host) return
  const variant = dict(unwrap(b.colorScheme))
  const scheme = dict(unwrap(variant.colorWheelDriven ?? variant))
  const advanced = dict(unwrap(scheme.advancedSettings))
  const family = string(dict(b.font).family ?? b.font)
  const font = boostFonts.find(([name]) => name.toLowerCase() === family.toLowerCase())?.[1] ?? ''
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
  const selectors = list(b.hidden ?? b.hiddenSelectors)
  const hidden = selectors
    .slice(0, 200)
    .map(zapSelector)
    .filter((s): s is string => !!s)
  const saturation = scheme.primarySaturation ?? b.strength
  const strength =
    typeof saturation === 'number' && Number.isFinite(saturation)
      ? value(saturation, 0, 0, 1)
      : undefined
  const boost: Boost = {
    id: uid(),
    profileId,
    name: label(b.title ?? b.name, 80) || 'Imported Boost',
    host,
    enabled: false,
    hue: value(scheme.primaryHueDegrees ?? b.hue, 0, 0, 360),
    strength,
    darkOffset: value(scheme.secondaryHueOffset ?? b.darkOffset, 45, -360, 360),
    brightness: value(advanced.brightness ?? b.brightness, 100, 0, 200),
    contrast: value(advanced.contrast ?? b.contrast, 100, 0, 200),
    saturation: value(advanced.saturation ?? b.saturation, 100, 0, 200),
    invert: (scheme.invertLightness ?? b.invert) === true,
    font,
    size: typeof size === 'number' && boostSizes.includes(size) ? size : 100,
    case: mode,
    hidden,
    css: css ?? '',
    js: '',
    jsEnabled: false,
  }
  if (
    !font &&
    !boost.invert &&
    mode === 'none' &&
    !boost.css &&
    !hidden.length &&
    boost.size === 100 &&
    strength === undefined &&
    [boost.brightness, boost.contrast, boost.saturation].every((v) => v === 100)
  )
    return
  return {
    boost,
    partial: !!(
      b.js ||
      b.javascript ||
      b.hasJS ||
      hidden.length < selectors.length ||
      css === undefined ||
      (family && !font) ||
      variant.themeDriven ||
      (size && size !== boost.size)
    ),
  }
}

export function readBoosts(files: SourceFolder, profiles: Map<string, string>) {
  const data = files.json(['StorableBoostsData.json'])
  const boosts: Boost[] = []
  let skipped = 0,
    partial = 0
  const local = sourceRecords(data.boosts ?? data.boostData)
  const references =
    list(data.locallyEnabledBoostIDs).length || Object.keys(dict(data.locallyEnabledBoostIDs)).length
  const found = new Set<string>()
  for (const row of local.slice(0, 1000)) {
    const id = match(profiles, row)
    const result = id ? boostDesign(row.data ?? row.boostData ?? row, id) : undefined
    if (!result) {
      skipped++
      continue
    }
    if (result.partial) partial++
    boosts.push(result.boost)
    if (row.id) found.add(string(row.id))
  }
  if (references && !local.length)
    files.problem(
      'Arc saved ' +
        references +
        ' Boost references without their designs. Arc’s online Boost library cannot be imported.',
    )
  else if (references > found.size) files.problem('Some Boost references have no local design.')
  if (local.length > 1000) skipped += local.length - 1000
  if (skipped) files.problem(skipped + ' Boost designs had no compatible local content.')
  if (partial)
    files.problem(
      partial +
        ' Boosts have unsupported styles or scripts. The available visual changes will be imported turned off.',
    )
  return boosts
}

export type Capture = { data: MediaItem; bytes: Uint8Array }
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

export function readCaptures(files: SourceFolder, profiles: Map<string, string>) {
  const captures = files.json(['StorableCaptures.json'], 48 * MB)
  const rows = sourceRecords(captures.captures ?? captures.items ?? captures.data)
  const taken = new Set<string>()
  const output: Capture[] = []
  let size = 0
  const attach = (name: string, record: Dict) => {
    if (
      !/^[^/\\:\p{Cc}]{1,250}\.png$/iu.test(name) ||
      taken.has(name) ||
      output.length >= 1500 ||
      size >= 128 * MB
    )
      return
    const profileId = match(profiles, record)
    if (!profileId) return
    const bytes = files.optional('Capture', () => files.bytes(['Captures', name], 20 * MB))
    if (!bytes || !localPNG(bytes) || size + bytes.length > 128 * MB) return
    const url = webURL(string(record.url ?? record.pageURL))?.href
    size += bytes.length
    taken.add(name)
    output.push({
      bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      data: {
        id: uid(),
        name: label(record.title ?? record.name, 200) || label(name.slice(0, -4), 200) || 'Arc Capture',
        url: url && url.length <= 4096 ? url : '',
        created: arcMillis(record.dateCreated ?? record.createdAt ?? record.capturedAt) || Date.now(),
        profileId,
      },
    })
  }
  const claimed = new Set<string>()
  for (const source of rows.slice(0, 10000)) {
    const item = dict(unwrap(source.capture ?? source))
    const file = basename(
      string(item.imagePath ?? item.fileName ?? item.path) || string(item.id) + '.png',
    )
    claimed.add(file)
    attach(file, item)
  }
  // Some backups keep only the local capture folder. Files lacking a
  // Profile go to the default Profile, never to an unrelated work Profile.
  const names = files.optional('Capture folder', () => files.filenames(['Captures'])) ?? []
  for (const name of names) if (!claimed.has(name) && /\.png$/i.test(name)) attach(name, {})
  const count = new Set([...claimed, ...names.filter((n) => /\.png$/i.test(n))]).size - taken.size
  if (count > 0) files.problem(count + ' captures were missing, too large or in an unsupported format.')
  return output
}
