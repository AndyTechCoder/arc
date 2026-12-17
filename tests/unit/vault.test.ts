import assert from 'node:assert/strict'
import test from 'node:test'
import { Vault } from '../../src/main/vault'
import {
  cardName,
  cardNumber,
  currentCard,
  loginOrigin,
  type SavedCard,
  type SavedLogin,
} from '../../src/shared/savedData'

// Synthetic account and the public test number used by payment sandboxes.
const phrase = 'Example phrase for a temporary test profile'
const login: SavedLogin = {
  kind: 'passwords',
  id: '',
  site: 'https://EXAMPLE.ORG:8443/account?q=do-not-save',
  username: 'test@invalid.example',
  password: 'Generated fixture only',
  note: 'Test memo',
}
const credit: SavedCard = {
  kind: 'cards',
  id: '',
  number: '4242 4242 4242 4242',
  name: 'Test Fixture',
  nickname: 'Test only',
  month: 12,
  year: new Date().getFullYear() + 5,
}
function library() {
  let stored: string | undefined,
    readOnly = false
  return {
    read: () => stored,
    save: (s: string) => {
      if (readOnly) throw Error('database full')
      stored = s
    },
    setReadOnly: () => {
      readOnly = true
    },
  }
}
test('login and payment labels are normalized without paths, queries, credentials or payment codes', () => {
  assert.equal(loginOrigin('example.org/sign-in'), 'https://example.org')
  assert.equal(loginOrigin(login.site), 'https://example.org:8443')
  for (const site of [
    'file:///etc/hosts',
    'https://alice@example.org',
    'http://example.org',
    'javascript:alert(1)',
    'https://example.org\\@invalid.example',
    'https://a b',
  ])
    assert.equal(loginOrigin(site), '')
  assert.equal(cardName(cardNumber(credit.number)), 'Visa')
  for (const n of ['123', '0000000000000000', '4242 4242 4242 4243', '4242*4242*4242*4242'])
    assert.equal(cardNumber(n), '')
  assert.equal(currentCard(credit, new Date(credit.year, 11, 31)), true)
  assert.equal(currentCard(credit, new Date(credit.year + 1, 0, 1)), false)
  assert.equal(currentCard({ ...credit, month: 0 }), false)
})
test('entries are scoped, encrypted, editable, mask by default and reject replay from a different profile', async () => {
  const disk = library()
  const vault = new Vault('one', disk)
  assert.equal((await vault.request({ op: 'state' })).status, 'empty')
  assert.match((await vault.request({ op: 'create', phrase: 'short' })).error!, /12/)
  assert.equal((await vault.request({ op: 'create', phrase })).status, 'unlocked')
  const empty = disk.read()!
  const first = await vault.request({ op: 'save', entry: login })
  assert.equal(first.items[0].title, 'example.org:8443')
  assert.ok(!JSON.stringify(first).includes(login.password))
  assert.ok(!JSON.stringify(first).includes(login.note))
  const id = first.items[0].id
  const saved = await vault.request({ op: 'edit', id })
  assert.deepEqual(saved.entry, { ...login, site: 'https://example.org:8443', id })
  assert.match((await vault.request({ op: 'save', entry: login })).error!, /already/)
  const injected = { ...credit, cvc: 'test-value' }
  const second = await vault.request({ op: 'save', entry: injected })
  assert.equal(second.items[1].title, 'Test only  •••• 4242')
  assert.ok(!JSON.stringify(second).includes('42424242'))
  const card = await vault.request({ op: 'edit', id: second.items[1].id })
  assert.equal(Object.hasOwn(card.entry!, 'cvc'), false)
  const sealed = disk.read()!
  const raw = Buffer.from(sealed, 'base64')
  assert.ok(!Buffer.from(empty, 'base64').subarray(17, 29).equals(raw.subarray(17, 29)))
  for (const value of [
    login.password,
    login.username,
    '4242424242424242',
    'example.org',
    credit.name,
    phrase,
  ])
    assert.equal(raw.includes(value), false)
  vault.lock()
  assert.equal((await vault.request({ op: 'edit', id })).entry, undefined)
  const other = new Vault('two', disk)
  assert.equal((await other.request({ op: 'unlock', phrase })).status, 'locked')
  assert.equal((await vault.request({ op: 'unlock', phrase: phrase + 'x' })).status, 'locked')
  assert.equal((await vault.request({ op: 'create', phrase })).status, 'locked')
  assert.equal(disk.read(), sealed)
  const tampered = Buffer.from(raw)
  tampered[50] ^= 8
  disk.save(tampered.toString('base64'))
  assert.equal((await vault.request({ op: 'unlock', phrase })).status, 'locked')
  disk.save(sealed)
  assert.equal((await vault.request({ op: 'unlock', phrase })).status, 'unlocked')
  assert.equal(
    (await vault.request({ op: 'save', entry: { ...login, username: 'updated', id } })).items[0]
      .subtitle,
    'updated',
  )
  assert.equal((await vault.request({ op: 'remove', id })).items.length, 1)
  const next = 'Another synthetic phrase'
  assert.equal((await vault.request({ op: 'change', current: phrase, phrase: next })).error, undefined)
  vault.lock()
  assert.equal((await vault.request({ op: 'unlock', phrase })).status, 'locked')
  assert.equal((await vault.request({ op: 'unlock', phrase: next })).items.length, 1)
  disk.setReadOnly()
  const failed = await vault.request({ op: 'save', entry: login })
  assert.match(failed.error!, /save/)
  assert.equal(failed.items.length, 1)
})
test('leaving a window during derivation cannot create or reopen data and a stale editor cannot overwrite it', async () => {
  const disk = library()
  const owner = new Vault('profile', disk)
  const first = owner.request({ op: 'create', phrase })
  owner.lock()
  assert.equal((await first).status, 'empty')
  assert.equal(disk.read(), undefined)
  await owner.request({ op: 'create', phrase })
  const peer = new Vault('profile', disk)
  const opening = peer.request({ op: 'unlock', phrase })
  peer.lock()
  assert.equal((await opening).status, 'locked')
  assert.equal((await peer.request({ op: 'unlock', phrase })).status, 'unlocked')
  await owner.request({ op: 'save', entry: login })
  assert.equal((await peer.request({ op: 'save', entry: credit })).status, 'locked')
  assert.equal((await owner.request({ op: 'state' })).items.length, 1)
})

test('deleting a Profile removes only that Profile’s encrypted data', async () => {
  const { LibraryDB } = await import('../../src/main/storage')
  const library = new LibraryDB()
  try {
    library.put('protected-data-a', 'sealed-a')
    library.put('protected-data-b', 'sealed-b')
    library.clearProfile('a')
    assert.equal(library.get('protected-data-a', undefined), undefined)
    assert.equal(library.get('protected-data-b', undefined), 'sealed-b')
  } finally {
    library.close()
  }
})

test('a field picker sees matching labels only and cannot edit, save, decrypt other records or send after locking', async () => {
  const db = library()
  const editor = new Vault('one', db)
  await editor.request({ op: 'create', phrase })
  const passwords = await editor.request({ op: 'save', entry: login })
  const card = await editor.request({ op: 'save', entry: credit })
  const other = await editor.request({ op: 'save', entry: { ...login, site: 'https://other.example' } })
  editor.lock()
  const picker = new Vault('one', db, { origin: 'https://example.org:8443', field: 'password' })
  const matches = await picker.request({ op: 'unlock', phrase })
  assert.deepEqual(matches.items, passwords.items)
  const id = matches.items[0].id
  assert.equal((await picker.request({ op: 'edit', id })).entry, undefined)
  assert.equal((await picker.request({ op: 'remove', id })).items.length, 1)
  assert.equal(picker.selectedValue(card.items[1].id), undefined)
  assert.equal(picker.selectedValue(other.items[2].id), undefined)
  assert.equal(picker.selectedValue(id), login.password)
  picker.lock()
  assert.equal(picker.selectedValue(id), undefined)
})
