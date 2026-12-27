import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { actionHistory, prepareActions, recordAction } from '../../src/main/actionHistory'
import { LibraryDB } from '../../src/main/storage'
import { createWorkspace } from '../../src/shared/workspace'
import { matches, resultKey } from '../../src/shared/ranking'

const day = 86_400_000

test('Actions balances recent execution against past frequency, bounded by available matches', () => {
  const db = new LibraryDB()
  const data = createWorkspace()
  const space = data.spaces[0]
  const profile = space.profileId
  const actions = (now: number, input = '') =>
    matches({
      data,
      space,
      input,
      actionsOnly: true,
      mode: 'new',
      recent: [],
      history: [],
      suggestions: [],
      memory: db.commandMemory(profile, input, now),
    }).map(resultKey)
  for (let i = 0; i < 6; i++) db.recordPick(profile, '', 'action:history', day + i)
  db.recordPick(profile, '', 'action:downloads', 100 * day)
  assert.equal(actions(100 * day)[0], 'action:downloads')
  assert.equal(actions(100 * day, 'History')[0], 'action:history')
  assert.equal(actions(200 * day)[0], 'action:history')
  assert.deepEqual(db.commandMemory('different', '').activity, {})
  db.removeHistory(profile, undefined, 99 * day)
  assert.equal(actions(100 * day)[0], 'action:history')
  assert.deepEqual(Object.keys(db.commandMemory(profile, '').activity), ['history'])
  db.removeHistory(profile)
  assert.deepEqual(db.commandMemory(profile, '').activity, {})
  db.close()
})

test('old action counters keep working, the last fifteen times are retained and clearing removes them', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE actionUsage(profile TEXT,id TEXT,uses INTEGER,touched INTEGER,PRIMARY KEY(profile,id));
    INSERT INTO actionUsage VALUES('a','history',40,100);`)
  prepareActions(db)
  const before = actionHistory(db, 'a', 100)
  assert.equal(before.usage.history, 40)
  assert.equal(before.activity.history, 4)
  for (let i = 1; i <= 16; i++) recordAction(db, 'a', 'action:history', 100 + i)
  const row = db.prepare('SELECT times FROM actionTimes').get()!
  assert.deepEqual(
    JSON.parse(String(row.times)),
    Array.from({ length: 15 }, (_, i) => 102 + i),
  )
  assert.equal(actionHistory(db, 'a', 116).usage.history, 56)
  recordAction(db, 'a', 'action:unlisted', 117)
  recordAction(db, 'a', 'https://example.test/', 118)
  recordAction(db, 'a', 'extension:invalid', 119)
  assert.deepEqual(Object.keys(actionHistory(db, 'a', 120).activity), ['history'])
  db.exec('DELETE FROM actionUsage')
  assert.equal(db.prepare('SELECT times FROM actionTimes').get(), undefined)
  db.close()
})

test('typed actions get a repeat boost only on the second run, independently of exact picks', () => {
  const db = new LibraryDB()
  try {
    const data = createWorkspace()
    const space = data.spaces[0]
    const profile = space.profileId
    const list = (input: string, actionsOnly = false) =>
      matches({
        data,
        space,
        input,
        actionsOnly,
        mode: 'new',
        recent: [],
        history: [],
        suggestions: [],
        memory: db.commandMemory(profile, input, day),
      }).map(resultKey)
    const folder = 'action:newFolder'
    const initial = list('new')
    assert.notEqual(initial[0], folder)
    assert.ok(initial.includes(folder))
    db.recordPick(profile, 'new f', folder, day - 100)
    assert.equal(list('', true)[0], folder)
    assert.equal(list('new f')[0], folder)
    assert.deepEqual(list('new'), initial)
    db.recordPick(profile, '', folder, day)
    assert.equal(list('new')[0], folder)
    assert.equal(list('new', true)[0], folder)
    assert.equal(list('new space')[0], 'action:newSpace')
    assert.equal(list('ne')[0].startsWith('action:'), false)
    db.removeHistory(profile)
    assert.deepEqual(list('new'), initial)
  } finally {
    db.close()
  }
})
