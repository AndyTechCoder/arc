import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { directoryName, MB, readRegular, SourceFolder, SwitchError } from './files'

export const dictionaryFile = 'Custom Dictionary.txt'
const maxBytes = 4 * MB
const marker = 'checksum_v1 = '
const decoding = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Chromium limits an entry to 99 UTF-8 bytes. Keep spelling, case and
// combining marks, but never offer control codes or invisible entries.
export function validWord(word: unknown): word is string {
  return (
    typeof word === 'string' &&
    word.isWellFormed() &&
    Buffer.byteLength(word) <= 99 &&
    /[\p{L}\p{N}]/u.test(word) &&
    !/[\p{White_Space}\p{Cc}\p{Bidi_Control}\uFEFF\u200B]/u.test(word)
  )
}

export function dictionaryWords(raw: Buffer) {
  let text: string
  try {
    text = decoding.decode(raw)
  } catch {
    throw new SwitchError('Choose a UTF-8 copy of Custom Dictionary.txt.')
  }
  // Match Chromium's on-disk corruption check over the original bytes,
  // before changing line endings, whitespace or Unicode normalization.
  const at = text.lastIndexOf(marker)
  if (at >= 0) {
    const expected = text.slice(at + marker.length)
    text = text.slice(0, at)
    const actual = createHash('md5').update(text).digest('hex')
    if ((at > 0 && !text.endsWith('\n')) || actual !== expected)
      throw new SwitchError('The dictionary checksum does not match. Choose another copy or a backup.')
  }
  const unique = new Set<string>()
  const words: string[] = []
  let skipped = 0,
    repeated = 0
  for (const line of text.replace(/^\uFEFF/, '').split('\n')) {
    const word = line.trim()
    if (!word) continue
    if (/^checksum_v\d+\b/.test(word))
      throw new SwitchError('Unrecognized dictionary checksum. Choose another copy.')
    if (!validWord(word)) {
      skipped++
      continue
    }
    const key = word.normalize('NFC')
    if (unique.has(key)) {
      repeated++
      continue
    }
    unique.add(key)
    words.push(word)
    if (words.length > 20000)
      throw new SwitchError('Choose a smaller dictionary with up to 20,000 words.')
  }
  return { words, skipped, repeated }
}

// Read only the active file under the selected Profile. A backup may
// contain deleted words, so it always needs an explicit file choice.
export function profileDictionary(root: string, directory: string) {
  if (!directoryName(directory)) return
  const buffer = new SourceFolder(root).bytes(['User Data', directory, dictionaryFile], maxBytes)
  return buffer && dictionaryWords(buffer)
}

export function chosenDictionary(path: string) {
  const name = basename(path)
  if (name !== dictionaryFile && name !== dictionaryFile + '.backup')
    throw new SwitchError('Choose Custom Dictionary.txt or Custom Dictionary.txt.backup.')
  const buffer = readRegular(path, maxBytes)
  if (!buffer) throw new SwitchError('This dictionary is no longer available.')
  return { ...dictionaryWords(buffer), backup: name.endsWith('.backup') }
}
