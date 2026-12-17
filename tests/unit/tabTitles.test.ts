import test from 'node:test'
import assert from 'node:assert/strict'
import { pageLabel } from '../../src/shared/tabTitles'
import { bookmark, pageFor, tabFor, titleOf } from '../../src/shared/workspace'

const documents = [
  ['www.linkedin.com/in/users/j', '(24+) Profile | LinkedIn', 'Profile'],
  ['mail.google.com/mail/u/2/#inbox', 'Inbox (340)', 'Gmail'],
  ['gmail.com/mail', 'Inbox', 'Gmail'],
  ['calendar.google.com/calendar/u/1/r/week', 'Google Calendar - Week of May 12', 'Week of May 12'],
  ['amazon.com/books', 'Amazon.com: Notebooks', 'Notebooks'],
  ['news.ycombinator.com/news', 'Y Combinator | Hacker News', 'Y Combinator'],
  ['figma.com/file/abc/title', 'Brand – Figma', 'Brand'],
  ['browserinc.notion.site/Arc-Resources-e5dfd3226b2544b0816f6778b32fc6a4', 'Notion', 'Arc Resources'],
  ['notion.so', 'Notion home', 'Notion'],
  ['app.notion.com/doc', '(3+) Notes | Notion', 'Notes'],
  ['en.wikipedia.org/wiki/Jupiter', 'Jupiter - Wikipedia', 'Jupiter'],
  ['twitter.com/guest', '(5) Astronaut on Twitter / Twitter', 'Astronaut'],
  ['drive.google.com/drive/u/3', 'Research - Google Drive', 'Research'],
  ['docs.google.com/presentation/d/s', 'June - Google Slides', 'June'],
  ['spreadsheets.google.com/spreadsheets/d/id', 'Data - Google Sheets', 'Data'],
  ['zillow.com', 'Real estate', 'Zillow'],
  ['npr.org/', 'National Public Radio', 'NPR'],
  ['www.google.com/maps/place/Madrid', 'Madrid - Google Maps', 'Madrid'],
  ['app.slack.com/client/ABC', 'Slack | Threads | 32 new items', 'Threads'],
  ['robinhood.com/stocks', 'Stocks | Robinhood', 'Stocks'],
  ['justworks.com', 'Justworks Home', 'Justworks'],
  ['secure.justworks.com/vouchers', 'Pay history', 'Paystubs'],
  ['dropbox.com/a', 'Archive - Dropbox', 'Archive'],
  ['maps.google.com/', 'Bristol - Google Maps', 'Bristol'],
  ['open.spotify.com/album/1', 'Spotify – Music – Web Player', 'Music'],
  ['meet.google.com/abc-defg-hij', 'Meet - Catch up', 'Catch up'],
  ['weather.com/', 'Forecast', 'Weather.com'],
  ['booooooom.com/blog/art', 'Art', 'Art – BOOOOOOOM!'],
  ['www.nytimes.com/2026/12/12/a', 'France - The New York Times', 'France'],
  ['cooking.nytimes.com/recipes/123', 'Eggs - NYT Cooking', 'Eggs'],
  [
    'github.com/site/docs/pull/219',
    'Add tutorial by sandy-c · Pull Request #219 · site/docs',
    'Add tutorial',
  ],
  ['docs.github.com/en', 'Quick start - GitHub Docs', 'Quick start'],
  ['aws.amazon.com', 'AWS', 'Amazon Web Services'],
  ['us02web.zoom.us/j/2', 'Meeting Link', 'Launch Meeting'],
  ['disneyplus.com/home/', 'Disney', 'Disney+'],
  ['reddit.com/r/books', '(25) Books', 'Books'],
  ['www.youtube.com/watch?v=1', 'Trains - YouTube', 'Trains'],
  ['docusign.com/', 'Sign here', 'DocuSign'],
  ['miro.com/wall', 'A board | Online Whiteboard for Visual Collaboration', 'A board'],
  ['hulu.com/films', 'Hulu | Films', 'Films'],
  ['lever.co/open', 'Engineer | Team', 'Engineer'],
  ['hire.lever.co/abc', 'Hiring –\u00a0Lever Hire', 'Hiring'],
  ['admin.typeform.com/f', 'Typeform - Feedback', 'Feedback'],
  ['typeform.com', 'Forms', 'Typeform'],
  ['netflix.com/browse', 'Films - Netflix', 'Films'],
  ['airtable.com/app', 'Airtable - Research - Airtable', 'Research'],
  ['app.front.com/', 'Email', 'Front'],
  ['ft.com/travel', 'Siena | Financial Times', 'Siena'],
  ['app.mode.com/table', 'Revenue | Mode', 'Revenue'],
  ['console.cloud.google.com/project', 'Studio – Google Cloud console', 'Studio'],
  ['aa.com/reservations', 'Flights - Book tickets', 'Flights'],
  ['web.whatsapp.com', '(32) Conversations', 'WhatsApp'],
]

test('all 52 site conventions apply to labels without changing the stored page or bookmark', () => {
  assert.equal(documents.length, 52)
  for (const [location, title, expected] of documents) {
    const url = 'https://' + location
    const page = pageFor(url, title)
    assert.equal(pageLabel(page), expected, location)
    assert.equal(bookmark(page).title, title)
    assert.equal(page.url, url)
  }
})

test('exact paths, fragments, related labels, missing titles and unrecognised hosts stay separate', () => {
  for (const [location, title, expected] of [
    ['calendar.google.com/calendar/u/0/r/agenda', 'Calendar', 'Schedule'],
    ['mail.google.com/mail/u/1/#label/Art', 'Art - Inbox - Gmail', 'Art'],
    ['mail.google.com/mail/u/1/#starred', 'Important mail', 'Starred'],
    ['mail.google.com/mail/u/1/#inbox/thread', 'Conversation - Gmail', 'Conversation - Gmail'],
    ['google.com/search?q=rail', 'rail - Google Search', 'rail'],
    ['docs.google.com/document/d/1', 'Resume - Google Docs', 'Resume'],
    ['docs.google.com/other', 'Resume - Google Docs', 'Resume - Google Docs'],
    ['figma.com/files/recent', 'Recent – Figma', 'Recently Viewed'],
    ['figma.com/design/1', 'A – Figma', 'A – Figma'],
    ['notion.so.attacker.example/', '(9) News | Notion', '(9) News | Notion'],
    ['bbc.com/news', 'Climate - BBC News', 'Climate - BBC News'],
    ['netflix.com/test', ' - Netflix', ' - Netflix'],
    ['youtube.com/watch?v=q', '', 'youtube.com'],
    ['en.wikipedia.org/about', 'Start - Wikipedia', 'Start - Wikipedia'],
  ])
    assert.equal(pageLabel({ url: 'https://' + location, title }), expected, location)
})

test('a manual name outranks display rules and an in-place navigation invalidates cached text', () => {
  const p = pageFor('https://www.youtube.com/', 'Trains - YouTube')
  const tab = tabFor(p)
  assert.equal(titleOf(tab), 'Trains')
  p.title = 'Travel - YouTube'
  assert.equal(titleOf(tab), 'Travel')
  p.url = 'https://example.org/'
  assert.equal(titleOf(tab), 'Travel - YouTube')
  tab.pages.push(pageFor('https://netflix.com/movie', 'Trip - Netflix'))
  assert.equal(titleOf(tab), 'Travel - YouTube  /  Trip')
  tab.name = 'Weekend'
  assert.equal(titleOf(tab), 'Weekend')
})
