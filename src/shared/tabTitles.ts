import type { Bookmark, PaneLabel } from './types'
import { displayURL, webURL } from './urls'

// These are display conventions, independent of the optional rename on pin.
// Keep document.title, the saved bookmark, the local log and exports intact.
const home = new Map(
  Object.entries({
    'linkedin.com': 'LinkedIn',
    'amazon.com': 'Amazon',
    'figma.com': 'Figma',
    'notion.so': 'Notion',
    'app.notion.com': 'Notion',
    'twitter.com': 'Twitter',
    'zillow.com': 'Zillow',
    'npr.org': 'NPR',
    'justworks.com': 'Justworks',
    'open.spotify.com': 'Spotify',
    'weather.com': 'Weather.com',
    'cooking.nytimes.com': 'NYT Cooking',
    'aws.amazon.com': 'Amazon Web Services',
    'reddit.com': 'Reddit',
    'docusign.com': 'DocuSign',
    'miro.com': 'Miro',
    'hulu.com': 'Hulu',
    'lever.co': 'Lever',
    'typeform.com': 'Typeform',
    'airtable.com': 'Airtable',
    'app.front.com': 'Front',
  }),
)
const mail = new Map(
  Object.entries({
    inbox: 'Gmail',
    starred: 'Starred',
    snoozed: 'Snoozed',
    sent: 'Sent',
    drafts: 'Drafts',
    imp: 'Important',
    scheduled: 'Scheduled',
    all: 'All',
    spam: 'Spam',
    trash: 'Trash',
  }),
)
const personnel = new Map(
  Object.entries({
    '/directory/org_chart': 'Org Chart',
    '/directory': 'Directory',
    '/calendar': 'Calendar',
    '/vouchers': 'Paystubs',
    '/my_benefits': 'Benefits',
    '/documents': 'Documents',
    '/training': 'Training',
  }),
)
const products = new Map(
  Object.entries({ spreadsheets: 'Sheets', document: 'Docs', presentation: 'Slides', forms: 'Forms' }),
)
const suffix = new Map(
  Object.entries({
    'news.ycombinator.com': ' | Hacker News',
    'robinhood.com': ' | Robinhood',
    'dropbox.com': ' - Dropbox',
    'maps.google.com': ' - Google Maps',
    'docs.github.com': ' - GitHub Docs',
    'netflix.com': ' - Netflix',
    'app.mode.com': ' | Mode',
    'console.cloud.google.com': ' – Google Cloud console',
  }),
)

function without(title: string, ending: string) {
  return title.endsWith(ending) ? title.slice(0, -ending.length) : title
}
const unread = /^\(\d+\+?\)\s/

function simplify(site: URL, title: string) {
  const host = site.hostname.replace(/^www\./, '')
  const path = site.pathname.replace(/\/$/, '') || '/'
  if (path === '/' && home.has(host)) return home.get(host)!
  const ending = suffix.get(host)
  if (ending) return without(title, ending)
  switch (host) {
    case 'linkedin.com':
      return path === '/feed' ? 'LinkedIn' : without(title.replace(unread, ''), ' | LinkedIn')
    case 'mail.google.com': {
      const view = site.hash.slice(1)
      return mail.get(view) ?? (view.startsWith('label/') ? title.split(' - ')[0] : title)
    }
    case 'gmail.com':
      return 'Gmail'
    case 'calendar.google.com': {
      if (path.includes('/r/agenda')) return 'Schedule'
      if (path.includes('/r/')) {
        const i = title.lastIndexOf('Calendar - ')
        return i > 0 ? title.slice(i + 11) : title
      }
      if (/^\/calendar\/u\/\d/.test(path)) return 'Calendar'
      break
    }
    case 'amazon.com':
      return title.replace(/^Amazon\.com\s?:?\.?\s/, '')
    case 'figma.com':
      if (path === '/files/recent') return 'Recently Viewed'
      if (/^\/files?\//.test(path)) return without(title, ' – Figma')
      break
    case 'browserinc.notion.site':
      if (path === '/Arc-Resources-e5dfd3226b2544b0816f6778b32fc6a4') return 'Arc Resources'
      if (path === '/Shortcuts-500ec3b2118b4824986427c32d2aba7e') return 'Shortcuts'
      break
    case 'notion.so':
    case 'app.notion.com':
      return without(title.replace(unread, ''), ' | Notion').replace(
        ' – The all-in-one workspace for your notes, tasks, wikis, and databases.',
        '',
      )
    case 'en.wikipedia.org':
      if (path.startsWith('/wiki/Main_Page')) return 'Wikipedia'
      if (path.startsWith('/wiki/')) return without(title, ' - Wikipedia')
      break
    case 'twitter.com':
      if (path === '/home') return 'Twitter'
      return without(
        without(title, ' / Twitter').replace(unread, '').replaceAll(' on Twitter', ''),
        ' - Twitter Search',
      )
    case 'drive.google.com':
      if (path.startsWith('/drive/u/')) return without(title, ' - Google Drive')
      break
    case 'docs.google.com':
    case 'spreadsheets.google.com': {
      const product = /^\/([^/]+)\/d\//.exec(path)?.[1]
      const app = product && products.get(product)
      if (app && (host === 'docs.google.com' || app === 'Sheets' || app === 'Forms'))
        return without(title, ' - Google ' + app)
      break
    }
    case 'google.com':
      if (path.startsWith('/gmail/about')) return 'Gmail'
      if (path.startsWith('/search')) return without(title, ' - Google Search')
      if (path.startsWith('/maps/place')) return without(title, ' - Google Maps')
      break
    case 'app.slack.com':
      return title.replace(/^Slack \| /, '').replace(/ \| \d+ new items?/g, '')
    case 'secure.justworks.com':
      return path.startsWith('/account_settings') ? 'Settings' : (personnel.get(path) ?? title)
    case 'open.spotify.com':
      return without(title, ' – Web Player').replace(/^Spotify – /, '')
    case 'meet.google.com':
      if (/^\/[a-z]+-[a-z]+-[a-z]+$/.test(path)) return title.replace(/^Meet - /, '')
      break
    case 'booooooom.com':
      if (path === '/blog/art') return 'Art – BOOOOOOOM!'
      break
    case 'nytimes.com':
      if (/^\/(live\/)?\d{4}\//.test(path)) return without(title, ' - The New York Times')
      if (path.includes('/crosswords')) return title.replace(/ ?- The New York Times$/, '')
      if (path === '/') return without(title, ' - Breaking News, US News, World News and Videos')
      if (/^\/(puzzles|games)\//.test(path))
        return title
          .replace(/ ?- The New York Times/g, '')
          .replace(' - New York Times Number Puzzles', '')
      break
    case 'cooking.nytimes.com':
      return title.replace(' - NYT Cooking', '')
    case 'github.com':
      if (/^\/.+\/pull\/\d/.test(path)) return title.replace(/\s+by\s+[\w.-]+\s+·.*/, '')
      break
    case 'us02web.zoom.us':
      if (path !== '/') return 'Launch Meeting'
      break
    case 'disneyplus.com':
      return 'Disney+'
    case 'reddit.com':
      return title.replace(/\(\d+\) /g, '')
    case 'youtube.com':
      return title.replaceAll(' - YouTube', '')
    case 'miro.com':
      return title.replace(/ ?[,|] Online Whiteboard for Visual Collaboration/g, '')
    case 'hulu.com':
      return path === '/hub/home' ? 'Hulu' : title.replace(/^Hulu \| /, '')
    case 'lever.co':
      return title.split(' |')[0]
    case 'hire.lever.co':
      return title.replace(' –\u00a0Lever Hire', '')
    case 'admin.typeform.com':
      return title.replace(/^Typeform - /, '')
    case 'airtable.com':
      return without(title.replace(/^Airtable - /, ''), ' - Airtable')
    case 'ft.com':
      return title.replace(' | Financial Times', '')
    case 'aa.com':
      return path.startsWith('/homePage.do') ? 'American Airlines' : title.split(' -')[0]
    case 'web.whatsapp.com':
      return 'WhatsApp'
  }
  return title
}

interface Caption {
  url: string
  title: string
  label: string
  host: string
  display: string
}
const memo = new WeakMap<Bookmark, Caption>()

// The Sidebar and Command Bar share a single parse of the live URL.
// Object identity keeps the cache local to the page's lifetime.
export function pageCaption(page: Bookmark) {
  const { url, title } = page
  const saved = memo.get(page)
  if (saved && saved.url === url && saved.title === title) return saved
  const site = webURL(url)
  const display = site ? site.host.replace(/^www\./, '') : displayURL(url)
  const host = site?.hostname.replace(/^www\./, '') ?? ''
  const label =
    (title && title.length <= 4096 && site && simplify(site, title).trim()) || title || display
  const caption = { url, title, label, display, host }
  memo.set(page, caption)
  return caption
}
export function pageLabel(page: Bookmark & { pane?: PaneLabel }) {
  return page.pane?.name || pageCaption(page).label
}
