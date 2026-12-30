import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { prepareSwitch } from '../../src/main/arcSwitch/prepare'
import { readSource } from '../../src/main/arcSwitch/source'
import { SwitchTransaction } from '../../src/main/arcSwitch/journal'
import { LibraryDB, WorkspaceStore } from '../../src/main/storage'
import type { SwitchRequest } from '../../src/shared/arcSwitch'
import { writeArcFolder } from '../arcSwitch'
import { expect, test } from './browser'

// Leave the real staging marker in a closed test workspace. Simulate losing
// power after writing downloads and the receipt but before the sidebar rename.
function interruptedCopy(home: string, root: string) {
  const store = new WorkspaceStore(home)
  const library = new LibraryDB(home)
  try {
    const ticket = randomUUID()
    const plan = readSource({ root, standard: '', preferences: '', ticket, setup: false })
    const row = plan.profiles[0]
    const profiles = [row.id]
    const bundle = prepareSwitch(plan, {
      ticket,
      profiles,
      categories: ['history', 'downloads', 'media'],
      reopen: false,
    })
    const tx = new SwitchTransaction(home, store, library, bundle)
    tx.stage(row.id, [...row.history!.rows()])
    for (const c of plan.captures)
      if (bundle.data.media.some((v) => v.id === c.data.id)) tx.picture(c.data.id, c.bytes)
    store.publishSwitch = () => {
      throw Error('interrupted at rename')
    }
    expect(() => tx.finish()).toThrow('interrupted at rename')
    expect(library.downloads(row.id).length).toBeGreaterThan(0)
    expect(library.get('arc-switch-staging', null)).toBeTruthy()
    return row.id
  } finally {
    library.close()
  }
}

test('relaunch hides an interrupted copy and permits another switch without reviving its visits', async ({
  desktop: d,
}) => {
  await d.skip()
  const root = join(d.profile, 'Old Arc')
  writeArcFolder(root, 24000)
  const before = await d.snapshot()
  await d.shutdown()
  const missing = interruptedCopy(d.profile, root)
  await d.launch()
  const actual = await d.page.evaluate(() => window.arc.request('bootstrap', undefined))
  expect(actual.data.profiles.map((p) => p.id)).toEqual(before.profiles.map((p) => p.id))
  expect(actual.data.spaces.map((s) => s.id)).toEqual(before.spaces.map((s) => s.id))
  expect(actual.downloads.some((v) => v.profileId === missing)).toBe(false)
  expect(actual.data.media.some((v) => v.profileId === missing)).toBe(false)
  await d.app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, root)
  const retry = await d.page.evaluate(async () => {
    const send = (op: SwitchRequest) => window.arc.request('switchArc', op)
    const previous = await send({ op: 'report' })
    const chosen = await send({ op: 'choose' })
    if (chosen.stage !== 'chosen') throw Error('Missing folder')
    const { ticket } = chosen
    const review = await send({ op: 'inspect', ticket })
    if (review.stage !== 'review') throw Error('Missing preview')
    const next = await send({
      op: 'apply',
      choice: { ticket, profiles: [review.preview.profiles[0].id], categories: [], reopen: false },
    })
    return { previous: previous.stage, stage: next.stage }
  })
  expect(retry).toEqual({ previous: 'empty', stage: 'done' })
  const db = new DatabaseSync(join(d.profile, 'Library.sqlite'), { readOnly: true })
  try {
    for (const table of ['history', 'visitLog', 'visitDays', 'visitTypes', 'downloads'])
      expect(db.prepare('SELECT COUNT(*) n FROM ' + table + ' WHERE profile=?').get(missing)?.n).toBe(0)
    expect(db.prepare("SELECT value FROM prefs WHERE key='arc-switch-staging'").get()?.value).toBe(
      'null',
    )
  } finally {
    db.close()
  }
  await d.restart()
  const after = await d.snapshot()
  expect(after.profiles.some((p) => p.id === missing)).toBe(false)
  expect(after.spaces.filter((s) => s.name === 'Fieldwork')).toHaveLength(1)
})
