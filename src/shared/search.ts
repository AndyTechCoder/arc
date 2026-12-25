import type { Profile, SiteSearch, SearchEngine } from './types'
import { ENGINES, hostOf, webURL, searchOrigin } from './urls'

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
    list.find((site) => !site.inactive && site.keyword.toLowerCase() === value) ??
    (chat && (value === 'gpt' || (value.length >= 3 && 'chatgpt'.startsWith(value)))
      ? chatSite
      : undefined) ??
    list.find(
      (site) =>
        !site.inactive &&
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

// Longer prefixes can disambiguate another destination. These are public
// host names, grouped by purpose. They are suggestions, never preloads.
// Short links, tracking services, domain resellers and parked sites don't
// belong in this list even when frequently linked from the public web.
const additionalDomains = `
twitter.com web.whatsapp.com telegram.org discord.gg quora.com mastodon.social
nextdoor.com snapchat.com weibo.com wechat.com qq.com line.me naver.com yandex.com
flickr.com imgur.com pixabay.com pexels.com unsplash.com shutterstock.com gettyimages.com
istockphoto.com giphy.com imgflip.com tenor.com deviantart.com artstation.com pixiv.net
blogger.com substack.com wordpress.org wordpress.com wix.com weebly.com squarespace.com
ghost.org livejournal.com linktr.ee patreon.com kickstarter.com indiegogo.com gofundme.com
archive.org archiveofourown.org scribd.com gutenberg.org wikimedia.org wiktionary.org
wikihow.com wikisource.org worldcat.org loc.gov britannica.com dictionary.com
merriam-webster.com cambridge.org wordreference.com thesaurus.com deepl.com duolingo.com
grammarly.com languagetool.org

bandcamp.com last.fm deezer.com pandora.com tidal.com genius.com music.amazon.com
podcasts.apple.com shazam.com ticketmaster.com billboard.com rollingstone.com pitchfork.com
max.com hulu.com disneyplus.com disney.com paramountplus.com peacocktv.com primevideo.com
tv.apple.com plex.tv crunchyroll.com dailymotion.com rottentomatoes.com letterboxd.com
eventbrite.com fandom.com variety.com hollywoodreporter.com tmz.com people.com epicgames.com
store.steampowered.com steamcommunity.com playstation.com xbox.com nintendo.com ea.com
ign.com minecraft.net speedrun.com itch.io unity.com unrealengine.com gog.com poki.com
chess.com lichess.org nba.com nfl.com nhl.com mlb.com fifa.com uefa.com goal.com
formula1.com strava.com bleacherreport.com cbssports.com

slides.google.com forms.google.com classroom.google.com keep.google.com chat.google.com
contacts.google.com books.google.com scholar.google.com support.google.com cloud.google.com
blog.google developers.google.com flights.google.com earth.google.com microsoft365.com
onedrive.live.com sharepoint.com outlook.office.com teams.microsoft.com outlook.live.com
support.microsoft.com azure.com learn.microsoft.com support.apple.com developer.apple.com
apps.apple.com webex.com zoom.com evernote.com box.com miro.com airtable.com clickup.com
monday.com todoist.com calendly.com surveymonkey.com typeform.com prezi.com slideshare.net
zendesk.com intercom.com mailchimp.com intuit.com workday.com glassdoor.com indeed.com
docusign.com upwork.com fiverr.com

android.com firebase.google.com expo.dev godotengine.org python.org ruby-lang.org
rust-lang.org go.dev swift.org kotlinlang.org php.net nodejs.org typescriptlang.org
react.dev vuejs.org angular.dev nextjs.org vite.dev web.dev tailwindcss.com svelte.dev
rails.org opencv.org tensorflow.org pytorch.org huggingface.co kaggle.com anthropic.com
claude.ai perplexity.ai gemini.google.com copilot.microsoft.com notebooklm.google cursor.com
lovable.dev replit.com codesandbox.io developer.chrome.com chromium.org webkit.org
caniuse.com git-scm.com gnu.org linux.org ubuntu.com debian.org fedoraproject.org
archlinux.org kernel.org brew.sh vim.org visualstudio.com code.visualstudio.com
jetbrains.com nginx.org apache.org mysql.com postgresql.org mongodb.com redis.io sqlite.org
supabase.com digitalocean.com aws.amazon.com oracle.com ibm.com redhat.com heroku.com
railway.com sentry.io elastic.co fastly.com godaddy.com namecheap.com pypi.org
readthedocs.io sourceforge.net w3.org ietf.org iana.org icann.org opensource.org
creativecommons.org w3schools.com geeksforgeeks.org leetcode.com hackerrank.com
freecodecamp.org

theguardian.com bloomberg.com businessinsider.com wsj.com ft.com economist.com forbes.com
apnews.com ap.org time.com vox.com politico.com theatlantic.com newyorker.com newsweek.com
cbsnews.com nbcnews.com abcnews.go.com usatoday.com foxnews.com latimes.com bostonglobe.com
sfgate.com nypost.com boston.com nydailynews.com huffpost.com pbs.org buzzfeed.com
telegraph.co.uk independent.co.uk dailymail.co.uk thetimes.co.uk standard.co.uk sky.com
channel4.com cbc.ca theglobeandmail.com abc.net.au smh.com.au news.com.au aljazeera.com
euronews.com dw.com lemonde.fr lefigaro.fr leparisien.fr radiofrance.fr francetvinfo.fr
elpais.com elmundo.es lavanguardia.com marca.com abc.es rtve.es corriere.it repubblica.it
spiegel.de zeit.de welt.de zdf.de bild.de nu.nl nos.nl globo.com clarin.com uol.com.br
detik.com hindustantimes.com indiatimes.com indianexpress.com ndtv.com scmp.com nhk.or.jp
nikkei.com news.yahoo.com finance.yahoo.com msn.com aol.com google.co.uk yahoo.co.jp
engadget.com arstechnica.com gizmodo.com cnet.com tomshardware.com techradar.com zdnet.com
digitaltrends.com macrumors.com 9to5mac.com androidauthority.com xda-developers.com
howtogeek.com mashable.com

walmart.com target.com bestbuy.com costco.com homedepot.com lowes.com craigslist.org ebay.de
rakuten.co.jp alibaba.com aliexpress.com amazon.co.uk amazon.ca amazon.de amazon.fr
amazon.es amazon.co.jp amazon.in amazon.it amazon.com.au amazon.com.br mercadolibre.com
rei.com ikea.com lego.com macys.com kohls.com hm.com nike.com adidas.com zara.com uniqlo.com
lululemon.com nordstrom.com sephora.com samsung.com sony.com huawei.com hp.com dell.com
lenovo.com lg.com intel.com nvidia.com amd.com logitech.com t-mobile.com att.com verizon.com
ups.com usps.com fedex.com dhl.com walgreens.com cvs.com chase.com bankofamerica.com
capitalone.com wellsfargo.com americanexpress.com visa.com mastercard.com fidelity.com
vanguard.com wise.com investopedia.com marketwatch.com morningstar.com nasdaq.com yelp.com
allrecipes.com epicurious.com doordash.com grubhub.com tripadvisor.com hotels.com
skyscanner.com agoda.com lyft.com united.com delta.com aa.com amtrak.com getyourguide.com
opentable.com zillow.com realtor.com redfin.com trustpilot.com groupon.com

arxiv.org nature.com nih.gov ncbi.nlm.nih.gov pubmed.ncbi.nlm.nih.gov researchgate.net
sciencedirect.com springer.com oup.com wiley.com plos.org science.org sciencedaily.com
scientificamerican.com nationalgeographic.com scholarpedia.org mdpi.com academia.edu doi.org
jstor.org ieee.org harvard.edu stanford.edu mit.edu berkeley.edu cornell.edu ox.ac.uk
cam.ac.uk ucla.edu upenn.edu utexas.edu hbr.org statista.com ted.com edx.org udacity.com
quizlet.com chegg.com brilliant.org mathworks.com overleaf.com desmos.com codecademy.com
weather.gov accuweather.com nasa.gov esa.int usgs.gov noaa.gov nps.gov who.int webmd.com
healthline.com mayoclinic.org psychologytoday.com bmj.com fda.gov cdc.gov usa.gov usda.gov
state.gov ca.gov whitehouse.gov sec.gov ftc.gov canada.ca gov.uk service-public.fr cnil.fr
europa.eu un.org unesco.org unicef.org worldbank.org oecd.org iso.org change.org
`
  .trim()
  .split(/\s+/)

// Index by the first two characters on startup. A keystroke then checks
// only a handful of candidates. Keep the earlier host for an ambiguous
// prefix (e.g. 'twit' -> Twitch, 'twitt' -> Twitter).
const hostsByPrefix = new Map<string, string[]>()
const exactHosts = new Set<string>()
for (const host of [...domains, ...additionalDomains]) {
  const prefix = host.slice(0, 2)
  const list = hostsByPrefix.get(prefix) ?? []
  list.push(host)
  hostsByPrefix.set(prefix, list)
  exactHosts.add(host)
}

export function popularAddress(query: string) {
  const q = query.toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]{1,60}$/.test(q) || q.includes('..')) return
  if (exactHosts.has(q)) return
  const host = hostsByPrefix.get(q.slice(0, 2))?.find((h) => h.startsWith(q))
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
  return profile.defaultSearchId !== undefined ? 'site:' + profile.defaultSearchId : profile.engine
}

export function chooseEngine(profile: Profile, value: string, expectedTemplate?: string) {
  if (Object.hasOwn(ENGINES, value)) {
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

export function offersSuggestions(profile: Profile) {
  return (
    profile.defaultSearchId === undefined && ['Google', 'Bing', 'DuckDuckGo'].includes(profile.engine)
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
