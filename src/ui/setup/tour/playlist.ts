import type { Stage } from './stage'
import { logo } from './sidebar'

const ink = '#121212'
const white = 'white'

function masthead(s: Stage, loaded: boolean) {
  s.box(233, 8, 225, 37, 19, '#f8f8f8', '#d3d3d3')
  s.within(233, 8, 165, 37, () => s.box(0.5, 0.5, 222, 36, 18, white))
  s.box(398, 8, 1, 37, 0, '#d3d3d3')
  s.text('Search', 249, 27, 14, 410, '#888')
  s.box(473, 8, 38, 38, 19, '#f2f2f2')
  if (!loaded) return
  s.path(
    'M25 20H42M25 25H42M25 31H42 M420 24a6.5 6.5 0 1 1 13 0a6.5 6.5 0 1 1-13 0M431 29l5 5',
    ink,
    1.1,
  )
  logo(s, 81, 26, 26)
  s.text('Premium', 97, 27, 21, 770, ink, 'left', undefined, 61)
  s.box(489, 17, 6, 12, 3, ink)
  s.path(
    'M486 25a6 6 0 0 0 12 0 M492 31v3M585 20h13v12h-13ZM598 24l5-3v9l-5-3M589 26h5M591.5 24v4 M632 32Q635 29 635 24a5 5 0 0 1 10 0Q645 29 648 32ZM639 35h2',
    ink,
    1.15,
  )
  s.box(679, 11, 30, 30, 15, '#bc9e74')
  s.within(
    679,
    11,
    30,
    30,
    () => {
      s.box(7, 15, 16, 19, 8, '#305067')
      s.box(10, 6, 10, 12, 5, '#e1c49b')
      s.box(10, 5, 10, 5, 3, '#21161b')
    },
    15,
  )
}

// Reuse the same artwork in the cover and the list. These are small
// original illustrations, with no video player or remote thumbnails.
function cover(s: Stage, i: number, x: number, y: number, width: number) {
  s.ctx.save()
  s.ctx.translate(x, y)
  s.ctx.scale(width / 315, width / 315)
  s.within(
    0,
    0,
    315,
    177,
    () => {
      s.box(0, 0, 315, 177, 0, '#2f38ff')
      s.text('✧', 15, 24, 16, 530, '#ced4ff')
      s.text(['A Quick Tour', 'Spaces &', 'Setting up Arc'][i], 15, 64, 18.5, 900, white)
      s.text(['of Arc Basics', 'Profiles', 'for iPhone'][i], 15, 81, 18.5, 900, white)
      s.text('THE BROWSER COMPANY', 15, 97, 5, 600, '#d1d1ff')
      s.path('M54 106Q48 132 72 140M70 135l2 5-6 2', '#1426bd', 1)
      s.shadow(11, 3, () => s.box(177, 21, 166, 182, 5, ['#fba98a', '#b79ac9', '#a3ccff'][i]))
      s.box(236, 24, 98, 173, 3, '#f5f5f4')
      for (let j = 0; j < 3; j++) s.box(181 + j * 5, 26, 3, 3, 1.5, ['#e65d50', '#fbc347', '#6fa949'][j])
      s.box(181, 36, 51, 7, 2, '#1414221a')
      for (let j = 0; j < 8; j++) {
        const y = 52 + j * 15
        if (j === 0) s.box(180, 49, 53, 11, 3, '#ffffff90')
        s.box(184, y, 5, 5, 2, ['#3486cd', '#222', '#fbf3ef', '#606060'][j % 4])
        s.box(193, y + 1, 19 + (j % 4) * 5, 2.4, 1, '#563c3d86')
        s.box(248, y - 6, 9, 9, 4.5, '#5797c6')
        s.box(265, y - 5, 24 + (j % 3) * 7, 2, 1, '#616162')
        s.box(265, y, 44, 2, 1, '#c7c7c7')
      }
      if (i === 2) {
        s.box(148, 20, 98, 176, 12, ink)
        s.box(152, 24, 90, 168, 9, '#b3bde1')
        s.box(183, 28, 28, 7, 4, ink)
        for (let n = 0; n < 6; n++) s.box(159, 52 + 19 * n, 76, 15, 5, '#fff9')
      } else {
        s.within(
          86,
          92,
          101,
          101,
          () => {
            s.box(0, 0, 101, 101, 0, '#d9b795')
            s.box(24, 7, 53, 94, 27, i ? '#4a2d24' : '#946341')
            s.box(32, 14, 38, 46, 19, '#ffd3b4')
            s.box(31, 11, 38, 12, 7, '#704f39')
            s.path('M41 32h2 M58 32h2 M45 44Q51 49 57 44', '#53362e', 2.2)
            s.box(18, 58, 66, 65, 28, '#171725')
          },
          51,
        )
        s.box(86, 92, 101, 101, 51, 'transparent', white)
      }
    },
    10,
  )
  s.ctx.restore()
}

const videos = [
  ['A Quick Tour of Arc Basics', '197K views • 1 year ago', '3:16'],
  ['Setting up Spaces & Profiles', '41K views • 10 months ago', '11:50'],
  ['Welcome to Arc for iPhone', '43K views • 5 months ago', '4:03'],
]

export function playlist(s: Stage, loaded: boolean) {
  s.box(0, 0, 736, 582, 0, white)
  masthead(s, loaded)
  s.box(0, 53, 736, 271, 0, '#171a6c')
  if (loaded) {
    const glow = s.ctx.createRadialGradient(590, 180, 4, 590, 180, 289)
    glow.addColorStop(0, '#98849e')
    glow.addColorStop(0.52, '#534984')
    glow.addColorStop(1, '#262b991f')
    s.ctx.fillStyle = glow
    s.ctx.fillRect(0, 53, 736, 271)
    cover(s, 0, 31, 76, 315)
  }
  if (loaded) s.text('Arc Browser | Getting Started', 368, 116, 25, 755, white, 'left', undefined, 337)
  else {
    s.text('Arc Browser | Getting', 368, 97, 26, 755, white)
    s.text('Started', 368, 133, 26, 755, white)
  }
  s.text('The Browser Company', 368, 174, 13, 650, white)
  s.text('7 videos  13,429 views  Last...', 368, 196, 11, 430, '#ffffffc0')
  s.text(
    'We get it — switching to a new browser is kind of a lot of',
    368,
    222,
    13,
    495,
    white,
    'left',
    undefined,
    328,
  )
  s.text(
    'work! We’re here to make the transition as simple  …More',
    368,
    240,
    13,
    495,
    white,
    'left',
    undefined,
    334,
  )
  for (let i = 0; i < 4; i++) s.box(548 + i * 41.3, 168, 34, 34, 17, '#ffffff1a')
  s.box(31, 268, 334, 34, 17, white)
  s.text('Play all', 209, 285, 13, 620, ink, 'center')
  s.box(372, 268, 334, 34, 17, '#ffffff1a')
  s.text('Shuffle', 551, 285, 13, 620, white, 'center')
  if (loaded) {
    s.path('M166 278L177 285L166 292Z', '', 0, ink)
    s.path(
      'M556 181h12m-12 4h8m-8 4h8m6-8v8m-4-4h8 M598 193Q601 181 609 182v-5l6 8-6 7v-5Q603 187 598 193Z M649 178v10m-4-5 4 5 4-5m-9 9h10 M689 179v.5m0 5v.5m0 5v.5 M504 280C514 280 514 290 521 290l-3-3M521 290l-3 3 M504 290C515 290 511 280 521 280l-3-3 M521 280l-3 3',
      white,
      1.2,
    )
  }
  videos.forEach(([name, meta, duration], i) => {
    const y = 339 + 99 * i
    s.text(String(i + 1), 17, y + 43, 13, 540, '#525252', 'center')
    if (loaded) {
      cover(s, i, 34, y, 150)
      s.box(143, y + 63, 37, 18, 4, '#000c')
      s.text(duration, 162, y + 72, 11.5, 640, white, 'center')
      if (i === 0) s.box(37, y + 81, 12, 3, 1, 'red')
    }
    s.text('Arc Browser | ' + name, 191, y + 12, 14, 650, ink)
    s.text('The Browser Company • ' + meta, 191, y + 38, 11, 450, '#585858')
  })
}
