import data from '../../../assets/emoji/emoji.json' with { type: 'json' }

// The strip combines faces and people, then puts activities before travel.
export const emojiGroups = [
  'Smileys & People',
  'Animals & Nature',
  'Food & Drink',
  'Activities',
  'Travel & Places',
  'Objects',
  'Symbols',
  'Flags',
]

export interface IconEntry {
  value: string
  name: string
  group: number
  tones?: boolean
  typed?: string
}

export interface EmojiEntry extends IconEntry {
  aliases: string[]
  index: string
}

export function catalog(supported = (_emoji: string) => true): EmojiEntry[] {
  return data
    .filter((item) => supported(item.emoji))
    .map(({ emoji, description, category, aliases, tags, skin_tones }) => {
      const terms = [description, ...aliases, ...tags].join(' ').toLowerCase()
      return {
        name: description,
        value: emoji,
        group: Math.max(0, emojiGroups.indexOf(category)),
        aliases,
        index: terms + ' ' + terms.replaceAll('_', ' '),
        tones: Boolean(skin_tones),
      }
    })
    .sort((a, b) => a.group - b.group)
}

export const toneNames = ['Default', 'Light', 'Medium-light', 'Medium', 'Medium-dark', 'Dark']
const modifiers = [...'🏻🏼🏽🏾🏿']

// Replace the base's emoji presentation selector, leaving selectors on
// later parts of a ZWJ sequence in place. A couple has two skin positions.
export function toneChoices(base: string) {
  return [
    base,
    ...modifiers.map((tone) => {
      const glyph = base.replace(/^(.)(?:\uFE0F)?/u, '$1' + tone)
      return /\u200D[🧑👩👨]$/u.test(base) ? glyph + tone : glyph
    }),
  ]
}

const unstyled = (icon: string) => icon.replace(/[\p{Emoji_Modifier}\uFE0F]/gu, '')
export function sameEmoji(base: string, choice: string) {
  return base === choice || (!!choice && unstyled(base) === unstyled(choice))
}

export function searchEmoji(all: EmojiEntry[], query: string): EmojiEntry[] {
  const q = query
    .trim()
    .toLowerCase()
    .replace(/^:([^:\s]+):$/, '$1')
  if (!q) return all
  // An exact emoji paste can include a modifier. Keep the whole grapheme.
  if (/\p{Extended_Pictographic}/u.test(q)) {
    const hit = all.find((item) => sameEmoji(item.value, q))
    if (hit?.tones && toneChoices(hit.value).includes(q)) return [{ ...hit, typed: q }]
    if (hit) return [hit]
  }
  const rank = (item: EmojiEntry) => {
    const label = item.name.toLowerCase()
    if (label === q || item.aliases.includes(q) || item.value === q) return 0
    return label.startsWith(q) ? 1 : 2
  }
  return all
    .filter((item) => item.index.includes(q) || item.value === q)
    .sort((a, b) => rank(a) - rank(b))
}
