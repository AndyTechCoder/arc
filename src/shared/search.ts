import { engineRows, engineRow } from './engines'
import { internationalHost, searchText } from './searchTerms'
import { pinQuery } from './folderSearch'
import { fileHint } from './localFile'
import type { Profile, SiteSearch, SearchEngine } from './types'
import { invalidWebPort } from './appLinks'
import {
  ENGINES,
  asAddress,
  fixedAddress,
  hostOf,
  webURL,
  searchOrigin,
  SEARCH_TEMPLATE_LIMIT,
} from './urls'

// Keyword, visible name, search URL and the accent of an active Site Search.
// The keyword belongs to the Profile and can be edited independently.
const engines = [
  ['drive.google.com', 'Google Drive', 'https://drive.google.com/drive/search?q=%s', '#119b59'],
  ['mail.google.com', 'Gmail', 'https://mail.google.com/mail/u/0/#search/%s', '#dd463b'],
  ['maps.google.com', 'Google Maps', 'https://www.google.com/maps/search/%s', '#14845e'],
  [
    'calendar.google.com',
    'Google Calendar',
    'https://calendar.google.com/calendar/u/0/r/search?q=%s',
    '#1a73e8',
  ],
  ['docs.google.com', 'Google Docs', 'https://docs.google.com/document/u/0/?q=%s', '#3986f5'],
  ['dropbox.com', 'Dropbox', 'https://www.dropbox.com/search/personal?query=%s', '#0061ff'],
  ['amazon.com', 'Amazon', 'https://www.amazon.com/s?k=%s', '#c37500'],
  ['github.com', 'GitHub', 'https://github.com/search?q=%s', '#743fc7'],
  ['figma.com', 'Figma', 'https://www.figma.com/files/search?query=%s', '#9952ea'],
  ['x.com', 'X', 'https://x.com/search?q=%s', '#222227'],
  ['twitter.com', 'X', 'https://x.com/search?q=%s', '#222227'],
  ['youtube.com', 'YouTube', 'https://www.youtube.com/results?search_query=%s', '#ff0000'],
  ['wikipedia.org', 'Wikipedia', 'https://en.wikipedia.org/wiki/Special:Search?search=%s', '#515561'],
  ['reddit.com', 'Reddit', 'https://www.reddit.com/search/?q=%s', '#ff4500'],
  ['soundcloud.com', 'SoundCloud', 'https://soundcloud.com/search?q=%s', '#eb5900'],
  ['asana.com', 'Asana', 'https://app.asana.com/0/search?q=%s', '#e85c63'],
  ['linkedin.com', 'LinkedIn', 'https://www.linkedin.com/search/results/all/?keywords=%s', '#0077b5'],
  ['music.apple.com', 'Apple Music', 'https://music.apple.com/us/search?term=%s', '#fa233b'],
  ['open.spotify.com', 'Spotify', 'https://open.spotify.com/search/%s', '#13883e'],
] as const

// A large Switch may have thousands of custom destinations. Build the
// exclusion set once per list, including any renamed provider that
// already uses a site's suggested results host.
export function unclaimedSearches(
  profile: Pick<Profile, 'searches' | 'engineAliases'>,
  offers: SiteSearch[],
) {
  if (!offers.length) return offers
  const keys = new Set<string>()
  const ids = new Set<string>()
  for (const item of [...profile.searches, ...engineRows(profile)]) {
    ids.add(item.id)
    keys.add(item.keyword.toLowerCase())
    keys.add(hostOf(item.template))
  }
  return offers.filter((site) => !ids.has(site.id) && !keys.has(site.keyword))
}

export function builtinSiteName(host: string) {
  return engines.find(([keyword]) => host === keyword)?.[1]
}

export function siteSearches(): SiteSearch[] {
  return engines.map(([keyword, name, template]) => ({
    id: crypto.randomUUID(),
    name,
    keyword,
    template,
  }))
}

// An opt-in scope, separate from the user's editable Site Searches. No
// remote completions or requests are made while a message is being typed.
export const chatSite: SiteSearch = {
  id: 'builtin-chatgpt',
  name: 'ChatGPT',
  keyword: 'chatgpt',
  template: 'https://chatgpt.com/?q=%s',
}

export function fixedKeyword(query: string) {
  return !!query && !/[\s:/@\\]/.test(query) && !asAddress(query)
}

export function fixedShortcut(list: SiteSearch[], query: string) {
  if (!query) return
  const value = query.toLowerCase()
  const site = list.find((s) => !s.inactive && s.keyword.toLowerCase() === value)
  // Never substitute a shortcut for an explicit web address.
  if (!site || site.template.includes('%s') || !fixedKeyword(query)) return
  const url = fixedAddress(site.template)
  return url ? { url, title: site.name } : undefined
}

// The list of seeded Sites and its prefix order are independent of
// the installed engines. A stock engine claims its complete keyword.
// An explicitly edited shortcut can also complete from a prefix.
export function matchProfileSite(profile: Profile, query: string, chat = false) {
  const ordinary = matchSite(profile.searches, query, chat)
  if (!query || /\s/.test(query)) return ordinary
  const key = query.toLowerCase().replace(/^www\./, '')
  if (!key || ordinary?.keyword === key || fixedShortcut(profile.searches, query)) return ordinary
  if (!profile.engineAliases && !key.includes('.')) return ordinary
  const providers = engineRows(profile)
  const exact = providers.find((site) => site.keyword === key)
  if (exact) return exact
  if (ordinary) return ordinary
  return providers.find((site) => profile.engineAliases?.[site.engine] && site.keyword.startsWith(key))
}

export function availableSite(profile: Profile, id: string, template: string) {
  return (
    profile.searches.some((s) => !s.inactive && s.id === id && s.template === template) ||
    (id.startsWith('builtin-engine-') &&
      engineRows(profile).some((s) => s.id === id && s.template === template))
  )
}

// A Site Search draft belongs to the provider the user chose. A second
// window can disable the shortcut or change its address mid-composition.
export function currentSite(profile: Profile, site: SiteSearch) {
  return site === chatSite || availableSite(profile, site.id, site.template)
}

export function matchSite(list: SiteSearch[], query: string, chat = false) {
  if (!query || /\s/.test(query)) return
  const value = query.toLowerCase().replace(/^www\./, '')
  if (!value) return
  const exact = list.find((site) => !site.inactive && site.keyword.toLowerCase() === value)
  if (exact) return exact.template.includes('%s') ? exact : undefined
  return (
    (chat && (value === 'gpt' || (value.length >= 3 && 'chatgpt'.startsWith(value)))
      ? chatSite
      : undefined) ??
    list.find(
      (site) =>
        !site.inactive &&
        site.template.includes('%s') &&
        site.keyword
          .toLowerCase()
          .replace(/^www\./, '')
          .startsWith(value),
    )
  )
}

export function siteColor(site: SiteSearch) {
  if (site === chatSite) return '#75a99c'
  const host = hostOf(site.template)
  if (host === 'google.com' && !/^\/maps(?:\/|$)/.test(webURL(site.template)?.pathname ?? '')) return
  return engines.find(([, , template]) => host === hostOf(template))?.[3]
}

// Find a common ink rather than averaging distinct fields of color.
// Downweight antialiasing and leave white backing tiles out of the vote.
export function faviconColor(pixels: Uint8ClampedArray) {
  const palette = new Map<number, { weight: number; channels: number[] }>()
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2],
      alpha = pixels[i + 3]
    if (alpha < 96 || Math.min(r, g, b) > 230) continue
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    const bin = palette.get(key) ?? { weight: 0, channels: [0, 0, 0] }
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    const weight = alpha * (1 + chroma / 85)
    bin.weight += weight
    for (let c = 0; c < 3; c++) bin.channels[c] += pixels[i + c] * weight
    palette.set(key, bin)
  }
  const main = Array.from(palette.values()).sort((a, b) => b.weight - a.weight)[0]
  if (!main) return
  const rgb = main.channels.map((value) => value / main.weight)
  // Keep the white type legible even with bright yellow or cyan artwork.
  const [r, g, b] = rgb.map((x) => (x <= 10 ? x / 3294.6 : ((x / 255 + 0.055) / 1.055) ** 2.4))
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const scale = luminance > 0.18 ? Math.sqrt(0.18 / luminance) : 1
  return (
    '#' +
    rgb
      .map((c) =>
        Math.round(c * scale)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

// The first local build seeded exactly these four shortcuts. Leave edited
// profiles alone rather than adding back engines the user removed.
export function upgradeSearches(profile: Profile) {
  if (profile.defaultSearchId !== undefined || profile.searches.length !== 4) return
  const old = ['youtube', 'wiki', 'github', 'gpt']
  const expected = [engines[11][2], engines[12][2], engines[7][2], 'https://chatgpt.com/?q=%s']
  if (
    profile.searches.every(
      (s, i) =>
        s.keyword === old[i] &&
        s.template === expected[i] &&
        s.name === ['YouTube', 'Wikipedia', 'GitHub', 'ChatGPT'][i],
    )
  )
    profile.searches = siteSearches()
}

export { popularAddress } from './topDomains'

export function completeAddress(input: string, url?: string) {
  if (!url || !input || input.length > 256 || /\s/.test(input)) return ''
  const address = webURL(url)
  if (!address) return ''
  // Inline fill only a host and path. A query, token or fragment in a
  // prior address should not be inserted into the text field unexpectedly.
  const typed = input.toLowerCase()
  const raw = address.host + (address.pathname === '/' ? '' : address.pathname)
  const value = [raw.replace(/^www\./i, ''), raw, address.protocol + '//' + raw].find((h) =>
    h.toLowerCase().startsWith(typed),
  )
  return value?.slice(input.length) ?? ''
}

// Suggestions abbreviate the host for display. Before turning one into
// editable text, restore any prefix needed to keep the same origin. Only
// prepend to the visible text. An inline suffix deliberately omits the
// visit's query and fragment, even when the stored URL contains both.
export function editableAddress(value: string, url?: string) {
  const saved = url && webURL(url)
  if (!saved || webURL(value)) return value
  const inferred = asAddress(value)
  if (inferred && webURL(inferred)?.origin === saved.origin) return value
  const host = value.split(/[/?#]/, 1)[0].toLowerCase()
  if (saved.host === host) return saved.protocol + '//' + value
  if (saved.host === 'www.' + host) return saved.protocol + '//www.' + value
  return value
}

export function validateSearch(profile: Profile, draft: SiteSearch) {
  const result = {
    ...draft,
    name: draft.name.trim(),
    keyword: draft.keyword.toLowerCase().trim(),
    template: draft.template.trim(),
  }
  const { keyword, template } = result
  if (!result.name || !keyword || /\s/.test(keyword)) return 'Use a name and a shortcut without spaces.'
  // Match the Arc importer in both editors. HTML maxLength silently
  // clips pasted URLs and can drop a final %s, changing the destination.
  if (result.name.length > 80) return 'Use a name with 80 characters or fewer.'
  if (keyword.length > 80) return 'Use a shortcut with 80 characters or fewer.'
  if (template.length > SEARCH_TEMPLATE_LIMIT)
    return 'Use a URL with ' + SEARCH_TEMPLATE_LIMIT + ' characters or fewer.'
  if (
    profile.searches.some((s) => s.keyword === keyword && s.id !== result.id) ||
    engineRows(profile).some((row) => profile.engineAliases?.[row.engine] && row.keyword === keyword)
  )
    return 'That shortcut is already in use.'
  if (template.includes('%s')) {
    if (!webURL(template.replaceAll('%s', 'test')))
      return 'Include %s in a web address where the search terms should go.'
  } else {
    if (!fixedAddress(template)) return 'Use a web address. Add %s to include search terms.'
    if (!fixedKeyword(keyword)) return 'Choose a shortcut that isn’t a web address.'
  }
  if (profile.defaultSearchId === result.id) {
    const existing = profile.searches.find((s) => s.id === result.id)
    if (
      !existing ||
      result.inactive ||
      !searchOrigin(template) ||
      searchOrigin(template) !== searchOrigin(existing.template)
    )
      return 'Choose another default search engine before changing this site’s address.'
  }
  return result
}

export function defaultChoice(profile: Profile) {
  if (profile.extensionSearch) return 'extension:' + profile.extensionSearch.id
  return profile.defaultSearchId !== undefined ? 'site:' + profile.defaultSearchId : profile.engine
}

export function chooseEngine(profile: Profile, value: string, expectedTemplate?: string) {
  // A controlled selection is replaced in the main process after review.
  if (profile.extensionSearch) return false
  if (Object.hasOwn(ENGINES, value)) {
    if (!engineRow(profile, value as SearchEngine)) return false
    profile.engine = value as SearchEngine
    delete profile.defaultSearchId
    return true
  }
  if (!value.startsWith('site:')) return false
  const site = profile.searches.find((s) => s.id === value.slice(5))
  if (
    !site ||
    site.inactive ||
    (expectedTemplate !== undefined && expectedTemplate !== site.template) ||
    !searchOrigin(site.template)
  )
    return false
  profile.defaultSearchId = site.id
  return true
}

export function setSearchActive(profile: Profile, id: string, active: boolean) {
  const site = profile.searches.find((s) => s.id === id)
  if (!site || profile.defaultSearchId === id) return
  if (active) delete site.inactive
  else site.inactive = true
}

export function removeSearch(profile: Profile, id: string) {
  if (profile.defaultSearchId !== id) profile.searches = profile.searches.filter((s) => s.id !== id)
}

// An intranet device may be the leading local completion long before
// the typed prefix looks like an address. Match only a host prefix, never
// a page title, an arbitrary search term or a partial URL path.
export function devicePrefix(input: string, url: string) {
  if (!input || /\s/.test(input)) return false
  const label = searchText(input)
    .split(/[/?#]/, 1)[0]
    .replace(/[。．｡]/g, '.')
  if (!label) return false
  const host = webURL(url)?.hostname.replace(/\.$/, '')
  if (
    !host ||
    (host.includes('.') && !/\.(?:localhost|local|lan)$|^(?:\d{1,3}\.){3}\d{1,3}$/.test(host))
  )
    return false
  return (
    host.startsWith(label) ||
    host.replace(/^www\./, '').startsWith(label) ||
    internationalHost(url).startsWith(label)
  )
}

// Check at both ends of the bridge. Browser-local input must not reach
// a remote suggestion provider even when the Profile has opted in.
export function suggestionText(value: string) {
  if (typeof value !== 'string' || value.length > 140) return false
  const query = value.trim()
  return (
    query.length >= 2 &&
    !pinQuery(query) &&
    !fileHint(query) &&
    !invalidWebPort(query) &&
    // While an IPv6 literal is being typed, the closing bracket may be
    // missing and asAddress cannot recognize it as a destination yet.
    !/^\[[a-f\d]{0,4}(?::|$)/i.test(query) &&
    !/^(?:[a-z][\w+.-]*:|\/)|[@\\\p{Cc}]/iu.test(query) &&
    !asAddress(query)
  )
}

export function offersSuggestions(profile: Profile) {
  return (
    !profile.extensionSearch &&
    profile.defaultSearchId === undefined &&
    ['Google', 'Bing', 'DuckDuckGo'].includes(profile.engine)
  )
}

export function upsertSearch(profile: Profile, draft: SiteSearch) {
  // Another Profile window can change the default while an editor is open.
  const result = validateSearch(profile, draft)
  if (typeof result === 'string') return
  const index = profile.searches.findIndex((s) => s.id === result.id)
  if (index < 0) profile.searches.push(result)
  else profile.searches[index] = result
}
