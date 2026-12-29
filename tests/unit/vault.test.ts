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
  assert.equal(picker.selectedFields(card.items[1].id), undefined)
  assert.equal(picker.selectedFields(other.items[2].id), undefined)
  assert.deepEqual(picker.selectedFields(id), { value: login.password })
  assert.equal(picker.selectedFields(id, true), undefined)
  const form = new Vault('one', db, {
    field: 'password',
    origin: 'https://example.org:8443',
    offerUsername: true,
  })
  await form.request({ op: 'unlock', phrase })
  assert.deepEqual(form.selectedFields(id), { value: login.password })
  assert.deepEqual(form.selectedFields(id, true), { value: login.password, username: login.username })
  assert.equal(form.selectedFields(other.items[2].id, true), undefined)
  assert.equal(form.selectedFields(card.items[1].id, true), undefined)
  form.lock()
  assert.equal(form.selectedFields(id, true), undefined)
  picker.lock()
  assert.equal(picker.selectedFields(id), undefined)
})

const passwordsFile = () =>
  Buffer.from(
    '\ufeffname,url,username,password,note\r\n' +
      [
        'Demo,https://example.test/one,mock,"Demo,""quoted""","line 1\r\nline 2"',
        'Demo,https://EXAMPLE.test/two,mock,"Demo,""quoted""","line 1\r\nline 2"',
        'Demo,https://example.test:8443/path,, demo ,',
        'Demo,https://collision.test/,user,demo,a',
        'Demo,https://collision.test/,user,demo,b',
        'Demo,https://example.org:8443/,test@invalid.example,different,',
        'Demo,https://not-supported.test/,,,',
        'Demo,http://example.test/,user,demo,',
        'Demo,android://not-supported/,user,demo,',
      ].join('\r\n') +
      '\r\n',
  )

test('a password export is reviewed inside the unlocked Profile, sealed atomically and never overwrites existing entries', async () => {
  const disk = library()
  const vault = new Vault('fresh', disk)
  const source = passwordsFile()
  assert.equal(vault.previewPasswords(source).status, 'empty')
  assert.ok(source.every((v) => v === 0))
  await vault.request({ op: 'create', phrase })
  await vault.request({ op: 'save', entry: login })
  const before = disk.read()
  const buffer = passwordsFile()
  const result = vault.previewPasswords(buffer)
  assert.ok(buffer.every((v) => v === 0))
  assert.doesNotMatch(JSON.stringify(result), /quoted|line 1|example\.test|different/)
  const id = result.review!.id
  assert.deepEqual(result.review, { id, ready: 2, unsupported: 3, conflicts: 3, duplicates: 1 })
  assert.equal(disk.read(), before)
  const imported = await vault.request({ op: 'importPasswords', id })
  assert.equal(imported.imported, 2)
  assert.equal(imported.items.length, 3)
  assert.doesNotMatch(JSON.stringify(imported), /quoted|line 1/)
  assert.ok(!Buffer.from(disk.read()!, 'base64').includes('example.test'))
  const edit = await vault.request({ op: 'edit', id: imported.items[1].id })
  assert.deepEqual(edit.entry, {
    id: imported.items[1].id,
    kind: 'passwords',
    site: 'https://example.test',
    username: 'mock',
    password: 'Demo,"quoted"',
    note: 'line 1\r\nline 2',
  })
  const emptyName = await vault.request({ op: 'edit', id: imported.items[2].id })
  assert.equal((emptyName.entry as SavedLogin).password, ' demo ')
  assert.equal((emptyName.entry as SavedLogin).site, 'https://example.test:8443')
  assert.ok((await vault.request({ op: 'importPasswords', id })).error)
  const repeat = vault.previewPasswords(passwordsFile())
  assert.equal(repeat.review?.ready, 0)
  assert.equal(repeat.review?.duplicates, 3)
  assert.equal(repeat.review?.conflicts, 3)
  vault.lock()
  const again = await new Vault('fresh', disk).request({ op: 'unlock', phrase })
  assert.deepEqual(again.items, imported.items)
})
test('CSV previews expire on cancel or lock, reject ambiguous rows and survive a failed save without partial changes', async () => {
  const disk = library(),
    v = new Vault('sample', disk)
  await v.request({ op: 'create', phrase })
  const before = disk.read()
  for (const s of [
    'url,username,password\nhttps://invalid.example,,extra,column',
    'url,username,password\n"unclosed',
    'login,password\na,b',
    'url,username,password,password\na,b,c,d',
    'url,username,password\nhttps://invalid.example,,ab"cd',
    'url,username,password\nhttps://invalid.example,,"ab"cd',
    '\0',
  ]) {
    const view = v.previewPasswords(Buffer.from(s))
    assert.ok(view.error)
    assert.ok(!view.review)
    assert.equal(disk.read(), before)
  }
  for (const op of ['cancelImport', 'lock'] as const) {
    const id = v.previewPasswords(passwordsFile()).review!.id
    await v.request({ op })
    if (op === 'lock') await v.request({ op: 'unlock', phrase })
    assert.ok((await v.request({ op: 'importPasswords', id })).error)
    assert.equal(disk.read(), before)
  }
  const id = v.previewPasswords(passwordsFile()).review!.id
  disk.setReadOnly()
  const failed = await v.request({ op: 'importPasswords', id })
  assert.ok(failed.error)
  assert.equal(failed.items.length, 0)
  assert.equal(disk.read(), before)
})

test('a sign-in picker only exposes eligible account labels and never answers a field request', async () => {
  const disk = library()
  const editor = new Vault('one', disk)
  await editor.request({ op: 'create', phrase })
  const passwords = await editor.request({ op: 'save', entry: login })
  const port = await editor.request({ op: 'save', entry: { ...login, site: 'https://example.org' } })
  const invalid = await editor.request({ op: 'save', entry: { ...login, username: 'name:ambiguous' } })
  const cards = await editor.request({ op: 'save', entry: credit })
  const dest = { origin: 'https://example.org:8443', field: 'http', scheme: 'Basic' } as const
  const picker = new Vault('one', disk, dest)
  const id = passwords.items[0].id
  assert.equal(picker.selectedSignIn(id), undefined)
  const unlocked = await picker.request({ op: 'unlock', phrase })
  assert.deepEqual(unlocked.items, passwords.items)
  assert.ok(!JSON.stringify(unlocked).includes(login.password))
  assert.equal((await picker.request({ op: 'edit', id })).entry, undefined)
  assert.equal(picker.selectedFields(id), undefined)
  assert.equal(picker.selectedSignIn(port.items[1].id), undefined)
  assert.equal(picker.selectedSignIn(invalid.items[2].id), undefined)
  assert.equal(picker.selectedSignIn(cards.items[3].id), undefined)
  assert.deepEqual(picker.selectedSignIn(id), { username: login.username, password: login.password })
  const form = new Vault('one', disk, { field: 'password', origin: dest.origin })
  await form.request({ op: 'unlock', phrase })
  assert.equal(form.selectedSignIn(id), undefined)
  assert.equal(editor.selectedSignIn(id), undefined)
  await editor.request({ op: 'remove', id })
  assert.equal(picker.selectedSignIn(id), undefined)
  picker.lock()
  assert.equal(picker.selectedSignIn(id), undefined)
})
