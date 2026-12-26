import type { ID } from './types'

export interface FolderTarget {
  id: ID
  name: string
  path: string
  parent?: FolderTarget
  fields?: ReturnType<typeof parts>
}

// The path is for display. Titles may themselves contain slashes, emoji
// or a combining accent, so keep each real component for matching.
function parts(name: string) {
  const full = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
  const words = full.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? []
  return { full, words, text: words.join(' ') }
}
export function prepareFolder(item: FolderTarget) {
  return (item.fields ??= parts(item.name))
}

// A bounded comparison for a single misspelling. Avoid a distance matrix
// for every folder on every keystroke. Short and numeric names stay exact.
function smallTypo(word: string, value: string) {
  const n = word.length,
    m = value.length
  if (
    n < 4 ||
    m < 4 ||
    Math.abs(n - m) > 1 ||
    !/^\p{Script=Latin}+$/u.test(word) ||
    !/^\p{Script=Latin}+$/u.test(value)
  )
    return false
  let i = 0
  while (i < n && word[i] === value[i]) i++
  if (n === m)
    return (
      word.slice(i + 1) === value.slice(i + 1) ||
      (word[i] === value[i + 1] && word[i + 1] === value[i] && word.slice(i + 2) === value.slice(i + 2))
    )
  return n > m ? word.slice(i + 1) === value.slice(i) : word.slice(i) === value.slice(i + 1)
}

function matchesWord(needle: string, words: string[]) {
  let score = 0
  for (const word of words) {
    if (word === needle) return 80
    if (word.startsWith(needle)) score = Math.max(score, 72)
    else if (needle.length > 1 && word.includes(needle)) score = Math.max(score, 52)
    else if (!score && smallTypo(needle, word)) score = 45
  }
  return score
}

export function pinQuery(input: string) {
  return /^pin\s+to(?:\s+|$)/i.test(input)
}

export function folderSearch(input: string, moving: boolean) {
  const pin = !moving && pinQuery(input)
  const open = !moving && /^open\s+/i.test(input)
  const query = parts(pin || open ? input.replace(/^(?:pin\s+to|open)\s*/i, '') : input)
  function score(folder: FolderTarget) {
    if (!query.full) return pin ? 82 : 1
    const name = prepareFolder(folder)
    if (name.full === query.full) return 120
    if (name.full.startsWith(query.full)) return 90 + Math.min(query.full.length, 10)
    if (query.text && query.text === name.text) return 115
    if (query.text && name.text.startsWith(query.text)) return 90 + Math.min(query.text.length, 10)
    const direct = name.full.includes(' ' + query.full) ? 72 : name.full.includes(query.full) ? 54 : 0
    if (!query.words.length || query.words.length > 12) return direct
    let leaf = false,
      scoped = false,
      best = 80
    for (const word of query.words) {
      let match = matchesWord(word, name.words)
      if (match) leaf = true
      else {
        for (let parent = folder.parent; parent && !match; parent = parent.parent)
          match = matchesWord(word, prepareFolder(parent).words)
        scoped = true
      }
      if (!match) return direct
      best = Math.min(best, match)
    }
    // A bare parent name should offer that folder, without also listing
    // every child under it. A qualified request can use the whole path.
    if (!leaf && !(pin || moving)) return direct
    return Math.max(direct, leaf ? best - (scoped ? 2 : 0) : Math.min(best, 55))
  }
  return { pin, open, score, empty: !query.full }
}
