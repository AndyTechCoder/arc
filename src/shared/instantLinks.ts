import type { Bookmark, ID, Workspace } from './types'
import { MAX_PANES, makeFolder, openTab, pageFor } from './workspace'
import { plainLabel } from './tidy'
import { webURL } from './urls'

export type Format = 'tab' | 'folder' | 'split'
export type InstantPlan = { format: Format; title: string; searches: { query: string; count: number }[] }
export interface InstantResults {
  title: string
  format: Format
  links: Bookmark[]
}
const limit = 10
const countWords: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  tre: 3,
  quattro: 4,
  cinque: 5,
  'a few': 3,
  'a couple of': 2,
}
const numbers =
  /^(?:(?:the\s+)?(?:top|best|first)\s+)?([1-9]|10|one|two|three|four|five|six|seven|eight|nine|ten|a few|a couple of)\s+(?:(?:of the|different|best|top)\s+)?/i
const requestLead =
  /^(?:please\s+)?(?:(?:can you |could you )?(?:give me|find me|find|show me|open|search for|get me|create|make|look up|dammi)\s+)?/i
const siteNames: Record<string, string> = {
  google: '',
  reddit: 'reddit.com',
  youtube: 'youtube.com',
  wikipedia: 'wikipedia.org',
  wiki: 'wikipedia.org',
  github: 'github.com',
  spotify: 'spotify.com',
  resy: 'resy.com',
  infatuation: 'theinfatuation.com',
  amazon: 'amazon.com',
  goodreads: 'goodreads.com',
  stackoverflow: 'stackoverflow.com',
  'stack overflow': 'stackoverflow.com',
  imdb: 'imdb.com',
  instagram: 'instagram.com',
  linkedin: 'linkedin.com',
  tiktok: 'tiktok.com',
  pinterest: 'pinterest.com',
  ebay: 'ebay.com',
  'nyt cooking': 'cooking.nytimes.com',
  'bon appetit': 'bonappetit.com',
}
const sitePattern = Object.keys(siteNames).join('|')
const prefix = new RegExp('^(?:search )?(' + sitePattern + ')(?: pages?| results?)? (?:for )?(.+)$', 'i')
const suffix = new RegExp('^(.+?) (?:on |from |in )?(' + sitePattern + ')$', 'i')
const separate = /\s*[,;]\s*(?:and )?|\s+(?:and|alongside)\s+/i

function onSite(text: string, site: string) {
  const domain = siteNames[site.toLowerCase()]
  return domain ? text + ' site:' + domain : text
}
function partsOf(text: string, split: boolean, multiple: boolean) {
  const specific = text.match(/^(?:search )?(.+?) (?:for|of) (.+)$/i)
  if (specific) {
    const source = specific[1].split(separate)
    if (
      source.length > 1 &&
      source.every(
        (site) =>
          Object.hasOwn(siteNames, site.toLowerCase()) ||
          /^(?:images|pictures|pics|news|videos)$/i.test(site),
      )
    )
      return source.map((site) =>
        Object.hasOwn(siteNames, site.toLowerCase())
          ? onSite(specific[2], site)
          : specific[2] + ' ' + site,
      )
  }
  const from = text.match(/^(.+) from (.+)$/i)
  if (from) {
    const source = from[2].split(separate)
    if (source.length > 1 && source.every((site) => Object.hasOwn(siteNames, site.toLowerCase())))
      return source.map((site) => onSite(from[1], site))
  }
  const start = text.match(prefix),
    end = text.match(suffix)
  const site = start?.[1] ?? end?.[2]
  const subject = start?.[2] ?? end?.[1] ?? text
  const chunks = subject.split(multiple || site || /[,;]/.test(subject) ? separate : /;/)
  if (split && chunks.length === 2 && !chunks[0].includes(' ')) {
    const common = chunks[1].match(
      /^\S+ ((?:restaurants|hotels|recipes|flights|reviews|tutorials|books|tickets|cafes)\b.*)/i,
    )
    if (common) chunks[0] += ' ' + common[1]
  }
  return chunks
    .map((value) => {
      const clean = value
        .trim()
        .replace(/^(?:and\s+|both\s+)/i, '')
        .replace(/^(?:a |an )?tab (?:for|with|of) /i, '')
        .replace(/^each of /i, '')
      if (!clean) return ''
      if (site) return onSite(clean, site)
      return clean
        .replace(/^(?:a |the )?(map|images|news|pictures) (?:of|about) (.+)$/i, '$2 $1')
        .replace(/ on a map$/i, ' map')
    })
    .filter(Boolean)
}

// Layout words and explicit counts belong to the browser, never the
// model. "How to split a PDF" and "1984 by Orwell" each ask for one page.
function parseRequest(original: string) {
  let text = original.replace(requestLead, '').trim()
  let format: Format = 'tab'
  const folder =
    /^(?:(?:a |an )?(?:new |one )?)?(?:folder (?:of|for|with|containing)|cartella (?:con|di))\s+|\s+(?:into|in|as) (?:a |one |a new )?folder$/i
  const split =
    /^(?:a )?split(?:[ -]view| screen)? (?:of|with|for|containing)\s+|\s+(?:in (?:a )?)?(?:split[ -]view|split screen|side[ -]by[ -]side|in a split)$/i
  if (folder.test(text)) {
    format = 'folder'
    text = text.replace(folder, '').trim()
  } else if (split.test(text) || / on the left .+ on the right$/i.test(text)) {
    format = 'split'
    text = text
      .replace(split, '')
      .replace(/ on the (?:left|right)\b/gi, '')
      .trim()
  }
  const italian = text.match(/,?\s+apri le prime (\d|tre|quattro|cinque)$/i)
  if (italian) text = text.slice(0, -italian[0].length)
  const number = text.match(numbers)
  const rest = number ? text.slice(number[0].length) : ''
  const countable =
    text !== original ||
    /^(?:top|first|best|a few|a couple of) /i.test(text) ||
    /^\p{L}{3,}s\s+(?:in|near|for|from|to|by|about|on|of|under|around|within)\s+/iu.test(rest) ||
    /\b(?:museums?|destinations?|galleries|shops?|restaurants?|cafes?|ideas?|podcasts?|shows?|movies?|guides?|reviews?|tutorials?|recipes?|examples?|results?|pages?|tabs?|articles?|playlists?|links?|websites?|pictures?|videos?|hotels?|sources?|books?|tools?)\b/i.test(
      text,
    )
  const count =
    italian?.[1] ??
    (number &&
    countable &&
    /\p{L}/u.test(rest) &&
    !/^(?:day|hour|minute|month|year|week|pm|am|dollar|star|mile|km|kg|feet|ft|percent|degree|time)s?\b/i.test(
      rest,
    )
      ? number[1]
      : undefined)
  const explicit = count ? Number(count) || countWords[count.toLowerCase()] : 0
  if (explicit && number) text = rest
  const multiple =
    format !== 'tab' ||
    /\b(?:open|show me|tabs? for|in (?:new |different |separate )?tabs|both)\b/i.test(original)
  text = text
    .replace(/^(?:results?|tabs?) (?:for|on|of|with) /i, '')
    .replace(/ in (?:new |different |separate )?tabs$/i, '')
    .trim()
  const terms = partsOf(text || original, format === 'split', multiple)
  return { format, explicit, text, multiple, terms }
}

export function instantPlan(input: string, model?: Record<string, unknown>): InstantPlan {
  const original = plainLabel(input, 1024)
  const { format, explicit, text, multiple, terms } = parseRequest(original)
  const max = format === 'split' ? MAX_PANES : limit
  const planned = Array.isArray(model?.queries)
    ? model.queries
        .slice(0, 7)
        .map((v) => plainLabel(v, 280))
        .filter((q) => q && !/^(?:\w+:\/\/|javascript:|data:|file:|arc:)/i.test(q))
    : []
  const modelValid =
    planned.length > 0 &&
    planned.length <= Math.min(max, 6) &&
    !terms.some((t) => t.includes(' site:')) &&
    (planned.length === terms.length ||
      (!explicit && terms.length === 1 && multiple && format !== 'folder'))
  const queries = Array.from(new Set(modelValid ? planned : terms)).slice(0, Math.min(max, 6))
  const searches = queries.map((query) => ({
    query,
    count:
      queries.length === 1
        ? Math.min(max, explicit || (format === 'folder' ? 5 : format === 'split' ? 2 : 1))
        : 1,
  }))
  const title =
    plainLabel(model?.title, 60) ||
    (text || original).slice(0, 60).replace(/^\p{Ll}/u, (c) => c.toUpperCase())
  return { title, format, searches }
}

// The first page remains the selected one. Insert each item explicitly in
// order, outside any Today group that happens to be at the top of the list.
export function insertResults(data: Workspace, spaceId: ID, result: InstantResults) {
  const space = data.spaces.find((sp) => sp.id === spaceId)
  if (!space) return
  const links = result.links
    .filter((link) => webURL(link.url))
    .slice(0, result.format === 'split' ? MAX_PANES : limit)
  if (!links.length) return
  const folderId =
    result.format === 'folder' ? makeFolder(data, { spaceId, zone: 'pinned' }, result.title) : undefined
  const rows = links
    .slice(0, result.format === 'split' ? 1 : limit)
    .map(({ url, title }, index) =>
      openTab(
        data,
        url,
        { spaceId, zone: folderId ? 'pinned' : 'today', folderId, index },
        title,
        false,
      ),
    )
  const first = rows[0]
  if (result.format === 'split' && links.length > 1) {
    first.pages.push(...links.slice(1).map(({ url, title }) => pageFor(url, title)))
    first.weights = first.pages.map(() => 1 / first.pages.length)
  }
  return { first: first.id, folderId, rows }
}
