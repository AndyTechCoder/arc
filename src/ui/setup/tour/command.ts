import type { Stage } from './stage'
import { icon, type SiteIcon } from './sidebar'
import { searchFrame } from './timeline'

type Symbol = SiteIcon | 'search' | 'clock' | 'globe' | 'help' | 'command' | 'google'
type Result = [Symbol, string, string?, string?]
const tab = 'Switch to Tab'
const hotels: Result = ['travel', 'Top 10 Hotels in Rome', tab]
const gettingStarted: Result = ['command', 'Getting Started']
const video: Result = [
  'youtube',
  'Arc Browser | Getting Started',
  undefined,
  'youtube.com/playli…48zztnhcud99wndzzi',
]
const history: Result = ['clock', 'Getting Started', undefined, 'arc.net/welcome-to-arc']
const google: Result = ['google', 'Google', undefined, 'get.google.com']
const matches: Record<string, Result[]> = {
  '': [
    ['youtube', 'YouTube', tab],
    ['travel', 'Hotel de Russie', tab],
    ['note', 'This Week', 'Work'],
    hotels,
    ['help', 'Ask Question'],
  ],
  g: [
    hotels,
    video,
    ['globe', 'Google Calendar', tab],
    ['google', 'Sign in - Google Accounts', undefined, 'accounts.google.c…servicelogin'],
    ['search', 'g'],
  ],
  ge: [video, google, ['search', 'ge'], history, gettingStarted],
  get: [history, gettingStarted, google, video, ['search', 'get']],
  gett: [video, gettingStarted, ['search', 'gett'], history, ['search', 'getty museum']],
}
function symbol(s: Stage, name: Symbol, x: number, y: number, selected = false, input = false) {
  const box = name === 'help' || name === 'command'
  const color = box ? '#67676b' : selected ? 'white' : '#39393b'
  s.ctx.save()
  s.ctx.translate(x, y)
  if (input) s.ctx.scale(1.05, 1.05)
  else if (box || (selected && name !== 'clock'))
    s.box(-11.5, -11.5, 23, 23, 4, selected ? 'white' : '#eaeaec')
  switch (name) {
    case 'clock':
      s.path('M-5.3 0a5.3 5.3 0 1 1 10.6 0a5.3 5.3 0 1 1-10.6 0M0-3.1V0L2 1.6', color, 1.2)
      break
    case 'search':
      s.path('M-5 -1a4.25 4.25 0 1 1 8.5 0a4.25 4.25 0 1 1-8.5 0M2.6 2l3 3', color, 1.25)
      break
    case 'help':
      s.path(
        'M-5.4 0a5.4 5.4 0 1 1 10.8 0a5.4 5.4 0 1 1-10.8 0 M-1.6-1.6C-1.6-4 3-3.4 1.6-1Q1-.4 0 .6M0 2.8v.1',
        color,
        1.05,
      )
      break
    case 'command':
      s.path('M-5.4 0a5.4 5.4 0 1 1 10.8 0a5.4 5.4 0 1 1-10.8 0M2.5-2.5L-1-.9L-2.5 2.5L1 1Z', color, 1)
      break
    case 'globe':
      s.path(
        'M-5.4 0a5.4 5.4 0 1 1 10.8 0a5.4 5.4 0 1 1-10.8 0M-5.2 0H5.2 M0-5.4Q-4 0 0 5.4Q4 0 0-5.4',
        color,
        1,
      )
      break
    case 'google':
      s.path('M-3.8 0A3.8 3.8 0 0 0 2.8 2.6', '#34a853', 1.7)
      s.path('M-3.8 0A3.8 3.8 0 0 1 2.4-3', '#ea4335', 1.7)
      s.path('M-3.6 -1.4A3.8 3.8 0 0 0-3.6 1.4', '#fbbc04', 1.7)
      s.path('M2.8 2.6Q3.8 1.5 3.8 0H.6', '#4285f4', 1.7)
      break
    default:
      icon(s, name, 0, 0, input ? 14.5 : 12.5, '#6947bb')
  }
  s.ctx.restore()
}

export function search(s: Stage, f: number) {
  const { text, results, caret, hover } = searchFrame(f)
  const list = matches[results]
  s.ctx.save()
  s.ctx.translate(121, 142)
  s.shadow(85, 25, () => s.box(0, 0, 718, 307, 11, '#f5f5f5', '#00000018'), 0.48)
  s.box(11, 59.5, 696, 0.6, 0, '#00000012')
  symbol(s, results ? list[0][0] : 'search', 29.5, 30, false, true)
  s.text(text || 'Search or Enter URL...', 48.25, 30.5, 16, 550, text ? '#313133' : '#b8b8ba')
  if (caret) s.box([48.75, 58, 67.5, 74, 79.5][text.length], 20.25, 1.15, 19.5, 0, '#141416')
  s.shadow(12, 2, () => s.box(675, 19, 22, 22, 11, '#fcfcfc'), 0.18)
  s.box(679.75, 23.75, 12.5, 12.5, 6.25, 'transparent', '#67686c', 1.25)
  s.text('i', 686, 30.5, 9, 800, '#67686c', 'center')
  s.box(9, 65.5, 700, 43, 5.5, '#b29de2')
  list.forEach(([glyph, title, action, detail], i) => {
    const y = 87 + 47 * i
    const selected = i === 0
    symbol(s, glyph, 29.5, y, selected)
    s.text(title, 48.5, y + 1, 12.5, 555, selected ? 'white' : '#2f2f32')
    if (detail) {
      const after = 49.5 + s.ctx.measureText(title).width
      s.text(' — ' + detail, after, y + 1, 12.5, 535, selected ? '#ffffff9c' : '#a6a6a6')
    }
    if (action) {
      s.text(action, 666, y + 0.5, 12, 535, selected ? 'white' : '#a7a7a7', 'right')
      s.box(674, y - 11.5, 23, 23, 4, selected ? 'white' : '#eaeaec')
      s.path('M680 ' + y + 'h11m-5-5 5 5-5 5', selected ? '#b29de2' : '#76767b', 1.6)
    }
    if (selected && hover) s.path('M682 83l8 8 M690 83l-8 8', '#5b467b', 1.25)
  })
  s.ctx.restore()
}
