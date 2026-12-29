import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { enablePatches } from 'immer'
import { fileAddress, localFile, mediaTimeLabel } from '../../src/shared/localFile'
import { switchLocalPage } from '../../src/shared/arcLocalPage'
import { remainingDocuments, selectedFileURL } from '../../src/shared/documentLinks'
import {
  createWorkspace,
  newSpace,
  newProfile,
  openTab,
  pageFor,
  tabFor,
  uid,
  validateWorkspace,
} from '../../src/shared/workspace'
import { LibraryDB, WorkspaceStore } from '../../src/main/storage'
import { selectFile } from '../../src/main/fileReader'
import {
  documentPatches,
  matchDocumentFiles,
  selectedDocuments,
  verifyDocumentChoice,
} from '../../src/main/arcSwitch/documentPlan'
enablePatches()

function pick(name: string) {
  const id = crypto.randomUUID()
  return {
    name,
    choice: {
      address: localFile(fileAddress(id, name))!,
      file: { id, path: '/chosen/' + name, identity: id },
    },
  }
}
function sample() {
  const data = createWorkspace()
  const profile = data.profiles[0]
  const space = data.spaces[0]
  data.spaces.push(newSpace('Another', profile.id))
  const other = newProfile('Office')
  data.profiles.push(other)
  const office = newSpace('Studio', other.id)
  data.spaces.push(office)
  const title = 'Résumé #1.txt'
  const first = uid(),
    second = uid(),
    foreign = uid()
  profile.pendingDocuments = {
    [first]: { type: 'file', title },
    [second]: { type: 'file', title: 'Map.PDF' },
    [uid()]: { type: 'file', title },
  }
  other.pendingDocuments = { [foreign]: { type: 'file', title } }
  const link = 'arc://file/' + first
  const fav = openTab(data, link, { zone: 'favorites', spaceId: space.id }, title)
  fav.pages[0].home = { url: link, title }
  fav.pages[0].url = 'https://current.example/'
  const work = openTab(data, 'arc://file/' + foreign, { zone: 'today', spaceId: office.id }, title)
  const pin = openTab(data, link, { zone: 'pinned', spaceId: space.id }, title)
  data.archive.push({
    id: uid(),
    profileId: profile.id,
    when: Date.now(),
    reason: 'closed',
    from: { zone: 'today', spaceId: space.id },
    tab: tabFor(pageFor('arc://file/' + second, 'Map.PDF')),
  })
  const picked = [pick(title.normalize('NFD')), pick('Map.PDF')]
  const plan = matchDocumentFiles(data, profile.id, picked)
  return { data, profile, space, first, second, work, pin, fav, picked, plan, title }
}

test('reconnects a shared Favorite home, its pin and Archive in one edit, scoped to one Profile', () => {
  const { data, profile, first, second, work, pin, fav, picked, plan } = sample()
  assert.deepEqual(
    plan.files.map((f) => [f.id, f.where]),
    [
      [first, 'Personal'],
      [second, 'Archive'],
    ],
  )
  const { patches, files } = documentPatches(data, profile.id, picked, plan.files)
  assert.equal(files.length, 2)
  assert.equal(patches.length, new Set(patches.map((p) => JSON.stringify(p.path))).size)
  assert.doesNotMatch(JSON.stringify([plan.files, patches]), /chosen|identity/)
  const store = new WorkspaceStore(undefined, data)
  assert.equal(store.commit(store.revision, patches), null)
  const result = store.data
  validateWorkspace(result)
  const favorite = result.items[fav.id],
    pinned = result.items[pin.id]
  assert.ok(favorite.kind === 'tab' && pinned.kind === 'tab')
  assert.equal(favorite.pages[0].url, 'https://current.example/')
  assert.equal(favorite.pages[0].home?.url, picked[0].choice.address.url)
  assert.equal(pinned.pages[0].url, picked[0].choice.address.url)
  assert.equal(result.archive[0].tab.pages[0].url, picked[1].choice.address.url)
  assert.deepEqual(result.items[work.id], work)
  assert.equal(remainingDocuments(result, profile.id).length, 0)
})

test('only a whole page number on a local PDF survives as a reviewed destination', () => {
  const link = (fragment: string, title = 'Book.pdf') =>
    switchLocalPage('file:///Users/Sensitive/' + title + fragment)?.document
  for (const fragment of ['#page=3', '#PAGE=3', '#page=0003']) {
    assert.deepEqual(link(fragment), { type: 'file', title: 'Book.pdf', pdfPage: 3 })
  }
  for (const fragment of [
    '',
    '#page=-1',
    '#page=0',
    '#page=3.0',
    '#page=2147483648',
    '#page=99999999999',
    '#page=3&input=unknown',
    '#page=%33',
    '#javascript:alert(1)',
  ]) {
    assert.deepEqual(link(fragment), { type: 'file', title: 'Book.pdf' })
  }
  for (const title of ['Book.html', 'Book.pdf.txt', 'Book.xhtml']) {
    assert.deepEqual(link('#page=3', title), { type: 'file', title })
  }
})

test('rechecks the reviewed PDF page and leaves nonmatching filenames on their own first page', () => {
  const { data, profile, second, plan, picked } = sample()
  const link = profile.pendingDocuments![second]
  link.pdfPage = 19
  assert.throws(() => documentPatches(data, profile.id, picked, plan.files))
  const review = matchDocumentFiles(data, profile.id, picked)
  const { patches } = documentPatches(data, profile.id, picked, review.files)
  const store = new WorkspaceStore(undefined, data)
  assert.equal(store.commit(store.revision, patches), null)
  validateWorkspace(store.data)
  assert.equal(store.data.archive[0].tab.pages[0].url, picked[1].choice.address.url + '#page=19')
  const accented = { type: 'file' as const, title: 'Rêve.PDF', pdfPage: 2 }
  const choice = pick(accented.title.normalize('NFD')).choice.address
  assert.equal(selectedFileURL(accented, choice), choice.url + '#page=2')
  for (const name of ['Different.PDF', 'Rêve.txt', 'Rêve.pdf']) {
    const other = pick(name).choice.address
    assert.equal(selectedFileURL(accented, other), other.url)
  }
  assert.equal(selectedFileURL({ ...accented, pdfPage: -2 }, choice), choice.url)
})

test('media positions accept numeric clocks and ranges only on video or audio files', () => {
  const local = (fragment: string, name = 'Track.mp3') =>
    switchLocalPage('file:///example/' + name + '#' + fragment)?.document
  for (const [fragment, normalized, label] of [
    ['t=03.5', '3.5', '0:03.5'],
    ['t=npt:00:59.07,60.708', '59.07,60.708', '0:59.07–1:00.708'],
    ['t=1:00:00.001', '3600.001', '1:00:00.001'],
    ['t=,12', '0,12', '0:00–0:12'],
    ['t=0,00:00:02.500', '0,2.5', '0:00–0:02.5'],
  ]) {
    const link = local(fragment)!
    assert.equal(mediaTimeLabel(link.mediaTime!), label)
    const file = pick('Track.mp3').choice.address
    assert.equal(selectedFileURL(link, file), file.url + '#t=' + normalized)
    const other = pick('Track.m4a').choice.address
    assert.equal(selectedFileURL(link, other), other.url)
  }
  for (const fragment of [
    't=0',
    't=-1',
    't=1e2',
    't=Infinity',
    't=NaN',
    't=1.0001',
    't=2147483648',
    't=1:60:00',
    't=00:60',
    't=10,10',
    't=3,1',
    't=1,',
    't=,',
    't=%31',
    't=1&track=secret',
    't=12#name',
    'page=3',
    't=2,3,4',
  ])
    assert.deepEqual(local(fragment), { type: 'file', title: 'Track.mp3' })
  for (const title of ['Book.PDF', 'Index.html', 'Read.txt', 'Logo.png']) {
    const link = local('t=2.3', title)!
    assert.deepEqual(link, { type: 'file', title })
    const file = pick(title).choice.address
    assert.equal(selectedFileURL({ ...link, mediaTime: { startMs: 1500 } }, file), file.url)
  }
  const link = local('t=4.5', 'Trail.WEBM')!
  const file = pick('Trail.WEBM').choice.address
  assert.equal(selectedFileURL(link, file), file.url + '#t=4.5')
  assert.equal(selectedFileURL({ ...link, mediaTime: { startMs: 3, endMs: NaN } }, file), file.url)
})

test('changing either end of a proposed media selection invalidates the batch', () => {
  const { data, profile, second } = sample()
  const link = profile.pendingDocuments![second]
  link.title = 'Film.mp4'
  link.mediaTime = { startMs: 1000, endMs: 5000 }
  const choices = [pick(link.title)]
  const review = matchDocumentFiles(data, profile.id, choices)
  assert.equal(review.files.length, 1)
  for (const time of [
    { startMs: 2000, endMs: 5000 },
    { startMs: 1000, endMs: 4999 },
    { startMs: 1000 },
  ]) {
    link.mediaTime = time
    assert.throws(() => documentPatches(data, profile.id, choices, review.files))
  }
})

test('duplicate filenames, unsupported files and case differences never acquire a suggested link', () => {
  const { data, profile, picked, title, space } = sample()
  const another = uid()
  profile.pendingDocuments![another] = { type: 'file', title }
  openTab(data, 'arc://file/' + another, { zone: 'today', spaceId: space.id })
  const plan = matchDocumentFiles(data, profile.id, [
    ...picked,
    pick('Map.PDF'),
    pick('map.pdf'),
    pick(' ' + title),
    { name: 'bad.txt' },
  ])
  assert.equal(plan.ambiguous, 3)
  assert.equal(plan.skipped, 3)
  assert.deepEqual(plan.files, [])
  assert.equal(plan.choices.size, 0)
})

test('a stale review cannot attach a removed, moved or ambiguous link and accepts only distinct reviewed IDs', () => {
  const { data, profile, plan, first, picked, title, space } = sample()
  const preview = { ticket: uid(), profileId: profile.id, ...plan }
  for (const ids of [[first, first], [uid()], []]) assert.throws(() => selectedDocuments(preview, ids))
  const rows = selectedDocuments(preview, [first])
  const lone = documentPatches(data, profile.id, picked, rows)
  assert.deepEqual(lone.files, [picked[0].choice.file])
  assert.ok(!lone.patches.some((p) => p.path[0] === 'archive'))
  const another = uid()
  const old = space.name
  space.name = 'Moving'
  assert.throws(() => documentPatches(data, profile.id, picked, rows))
  space.name = old
  profile.pendingDocuments![another] = { type: 'file', title }
  openTab(data, 'arc://file/' + another, { zone: 'today', spaceId: space.id })
  assert.throws(() => documentPatches(data, profile.id, picked, rows))
  delete profile.pendingDocuments![first]
  assert.throws(() => documentPatches(data, profile.id, picked, rows))
})

test('revalidates the file identity at confirmation and can remove a rejected grant without affecting others', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'arc-link-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const path = join(home, 'Sample.txt')
  await writeFile(path, 'first')
  const chosen = (await selectFile(path))!
  await verifyDocumentChoice(chosen)
  await rename(path, join(home, 'Old.txt'))
  await writeFile(path, 'other')
  await assert.rejects(verifyDocumentChoice(chosen), /changed/)
  const db = new LibraryDB()
  t.after(() => db.close())
  const other = (await selectFile(path))!
  db.rememberDocuments('profile', [chosen.file, other.file])
  db.forgetDocuments('different', [chosen.file])
  assert.deepEqual(db.document('profile', chosen.file.id), chosen.file)
  db.forgetDocuments('profile', [chosen.file])
  assert.equal(db.document('profile', chosen.file.id), undefined)
  assert.deepEqual(db.document('profile', other.file.id), other.file)
})
