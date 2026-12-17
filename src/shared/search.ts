import type { Profile, SiteSearch } from './types'
import { hostOf, webURL } from './urls'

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

export function matchSite(list: SiteSearch[], query: string, chat = false) {
  if (!query || /\s/.test(query)) return
  const value = query.toLowerCase().replace(/^www\./, '')
  if (!value) return
  return (
    list.find((site) => site.keyword.toLowerCase() === value) ??
    (chat && (value === 'gpt' || (value.length >= 3 && 'chatgpt'.startsWith(value)))
      ? chatSite
      : undefined) ??
    list.find((site) =>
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
  return engines.find(([, , template]) => host === hostOf(template))?.[3]
}

// The first local build seeded exactly these four shortcuts. Leave edited
// profiles alone rather than adding back engines the user removed.
export function upgradeSearches(profile: Profile) {
  if (profile.searches.length !== 4) return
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

// Common addresses are completed locally. A completion does not prefetch
// the suggested site, look up its favicon, or send keystrokes to a server.
const domains = `
google.com youtube.com facebook.com instagram.com reddit.com github.com
amazon.com wikipedia.org gmail.com twitch.tv x.com netflix.com linkedin.com
apple.com icloud.com discord.com spotify.com yahoo.com bing.com live.com
office.com microsoft.com outlook.com notion.so slack.com docker.com zoom.us
openai.com chatgpt.com pinterest.com news.ycombinator.com arc.net
figma.com canva.com dribbble.com behance.net soundcloud.com medium.com
producthunt.com stackoverflow.com stackexchange.com npmjs.com dev.to
mail.google.com calendar.google.com maps.google.com docs.google.com
drive.google.com photos.google.com meet.google.com sheets.google.com
translate.google.com news.google.com music.youtube.com en.wikipedia.org
whatsapp.com tiktok.com vimeo.com dropbox.com gitlab.com bitbucket.org
vercel.com netlify.com cloudflare.com developer.mozilla.org codepen.io
atlassian.com trello.com linear.app asana.com basecamp.com webflow.com
bbc.com cnn.com nytimes.com washingtonpost.com espn.com imdb.com
goodreads.com adobe.com stripe.com shopify.com ebay.com etsy.com paypal.com
bbc.co.uk reuters.com npr.org theverge.com techcrunch.com wired.com
weather.com airbnb.com booking.com uber.com kayak.com expedia.com
music.apple.com open.spotify.com duckduckgo.com brave.com firefox.com
mozilla.org wolframalpha.com coursera.org udemy.com khanacademy.org
pinterest.co.uk proton.me threads.com bsky.app tumblr.com messenger.com
salesforce.com hubspot.com roblox.com steampowered.com play.google.com
`
  .trim()
  .split(/\s+/)

export function popularAddress(query: string) {
  const q = query.toLowerCase()
  if (!/^[a-z][a-z0-9.-]{1,60}$/.test(q) || q.includes('..')) return
  const host = domains.find((h) => h.startsWith(q) && h !== q)
  return host ? { host, url: 'https://' + host + '/' } : undefined
}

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

export function validateSearch(profile: Profile, draft: SiteSearch) {
  const result = {
    ...draft,
    name: draft.name.trim(),
    keyword: draft.keyword.toLowerCase().trim(),
    template: draft.template.trim(),
  }
  const { keyword, template } = result
  if (!result.name || !keyword || /\s/.test(keyword)) return 'Use a name and a shortcut without spaces.'
  if (profile.searches.some((s) => s.keyword === keyword && s.id !== result.id))
    return 'That shortcut is already in use.'
  if (!template.includes('%s') || !webURL(template.replaceAll('%s', 'test')))
    return 'Include %s in a web address where the search terms should go.'
  return result
}

export function upsertSearch(profile: Profile, result: SiteSearch) {
  const index = profile.searches.findIndex((s) => s.id === result.id)
  if (index < 0) profile.searches.push(result)
  else profile.searches[index] = result
}
