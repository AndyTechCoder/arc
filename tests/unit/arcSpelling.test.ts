import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises'
import {
  chosenDictionary,
  dictionaryFile,
  dictionaryWords,
  profileDictionary,
  validWord,
} from '../../src/main/arcSwitch/spelling'

function fixture(text: string) {
  return Buffer.from(text + 'checksum_v1 = ' + createHash('md5').update(text).digest('hex'))
}

test('modern and legacy spelling dictionaries keep the first spelling, accents and case', () => {
  const text = 'ArcKit\nArckit\n新幹線\nO’Connell\nCafe\u0301\nCafé\narc\u202ekit\n\n'
  const result = {
    words: ['ArcKit', 'Arckit', '新幹線', 'O’Connell', 'Cafe\u0301'],
    skipped: 1,
    repeated: 1,
  }
  assert.deepEqual(dictionaryWords(fixture(text)), result)
  assert.deepEqual(dictionaryWords(Buffer.from('\uFEFF' + text.replaceAll('\n', '\r\n'))), result)
  assert.deepEqual(dictionaryWords(fixture('')).words, [])
  assert.equal(validWord('花'.repeat(33)), true)
  assert.equal(validWord('花'.repeat(34)), false)
  assert.equal(validWord('a\0b'), false)
  assert.equal(validWord('test\ud800'), false)
  assert.equal(validWord('test\nagain'), false)
  assert.equal(validWord('C++'), true)
  assert.equal(validWord('«»'), false)
})

test('no spelling preview from malformed UTF-8, a damaged file or a partial checksum', () => {
  assert.throws(() => dictionaryWords(Buffer.from([0xc3, 0x28])), /UTF-8/)
  const valid = fixture('ArcKit\n')
  valid[0] = 66
  assert.throws(() => dictionaryWords(valid), /checksum/)
  assert.throws(() => dictionaryWords(Buffer.from('ArcKit\nchecksum_v1 = ')), /checksum/)
  assert.throws(() => dictionaryWords(Buffer.from('ArcKit\nchecksum_v2 = abc')), /checksum/)
  assert.throws(() => dictionaryWords(fixture('word')), /checksum/)
})

test('only the selected Arc Profile’s active dictionary is automatic. A backup is a separate choice', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'arc-words-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, 'User Data', 'Default')
  await mkdir(folder, { recursive: true })
  const current = join(folder, dictionaryFile)
  const backup = current + '.backup'
  const original = fixture('Caldera\n')
  await writeFile(backup, fixture('Arborist\n'))
  assert.equal(profileDictionary(root, 'Default'), undefined)
  assert.equal(profileDictionary(root, '../Default'), undefined)
  assert.deepEqual(chosenDictionary(backup), {
    words: ['Arborist'],
    repeated: 0,
    skipped: 0,
    backup: true,
  })
  await writeFile(current, original)
  assert.deepEqual(profileDictionary(root, 'Default')?.words, ['Caldera'])
  assert.deepEqual(chosenDictionary(current).words, ['Caldera'])
  await symlink(folder, join(root, 'User Data', 'Profile 2'))
  assert.throws(() => profileDictionary(root, 'Profile 2'), /links/)
  assert.throws(() => chosenDictionary(join(folder, 'History')), /Choose/)
  assert.deepEqual(await readFile(current), original)
})
