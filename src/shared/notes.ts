import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Note } from './types'
import { richMarkdown } from './richNote'

export function noteMarkdown(note: Note) {
  return (
    '# ' +
    (note.title.trim() || 'Untitled Note') +
    '\n\n' +
    (note.formats ? richMarkdown(note) : note.body)
  )
}

// Save names work on common case-insensitive, Unicode-normalizing Mac
// volumes. A title is always a single visible path component, including
// when someone pastes a URL, slash sequence, or a right-to-left override.
export function noteName(title: string) {
  const label = title
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/^[.\s]+|[.\s]+$/gu, '')
    .replace(/\s+/gu, ' ')
  const name = [...label].slice(0, 55).join('').trimEnd() || 'Untitled Note'
  return /^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? 'Note ' + name : name
}

export function noteArchive(notes: Note[]) {
  const data: Zippable = Object.create(null)
  const names = new Set<string>()
  const next = new Map<string, number>()
  for (const note of notes) {
    const stem = noteName(note.title)
    const base = stem.toLowerCase()
    let number = next.get(base) ?? 1
    let name = stem
    while (names.has(name.toLowerCase())) name = stem + ' (' + ++number + ')'
    names.add(name.toLowerCase())
    next.set(base, number)
    data[name + '.md'] = strToU8(noteMarkdown(note))
  }
  return zipSync(data, { level: 4 })
}
