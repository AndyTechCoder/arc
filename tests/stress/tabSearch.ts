import { matches } from '../../src/shared/ranking.ts'
import { prepareTabSearch } from '../../src/shared/tabSearch.ts'
import { freeze } from 'immer'
import { createWorkspace, newSpace, pageFor, tabFor } from '../../src/shared/workspace.ts'
import { performance } from 'node:perf_hooks'

for (const length of process.argv.length > 2 ? process.argv.slice(2).map(Number) : [3000, 20000]) {
  const data = createWorkspace()
  const top = data.spaces[0]
  for (let i = 0; i < 8; i++) data.spaces.push(newSpace('Floor ' + i, top.profileId))
  for (let i = 0; i < length; i++) {
    const host = [
      'www.docs.example',
      'github.com',
      'mail.test',
      'www.docs.google.com',
      'gitlab.example',
      'a.site',
      'calendar.google.com',
      'news.ycombinator.com',
    ][i % 8]
    const page = pageFor(
      'https://' + host + '/design/' + i + '/project/reading?slug=blue-ocean#page-' + i,
      'Review ' + i + ' ' + ['• Blue study', '⎯ Analysis', 'Summer reading list', 'Foxtrot'][i % 4],
    )
    const tab = tabFor(page)
    data.items[tab.id] = tab
    const space = data.spaces[i % 10]
    if (i % 3 === 0) {
      space.pinned.push(tab.id)
      tab.sleeping = true
      page.home = { url: page.url, title: page.title }
    } else space.today.push(tab.id)
  }
  freeze(data, true)
  const t0 = performance.now()
  for (const _ of prepareTabSearch(data, top.profileId)) {
    /* Simulate completing all idle slices. */
  }
  console.log('build', performance.now() - t0)
  const query = {
    data,
    space: top,
    currentId: top.activeId!,
    mode: 'new' as const,
    actionsOnly: false,
    recent: top.today.slice(0, 40),
    history: [],
    suggestions: [],
  }
  const timed = (input: string) => {
    const start = performance.now()
    matches({ ...query, input })
    const end = performance.now()
    return Math.round((end - start) * 10) / 10
  }
  const keys = [
    '',
    'r',
    'rev',
    'reading',
    'xyzz',
    'git',
    'https://github.com/design/9/project/reading?slug=blue-ocean#page-9',
    'review 153',
    'blue stu',
    'foxtrot',
  ]
  console.log('tabs', length, 'first', timed(''), 'first key', timed('r'))
  const runs = keys.map(() => [] as number[])
  for (let k = 0; k < 7; k++) for (let i = 0; i < keys.length; i++) runs[i].push(timed(keys[i]))
  console.log(
    'median ms',
    Object.fromEntries(keys.map((k, i) => [k.slice(0, 13), runs[i].sort((a, b) => a - b)[3]])),
  )
}
