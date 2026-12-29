import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { linkSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { readLaunchFlag } from '../../src/main/launchFlag'

test('startup preferences accept only an independent one-byte choice and use the safer fallback on damage', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'arc-launch-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'Choice')
  const graphics = (file = path) => readLaunchFlag(file, { initial: true, invalid: false })
  const cookies = (file = path) => readLaunchFlag(file, { initial: false, invalid: true })
  assert.equal(graphics(), true)
  assert.equal(cookies(), false)
  for (const v of ['0', '1']) {
    writeFileSync(path, v)
    assert.equal(graphics(), v === '1')
    assert.equal(cookies(), v === '1')
  }
  for (const v of ['', '2', 'no', '0\n', '1\n', '\x00']) {
    writeFileSync(path, v)
    assert.equal(graphics(), false)
    assert.equal(cookies(), true)
  }
  const link = join(root, 'Link')
  writeFileSync(path, '1')
  symlinkSync(path, link)
  assert.equal(graphics(link), false)
  linkSync(path, join(root, 'Second copy'))
  assert.equal(graphics(), false)
  writeFileSync(path, '0')
  assert.equal(cookies(link), true)
  assert.equal(cookies(path), true)
  assert.equal(graphics(root), false)
  assert.equal(cookies(root), true)
})
