import type { Stage } from './stage'
import { progress } from './timeline'

const gray = '#a09fa4'
const accent = '#623ec1'
const workAccent = '#a4564b'
export function logo(s: Stage, x: number, y: number) {
  s.box(x - 9, y - 6, 18, 12, 3, '#f70013')
  s.path(`M${x - 2} ${y - 3}l5 3-5 3Z`, '', 0, '#fff')
}
export function sidebar(s: Stage, url: string, work = false) {
  s.box(0, 0, 218, 600, 0, work ? '#e3dfe0' : '#e7e7e9')
  for (let i = 0; i < 3; i++) s.box(13 + i * 19, 17, 11.5, 11.5, 6, '#cfcfd2')
  s.box(74, 16, 16, 13, 2, 'transparent', '#5e5d61')
  s.path('M80 17V28 M134 17L128 22L134 27 M128 22H141 M156 17L162 22L156 27 M148 22H162', '#969599')
  s.path('M196 18A6 6 0 1 0 199 25M193 14L197 18L193 22', '#666369')
  s.box(8, 43.5, 198, 34, 10, '#0800190e')
  s.text(url || 'Search or Enter URL...', 20, 61, 12, 520, '#66646a', 'left', undefined, 135)
  if (url) {
    s.box(182, 53, 13, 14, 3, 'transparent', '#66646a')
    s.path(
      'M185 58H192 M185 62H192 M189 57V59 M187 61V63 M161 55l2-2a4 4 0 0 1 6 6l-2 2M162 65l-2 2a4 4 0 0 1-6-6l2-2 M159 62l5-5',
      '#66646a',
    )
  }
  s.box(8, 85, 95, 44, 11, '#0800190e')
  s.box(111, 85, 95, 44, 11, '#0800190e')
  logo(s, 56, 107)
  s.box(152, 100, 13, 14, 2, '#4286ec')
  s.box(155, 103, 8, 8, 0, 'white')
  s.text('31', 159, 108, 7, 750, '#317ce2', 'center')
  s.box(155, 111, 8, 3, 0, '#3aab68')
  s.box(163, 103, 3, 8, 0, '#f5b138')
  s.text(work ? '🚀' : '🤠', 16, 155, 14)
  s.text(work ? 'Work' : 'Personal', 42, 155, 12, 630, gray)
  const names = work
    ? ['Milestone Planning', 'Active Projects', 'To-do']
    : ['Interesting Finds', 'Dinner Ideas', 'Family Trip']
  names.forEach((name, i) => {
    const y = 188 + i * 38
    const color = work ? workAccent : accent
    s.path(`M17 ${y - 4}q0-3 2-3h4l2 2h5q2 0 2 2v8q0 2-2 2h-11q-2 0-2-2Z`, color, 1.4, '#ffffffab')
    s.path(`M17 ${y - 3}h15`, color)
    if (i === 2) s.path('M18 270L20 262Q20 261 22 261H34L31 271H19Z', color, 1.2, '#dedbea')
    s.text(name, 41, 189 + i * 38, 13, 650)
  })
  s.text('♚', 22, 578, 16, 500, '#6d6c70', 'center')
  s.text('🤠', 91, 578, 13, 500, '#050216', 'center')
  s.text('🚀', 123, 578, 13, 500, '#050216', 'center')
  s.path('M186 577H196M191 572V582', '#58575b', 1.8)
}
export function newRow(s: Stage, y = 320, clear = true, hover = false) {
  s.box(17, y - 28, clear ? 149 : 180, 1, 0, '#00000019')
  if (clear) s.text('Clear', 175, y - 27, 10, 670, gray)
  if (hover) s.box(8, y - 17, 198, 34, 10, '#0000000f')
  s.path(`M19 ${y}h11m-5.5-5.5v11`, '#7b7a7c', 1.6)
  s.text('New Tab', 41, y + 1, 13, 510, gray)
  if (hover) s.text('⌘T', 174, y + 1, 12, 560, gray)
}
export function row(
  s: Stage,
  name: string,
  y: number,
  current = false,
  indent = 0,
  style: 'travel' | 'note' | 'food' | 'scale' | 'youtube' = 'travel',
  hover = false,
) {
  const x = 8 + indent
  if (current || hover) s.box(x, y - 17, 198 - indent, 34, 10, current ? '#ffffffbf' : '#0000000d')
  if (style === 'youtube') logo(s, x + 17, y)
  else if (style === 'note') s.text('⌁', x + 10, y, 20, 500, '#6a4541')
  else {
    s.box(
      x + 9,
      y - 7.5,
      15,
      15,
      3.5,
      style === 'travel' ? '#121213' : style === 'food' ? '#c12442' : '#fff',
    )
    if (style === 'travel') s.text('CNT', x + 16, y, 7, 450, 'white', 'center', 'Georgia,serif')
    else
      s.text(
        style === 'food' ? 'C' : 'Ⅲ',
        x + 16.5,
        y + 1,
        11,
        730,
        style === 'food' ? '#fff' : '#e99d99',
        'center',
      )
  }
  s.text(name, x + 33, y + 1, 13, 500, '#231834', 'left', undefined, hover ? 131 : 158 - indent)
  if (hover) s.text('×', 191, y, 17, 590, '#626266', 'center')
}
export function pins(s: Stage, f: number, y: number) {
  const first = f >= 229
  const second = f >= 430
  const drag1 = f >= 133 && !first
  const drag2 = f >= 360 && !second
  const extra = progress(f, 225, 239) + progress(f, 392, 412)
  const drop = f > 177 && f < 229
  if (drop) s.box(7, 247, 200, 34, 10, '#7331ab38')
  if (first)
    row(
      s,
      'Top 10 Hotels in Rome',
      303 + Math.min(1, Math.max(0, extra - 1)) * 38,
      !drag2 && f < 349,
      14,
    )
  if (second) row(s, 'Hotel de Russie', 303, true, 14)
  newRow(s, 320 + 38 * extra)
  if (!second && !drag2)
    row(s, 'Hotel de Russie', 358 + 38 * extra, f >= 349, 0, 'travel', f > 325 && f < 360)
  if (f < 133) row(s, 'Top 10 Hotels in Rome', 396, true, 0, 'travel', f > 90)
  if (drag1 || drag2) {
    const center = drag1 ? y - 14 : y - 5
    const x = drag1 ? 7 : 2
    s.shadow(14, 5, () => s.box(x + 8, center - 17, 198, 34, 10, '#f6f6f7'))
    row(s, drag1 ? 'Top 10 Hotels in Rome' : 'Hotel de Russie', center, false, x)
  }
}
export function spaceFooter(s: Stage, f: number) {
  if (f >= 371) {
    s.box(177, 563, 28, 28, 6, '#e7e7e9')
    s.text('×', 191, 578, 19, 550, '#656468', 'center')
    s.shadow(18, 7, () => s.box(9, 283, 197, 266, 12, '#fffffff7'))
    s.box(19, 364, 178, 1, 0, '#dedde0')
    s.box(19, 489, 178, 1, 0, '#dedde0')
    const entries = ['New Space', 'New Folder', 'New Easel', 'New Note', 'New Boost', 'New Tab']
    entries.forEach((name, i) => {
      const y = [302, 340, 388, 426, 464, 520][i]
      if ((i === 5 && f < 444) || (i === 0 && f >= 451)) s.box(17, y - 18, 181, 37, 6, '#e2d7f4')
      s.text(['⊞', '▢', '〽', '▤', '✷', '⊞'][i], 28, y, 20, 550)
      s.text(name, 56, y, 12, 620)
      s.text(['', '', '⌃⇧E', '⌃N', '', '⌘T'][i], 188, y, 12, 600, '#b0a4c7', 'right')
    })
  } else if ((f >= 105 && f < 141) || (f >= 253 && f < 290)) {
    const work = f < 141
    const x = work ? 125 : 95
    s.shadow(8, 2, () => s.box(x - 48, 528, 96, 27, 7, work ? '#f1edf8' : '#faf2ee'))
    s.text(work ? 'Work   ⌃2' : 'Personal   ⌃1', x, 542, 11, 600, '#383239', 'center')
  }
}
