import { test, type TestContext } from 'node:test'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { Vault } from '../../src/main/vault'
import { fieldContent } from '../../src/shared/formFields'
import { prepareAddresses } from '../../src/main/addressImport'
import { readSource } from '../../src/main/arcSwitch/source'
import { writeArcFolder, addLocalAddressBook } from '../arcSwitch'

function fixture(t: TestContext, legacy = false) {
  const root = mkdtempSync(join(tmpdir(), 'address-import-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeArcFolder(root)
  const path = addLocalAddressBook(root, legacy)
  const bytes = readFileSync(path)
  const names = readdirSync(root, { recursive: true })
  const verify = () => {
    assert.deepEqual(readFileSync(path), bytes)
    assert.deepEqual(readdirSync(root, { recursive: true }), names)
  }
  return { path, root, verify }
}
const fields = {
  name: 'Demo Contact',
  'address-line1': '10 Test Lane',
  'address-line2': 'Suite A',
  email: 'address-042@example.test',
  'address-level2': 'Test City',
  'postal-code': '12345',
}
const privateValues = /Demo Contact|10 Test Lane|address-042|Suite A|Account only|unexpected/

test('a general switch never includes contact tokens and a separate address review only offers local records', async (t) => {
  const { root, path, verify } = fixture(t)
  const source = readSource({
    root,
    standard: join(root, 'unused'),
    preferences: '',
    ticket: 'test',
    setup: true,
  })
  assert.doesNotMatch(JSON.stringify(source), privateValues)
  let stored: string | undefined
  const db = {
    read: () => stored,
    save: (item: string) => {
      stored = item
    },
  }
  const phrase = 'A temporary passphrase for an address test'
  const v = new Vault('fresh', db)
  assert.equal(v.previewAddresses(path).status, 'empty')
  await v.request({ op: 'create', phrase })
  const before = stored
  const canceled = v.previewAddresses(path)
  assert.ok(canceled.review)
  assert.doesNotMatch(JSON.stringify(canceled), privateValues)
  await v.request({ op: 'cancelImport' })
  assert.ok((await v.request({ op: 'importAddresses', id: canceled.review.id })).error)
  assert.equal(stored, before)
  const wrong = v.previewAddresses(path)
  assert.ok((await v.request({ op: 'importPasswords', id: wrong.review!.id })).error)
  assert.equal(stored, before)
  const { review } = v.previewAddresses(path)
  assert.ok(review)
  assert.deepEqual(review, { id: review.id, ready: 1, duplicates: 1, unsupported: 1, conflicts: 0 })
  const imported = await v.request({ op: 'importAddresses', id: review.id })
  assert.equal(imported.imported, 1)
  assert.equal(imported.items.length, 1)
  assert.notEqual(stored, before)
  assert.doesNotMatch(Buffer.from(db.read()!, 'base64').toString('utf8'), privateValues)
  const id = imported.items[0].id
  assert.deepEqual((await v.request({ op: 'edit', id })).entry, { kind: 'addresses', id, fields })
  const repeat = v.previewAddresses(path).review!
  assert.equal(repeat.ready, 0)
  assert.equal(repeat.duplicates, 2)
  v.lock()
  const picker = new Vault('fresh', db, { origin: 'https://shop.example.test', field: 'postal-code' })
  assert.equal((await picker.request({ op: 'unlock', phrase })).items.length, 1)
  assert.deepEqual(picker.selectedFields(id), { value: '12345' })
  assert.equal(picker.selectedFields(id, true), undefined)
  assert.equal((await picker.request({ op: 'edit', id })).entry, undefined)
  picker.lock()
  assert.equal(picker.selectedFields(id), undefined)
  verify()
})
test('legacy local address tables map street lines and do not supply passwords or card fields', (t) => {
  const { path, verify } = fixture(t, true)
  const { additions, review } = prepareAddresses(path, [])
  assert.equal(review.ready, 1)
  const [entry] = additions
  assert.deepEqual(entry.fields, fields)
  const origin = 'https://shop.example.test'
  assert.equal(fieldContent({ origin, field: 'address-line1' }, entry), '10 Test Lane')
  assert.equal(fieldContent({ origin, field: 'street-address' }, entry), '10 Test Lane, Suite A')
  assert.equal(fieldContent({ origin, field: 'cc-name' }, entry), undefined)
  assert.equal(fieldContent({ origin, field: 'username' }, entry), undefined)
  assert.equal(fieldContent({ origin, field: 'password' }, entry), undefined)
  verify()
})
