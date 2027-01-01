import { matches, TabScores } from '../../src/shared/ranking.ts'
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
  const comparisons = new TabScores()
  // Include duplicate addresses, different addresses at a title-grouped
  // host and unrelated results. The second pass is a single async reply.
  const history = Array.from({ length: 30 }, (_, i) => ({
    url:
      i % 2
        ? 'https://github.com/design/' +
          (8 * i + 1) +
          '/project/reading?slug=blue-ocean#page-' +
          (8 * i + 1)
        : 'https://history.example/path/' + i,
    title: 'Blue study ' + i,
    lastVisit: 10,
    visits: 2,
  }))
  const sameTitle = history.map((row, i) => ({
    ...row,
    url: 'https://github.com/archive/reading/' + i,
    title: 'Review ' + (8 * i + 1) + ' ⎯ Analysis',
  }))
  const timed = (input: string) => {
    const args = { ...query, input, comparisons }
    const start = performance.now()
    matches(args)
    const mid = performance.now()
    matches({ ...args, history })
    const again = performance.now()
    matches({ ...args, history: sameTitle })
    const end = performance.now()
    return [mid - start, again - mid, end - again].map((ms) => Math.round(ms * 100) / 100)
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
  const runs = keys.map(() => [] as number[][])
  for (let k = 0; k < 7; k++) for (let i = 0; i < keys.length; i++) runs[i].push(timed(keys[i]))
  for (const [phase, label] of ['input', 'history', 'same title'].entries()) {
    console.log(
      label,
      'median ms',
      Object.fromEntries(
        keys.map((k, i) => [
          k.slice(0, 13),
          runs[i].map((pair) => pair[phase]).sort((a, b) => a - b)[3],
        ]),
      ),
    )
  }
}
