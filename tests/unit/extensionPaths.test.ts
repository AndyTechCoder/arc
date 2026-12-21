import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { join, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { extensionPath, storeRootFor } from '../../src/main/extensionPaths'

test('Web Store locations accept an aliased session root and the physical installation in the same Profile', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'arc-store-path-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const actual = join(temp, 'Private', 'Temporary Files')
  const alias = join(temp, 'Temporary Files')
  mkdirSync(actual, { recursive: true })
  symlinkSync(actual, alias, 'junction')
  const session = (name: string) => ({ getStoragePath: () => join(alias, name) })
  const one = session('Home')
  const two = session('Studio')
  const id = 'a'.repeat(32)
  const folder = join(id, '1.2.3_0')
  const home = extensionPath(one)
  const book = extensionPath(two)
  mkdirSync(join(home, folder), { recursive: true })
  mkdirSync(join(book, folder), { recursive: true })
  const physical = realpathSync.native(home)
  assert.notEqual(home, physical)
  assert.equal(storeRootFor(one, join(home, folder)), home)
  assert.equal(storeRootFor(one, join(physical, folder)), physical)
  assert.equal(storeRootFor(two, join(physical, folder)), undefined)
  assert.equal(storeRootFor(one, join(book, folder)), undefined)
  assert.equal(storeRootFor(one, join(physical + ' copy', folder)), undefined)
  assert.equal(storeRootFor(one, home + sep + '..' + sep + folder), undefined)
  const unrelated = join(temp, 'Developer')
  symlinkSync(physical, unrelated, 'junction')
  assert.equal(storeRootFor(one, join(unrelated, folder)), undefined)
})
