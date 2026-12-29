import type { ID, Space, Tab, TodayGroup, Workspace } from './types'
import { activePage, makeFolder, tabById, titleOf, uid } from './workspace'
import { hostOf } from './urls'
import { plainLabel, pinNames } from './tidy'

export const tidyMinimum = 6

export function groupMembers(data: Workspace, space: Space, first: ID) {
  const start = space.today.indexOf(first)
  const group = tabById(data, first)?.todayGroup
  if (start < 0 || !group || tabById(data, space.today[start - 1])?.todayGroup?.id === group.id)
    return []
  let end = start + 1
  while (end < space.today.length && tabById(data, space.today[end])?.todayGroup?.id === group.id) end++
  return space.today.slice(start, end)
}

export function removeHeader(data: Workspace, space: Space, first: ID) {
  for (const id of groupMembers(data, space, first)) delete tabById(data, id)!.todayGroup
}

export function pinGroup(data: Workspace, space: Space, first: ID) {
  const members = groupMembers(data, space, first)
  if (!members.length) return
  return makeFolder(
    data,
    { spaceId: space.id, zone: 'pinned', index: 0 },
    tabById(data, first)!.todayGroup!.title,
    members,
  )
}

export interface TopicInput {
  id: ID
  title: string
  host: string
}
export interface Assignment {
  id: ID
  title: string
}

function details(tab: Tab): TopicInput {
  const host = hostOf(activePage(tab).url)
  const title = plainLabel(titleOf(tab).slice(0, 180), 180) || host || 'Untitled'
  return { id: tab.id, title, host }
}

export function looseToday(data: Workspace, space: Space) {
  const rows: TopicInput[] = []
  for (const id of space.today) {
    const tab = tabById(data, id)
    if (!tab || tab.todayGroup) continue
    rows.push(details(tab))
  }
  return rows
}

const topics: [string, RegExp][] = [
  ['Calendar', /\b(calendar|weekly view|agenda|scheduling|iCal|calendly)\b/i],
  ['Mail', /\b(gmail|inbox|webmail|protonmail|mail\.google|outlook\.live)\b/i],
  ['Planets', /\b(solar system|planets?|mercury|venus|mars|jupiter|saturn|uranus|neptune|pluto)\b/i],
  [
    'Movies',
    /\b(films?|imdb|letterboxd|cinemas?|movies?|showtimes|rotten tomatoes|fandango|box office|netflix|trailers?)\b/i,
  ],
  [
    'Music',
    /\b(music|bands?|vinyl|lyrics|spotify|soundcloud|bandcamp|discogs|playlists?|albums?|guitar|concerts?)\b/i,
  ],
  [
    'Cooking',
    /\b(baking|bake|cooking|recipes?|cookbooks?|kitchen|sourdough|nutrition|food52|epicurious)\b/i,
  ],
  [
    'Travel',
    /\b(airbnb|maps|itinerar(y|ies)|restaurants?|flights?|airlines?|trains?|hotels?|travel|lodging|tourism|tripadvisor|booking\.com|destination|trips?|vacation)\b/i,
  ],
  [
    'Finance',
    /\b(banks?|banking|finance|investing|stocks?|financial|brokerage|invoices?|payroll|taxes|irs\.gov|etf|paystub|nasdaq)\b/i,
  ],
  [
    'Shopping',
    /\b(amazon|etsy|ebay|ikea|walmart|target\.com|checkout|shopping|shop|buy|price|sale|deals|best buy|store|cart|orders?)\b/i,
  ],
  [
    'Design',
    /\b(design|designer|dribbble|figma|sketch|canva|fonts?|typography|behance|illustration|graphic|unsplash|photoshop)\b/i,
  ],
  [
    'Development',
    /\b(github|gitlab|bitbucket|npmjs|developer|api|code|programming|documentation|programmer|python|typescript|javascript|rust|swift|stack\s?overflow|react|web development|css|pull requests?|localhost|web components)\b/i,
  ],
  [
    'Research',
    /\b(journal|arxiv|scholar|pubmed|research|papers?|scientific|stud(y|ies)|clinical trials?)\b/i,
  ],
  [
    'Work',
    /\b(jira|linear\.app|asana|slack|trello|backlog|timesheet|sprint|confluence|standup|meet\.google|zoom\.us|meeting notes?)\b/i,
  ],
  ['Messages', /\b(whatsapp|messenger|discord|telegram|messages|signal\.org)\b/i],
  ['Social', /\b(twitter|facebook|instagram|linkedin|reddit|tiktok|bluesky|bsky\.app|x\.com)\b/i],
  ['Video', /\b(youtube|vimeo|twitch|videos?)\b/i],
  ['News', /\b(news|bbc|nytimes|cnn|reuters|apnews|washingtonpost|the guardian|breaking|theverge)\b/i],
]

// On devices without the OS model, find terms and phrases shared by
// independent titles. Count at most once per document. No pairwise search.
const skip = new Set(
  'and or why how for into the your our his her are this these there that from their of with more get all its not was were about what best can you want should would need top out new one first buy sale page free near search home google wikipedia official results site read news article guide untitled online index reviews review video articles welcome forum vs website prices store amazon com www 検索 結果 検索結果 公式 サイト ホーム ページ 最新 おすすめ から です ます 搜索 结果 结果页 搜寻 搜尋 網站 网站 官网 官方 主页 首頁 首页'.split(
    ' ',
  ),
)
const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const capitalize = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
// Some tools put the project after the document title. Only consider
// short names from the visible title. Paths, searches and page contents
// are deliberately absent from the topic request.
function projectName({ title, host }: TopicInput) {
  const parts = title.split(/\s+(?:[-–—›‹|‣·»«•]{1,2})\s+/)
  if (/(^|\.)(?:github\.com|gitlab\.com|bitbucket\.org)$/.test(host)) {
    const repo = parts.find((part) => /^[\w.-]+\/[\w.-]+$/.test(part))
    if (repo) return plainLabel(repo, 40)
  }
  if (
    parts.length >= 3 &&
    /(^|\.)(?:notion\.(?:so|site)|atlassian\.net|linear\.app|figma\.com)$/.test(host)
  ) {
    const name = plainLabel(parts.at(-2), 36)
    if (name.length >= 3 && !generic.has(key(name))) return name
  }
  const project = /^project\s+([\p{L}\p{N}][\p{L}\p{M}\p{N}'-]{1,28})(?![\p{L}\p{M}\p{N}'-])/iu.exec(
    title,
  )
  return project && !generic.has(key(project[1])) && !skip.has(key(project[1])) ? project[0] : ''
}

// Spaces and punctuation alone miss words in many titles. Use Chromium's
// local word breaker on those runs only, keeping technical names such as
// C++, RFC-9110 and O'Reilly together elsewhere.
const unspaced =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u
const wordBreaks = new Intl.Segmenter('und', { granularity: 'word' })
function* titleWords(title: string) {
  for (const [run] of title.matchAll(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}+#'-]*/gu)) {
    if (!unspaced.test(run)) {
      yield { word: run.replace(/['-]+$/, ''), connected: false }
      continue
    }
    let end = -1
    for (const { segment, index, isWordLike } of wordBreaks.segment(run)) {
      if (!isWordLike) continue
      yield { word: segment, connected: index === end }
      end = index + segment.length
    }
  }
}

function terms(row: TopicInput) {
  const title = pinNames(row).filtered
  const found = new Map<string, { shown: string; phrase: boolean }>()
  function add(shown: string, phrase = false) {
    found.set(key(shown), { shown, phrase })
  }
  let previous = '',
    count = 0
  for (const { word, connected } of titleWords(title)) {
    if (++count > 20) break
    const normalized = key(word)
    const pair = previous + (connected ? '' : ' ') + word
    if (previous && /^\d{1,4}$/.test(word) && !generic.has(key(previous))) add(pair, true)
    if (
      skip.has(normalized) ||
      !/\p{L}/u.test(word) ||
      !/^../u.test(normalized) ||
      normalized.length > 32
    ) {
      previous = ''
      continue
    }
    if (previous && word.length + previous.length < 37) add(pair, true)
    if (word.length >= 3 || /^[A-Z]{2}$/.test(word) || unspaced.test(word)) add(word)
    previous = word
  }
  const project = projectName(row)
  if (project) add(project, project.includes(' '))
  return found
}

// A shared search or social platform is weak evidence of a common task.
const generalHost =
  /(^|\.)(?:google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|brave\.com|reddit\.com|x\.com|youtube\.com|wikipedia\.org)$/i
const broad = new Set(['News', 'Video', 'Research', 'Work', 'Development', 'Social'])
const category = (row: TopicInput) =>
  topics.find(([, pattern]) => pattern.test(row.title + ' ' + row.host))?.[0]

export function localTopics(rows: TopicInput[]) {
  const vocabulary = rows.map(terms)
  const tags = rows.map(category)
  const frequency = new Map<string, number>()
  const subject = new Map<string, string | undefined>()
  const hosts = new Map<string, number>()
  for (const [i, words] of vocabulary.entries()) {
    for (const word of words.keys()) {
      if (!frequency.has(word)) subject.set(word, tags[i])
      else if (subject.get(word) !== tags[i]) subject.set(word, undefined)
      frequency.set(word, (frequency.get(word) ?? 0) + 1)
    }
    const host = rows[i].host
    if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1)
  }
  // Keep the short site label unless it would merge distinct hosts.
  // Never split an IP address into a heading such as “10” or “127”.
  const sites = new Map<string, number>()
  const shortName = (host: string) => host.split('.')[0].slice(0, 32)
  for (const [host, count] of hosts) {
    if (count < 2 || generalHost.test(host)) continue
    const name = shortName(host)
    sites.set(name, (sites.get(name) ?? 0) + 1)
  }
  const names = rows.map((row, i) => {
    const tag = tags[i]
    let best = '',
      acrossCategories = false,
      score = 0
    for (const [word, { shown, phrase }] of vocabulary[i]) {
      const count = frequency.get(word)!
      if (
        count < 2 ||
        word.split(' ').every((part) => generic.has(part)) ||
        (count === rows.length && tag && subject.get(word))
      )
        continue
      const rank = count + (phrase ? 1.4 : 0)
      if (rank > score) {
        best = capitalize(shown)
        acrossCategories = !subject.get(word)
        score = rank
      }
    }
    // Keep searches, reviews and product pages on the same subject together.
    if (best && acrossCategories) return best
    if (tag === 'Shopping' && best && !/shopping|shop|order|amazon/i.test(best))
      return best + ' Shopping'
    if (tag && !(best && broad.has(tag))) return tag
    if (best) return best
    if (!generalHost.test(row.host) && (hosts.get(row.host) ?? 0) > 1) {
      const name = shortName(row.host)
      if (sites.get(name) !== 1 || /^\d+$/.test(name) || name.startsWith('['))
        return row.host.slice(0, 48)
      return capitalize(name)
    }
    return tag ?? 'Miscellaneous'
  })
  return separateProjects(rows, names)
}

// Keep useful device labels. Repair only a conflict between two or more
// named, repeated projects, such as a single "Update dependencies" group
// for issues in different repositories. Compare both directions in O(n).
function separateProjects(rows: TopicInput[], names: string[]) {
  const projects = new Map<string, number[]>()
  for (const [i, row] of rows.entries()) {
    const title = projectName(row)
    if (!title) continue
    const name = key(title)
    if (!projects.has(name)) projects.set(name, [])
    projects.get(name)!.push(i)
  }
  const repeated = [...projects.values()].filter((group) => group.length > 1)
  if (repeated.length < 2) return names
  const byLabel = new Map<string, number[]>()
  const conflicts = new Set<number[]>()
  for (const group of repeated)
    for (const i of group) {
      const label = key(names[i])
      if (label !== key(names[group[0]])) conflicts.add(group)
      const previous = byLabel.get(label)
      if (previous && previous !== group) {
        conflicts.add(previous)
        conflicts.add(group)
      }
      byLabel.set(label, group)
    }
  for (const group of conflicts) {
    const project = projectName(rows[group[0]])
    for (const i of group) names[i] = project
  }
  return names
}

export function assignments(
  rows: TopicInput[],
  proposed?: unknown,
  matches?: ReadonlyMap<ID, string>,
): Assignment[] {
  if (!rows.length) return []
  const generated =
    Array.isArray(proposed) && proposed.length === rows.length
      ? proposed.map((s) => plainLabel(s, 48))
      : []
  const labels =
    generated.length && generated.every(Boolean) ? separateProjects(rows, generated) : localTopics(rows)
  const names = rows.map(({ id }, i) => matches?.get(id) ?? labels[i])
  if (names.every((name) => name === 'Miscellaneous')) return []
  return rows.map(({ id }, i) => ({ id, title: names[i] }))
}

// Reuse the exact heading when a loose title names it or repeats a
// distinctive word from at least two of its members. Ambiguous evidence
// never chooses between headings. Grouped page titles stay in this index.
const generic = new Set(
  'project projects work workspaces team docs documents help support forum account login status issues blog notes latest update updates settings guides manual search opensource install release releases software download windows macos youtube reddit twitter news post posts part github'.split(
    ' ',
  ),
)
// The same heading may belong to several different groups. Keep the
// title for suggestions, but only offer a direct target when it is unique.
function headings(data: Workspace, space: Space) {
  const names = new Map<string, { title: string; group?: TodayGroup }>()
  for (const id of space.today) {
    const group = tabById(data, id)?.todayGroup
    if (!group) continue
    const title = plainLabel(group.title, 48)
    if (!title) continue
    const normalized = key(title)
    const previous = names.get(normalized)
    if (!previous) names.set(normalized, { title, group })
    else if (previous.group?.id !== group.id) previous.group = undefined
  }
  return names
}

function groupIndex(data: Workspace, space: Space, names = headings(data, space)) {
  type Match = { group: TodayGroup; count: number }
  const index = new Map<string, Match | null>()
  for (const id of space.today) {
    const tab = tabById(data, id)
    const group = tab?.todayGroup
    if (!group || !tab) continue
    const label = plainLabel(group.title, 48)
    if (!label || key(label) === 'miscellaneous') continue
    for (const word of terms(details(tab)).keys()) {
      if ((word.length < 4 && !unspaced.test(word)) || generic.has(word)) continue
      const previous = index.get(word)
      if (previous === undefined) index.set(word, { group, count: 1 })
      else if (previous?.group.id === group.id) previous.count++
      else index.set(word, null)
    }
  }
  function match(row: TopicInput) {
    let choice: TodayGroup | undefined,
      score = 0
    for (const [word, { phrase }] of terms(row)) {
      const label = word === 'miscellaneous' ? undefined : names.get(word)?.group
      const evidence = index.get(word)
      const group = label ?? (evidence && evidence.count >= 2 ? evidence.group : undefined)
      if (!group) continue
      const rank = (label ? 3 : 1) + Number(phrase)
      if (rank > score) {
        score = rank
        choice = group
      } else if (rank === score && group.id !== choice?.id) choice = undefined
    }
    return choice
  }
  const groups = [...names.values()]
    .map(({ title }) => title)
    .filter((title) => key(title) !== 'miscellaneous')
    .sort()
  return { groups, match }
}

// Stable page order for the OS model. Keep identifiers and the permutation
// here so the helper can only supply labels, never select or move a tab.
export function topicRequest(data: Workspace, space: Space) {
  const rows = looseToday(data, space)
  const known = groupIndex(data, space)
  const matches = new Map<ID, string>()
  if (known.groups.length)
    for (const row of rows) {
      const match = known.match(row)
      if (match) matches.set(row.id, match.title)
    }
  const ask = rows.length > matches.size && rows.length <= 40
  const order = Array.from(rows.keys())
  if (ask)
    order.sort((a, b) => {
      const left = rows[a],
        right = rows[b]
      for (const field of ['title', 'host', 'id'] as const) {
        if (left[field] !== right[field]) return left[field] < right[field] ? -1 : 1
      }
      return 0
    })
  const input = ask
    ? {
        groups: known.groups.slice(0, 24),
        pages: order.map((i) => ({ title: rows[i].title.slice(0, 112), host: rows[i].host })),
      }
    : undefined
  function resolve(answer?: unknown) {
    const proposed: unknown[] = []
    if (input && Array.isArray(answer) && answer.length === rows.length)
      order.forEach((original, i) => {
        proposed[original] = answer[i]
      })
    return assignments(rows, proposed, matches)
  }
  return { input, resolve }
}

// Model output never selects a page ID. It can only supply one name per
// input, in order. Discard stale plans rather than moving a newer tab.
export function arrangeToday(data: Workspace, space: Space, plan: Assignment[]) {
  if (!plan.length || space.today.length < tidyMinimum) return false
  const loose = space.today.filter((id) => !tabById(data, id)?.todayGroup)
  if (
    loose.length !== plan.length ||
    plan.some(({ id, title }, i) => id !== loose[i] || !plainLabel(title, 48))
  )
    return false
  const byName = headings(data, space)
  const runs = new Map<string | symbol, ID[]>()
  const names = new Map(plan.map(({ id, title }) => [id, plainLabel(title, 48)]))
  // Index before assigning anything. A newly moved tab must never become
  // evidence for a later tab in the same pass.
  const duplicates = [...byName.values()].some((heading) => !heading.group)
    ? groupIndex(data, space, new Map(byName))
    : undefined
  let changed = false
  for (const id of space.today) {
    const tab = tabById(data, id)!
    let group = tab.todayGroup
    if (!group) {
      const title = names.get(id)!
      const normalized = key(title)
      const heading = byName.get(normalized)
      if (!heading) {
        group = { id: uid(), title }
        byName.set(normalized, { title, group })
      } else {
        group = heading.group ?? duplicates?.match(details(tab))
        if (!group || key(group.title) !== normalized) {
          // A label alone cannot pick one of two same-named groups.
          runs.set(Symbol(), [id])
          continue
        }
      }
      changed = true
      tab.todayGroup = { ...group }
    }
    if (!runs.has(group.id)) runs.set(group.id, [])
    runs.get(group.id)!.push(id)
  }
  if (!changed) return false
  space.today = [...runs.values()].flat()
  return true
}
