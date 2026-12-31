import type { ManagerSection } from './savedData'
import { contentPattern, patternKeys, patternLimit } from './sitePatterns'
import type { Profile } from './types'

export type FillCategory = Exclude<ManagerSection, 'passwords'>
export type FillBlocks = Record<string, FillCategory[]>

// Chromium stores these as content settings patterns. Missing ports
// cover every port. Only the slash and whole-path wildcard are optional.
export function fillPattern(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return
  const path = value.endsWith('/*') && !value.endsWith('://*')
  const site = path ? value.slice(0, -2) : value
  if (path && site.endsWith('/')) return
  if (site === '*' || site === '*://*' || site === '*://*:*') return '*'
  const rule = contentPattern(site)
  return rule && ('origin' in rule ? rule.origin : rule.pattern)
}

export function savedFillBlocks(value: unknown) {
  const blocks: FillBlocks = {}
  if (!Array.isArray(value)) return { blocks, skipped: value !== undefined }
  let skipped = value.length > patternLimit
  for (const row of value.slice(0, patternLimit)) {
    const site = fillPattern(row?.url_pattern)
    const types: unknown = row?.blocked_types
    if (!site || !Array.isArray(types) || types.length > 64) {
      skipped = true
      continue
    }
    // "all" is limited to Autofill. Chromium's password manager is a
    // separate feature. No personal information is read from the rule.
    const all = types.includes('all')
    const addresses = all || types.includes('contact_info')
    const cards = all || types.includes('payments')
    if (!addresses && !cards) continue
    const list = (blocks[site] ??= [])
    if (addresses && !list.includes('addresses')) list.push('addresses')
    if (cards && !list.includes('cards')) list.push('cards')
  }
  return { blocks, skipped }
}

export function siteBlocksFill(blocks: FillBlocks | undefined, url: string, section: ManagerSection) {
  if (!blocks || section === 'passwords') return false
  return patternKeys(url).some((key) => Array.isArray(blocks[key]) && blocks[key].includes(section))
}

export function removeFillBlock(profile: Profile, site: string, section: FillCategory) {
  const blocks = profile.fillBlocks
  const list = blocks?.[site]
  if (!blocks || !Array.isArray(list)) return
  const remaining = list.filter((key) => key !== section)
  if (remaining.length) blocks[site] = remaining
  else delete blocks[site]
  if (!Object.keys(blocks).length) delete profile.fillBlocks
}

// Chrome's privacy API uses camel case for the two fields in each
// preference rule. Keep the requested spelling for get() and onChange.
export type ExtensionFillRule = { urlPattern: string; blockedTypes: string[] }
const allowedTypes = new Set(['all', 'contact_info', 'payments', 'identity_docs', 'travel'])
export function validFillRules(value: unknown): value is ExtensionFillRule[] {
  if (!Array.isArray(value) || value.length > 1000) return false
  let budget = 128 * 1024
  for (const row of value) {
    if (
      !row ||
      Array.isArray(row) ||
      typeof row !== 'object' ||
      Object.keys(row).length !== 2 ||
      !Object.hasOwn(row, 'urlPattern') ||
      !Object.hasOwn(row, 'blockedTypes') ||
      !fillPattern(row.urlPattern) ||
      !Array.isArray(row.blockedTypes) ||
      row.blockedTypes.length > 64
    )
      return false
    budget -= 40 + 3 * row.urlPattern.length
    for (const type of row.blockedTypes) {
      if (!allowedTypes.has(type)) return false
      budget -= type.length + 3
    }
    if (budget < 0) return false
  }
  return true
}

export function extensionFillBlocks(rules: ExtensionFillRule[]) {
  return savedFillBlocks(
    rules.map((row) => ({ url_pattern: row.urlPattern, blocked_types: row.blockedTypes })),
  ).blocks
}
