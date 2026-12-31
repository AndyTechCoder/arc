import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { readEaselSource } from '../../src/main/easelSource'
import { MAX_BOARDS, readCollection } from '../../src/shared/easelArchive'

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'easel-boards-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('selected Easels keep Finder order and separate same-named folders, viewers and assets', async (t) => {
  const root = await fixture(t)
  const paths: string[] = []
  for (const [i, title] of ['Draft', 'Revise', 'Publish'].entries()) {
    const dir = join(root, title, 'Today')
    await mkdir(join(dir, 'images'), { recursive: true })
    const board = JSON.stringify({
      title,
      objects: [
        {
          frame: { x: 0.15, y: 0.21, width: 0.6, height: 0.4 },
          content: { type: 'image', src: 'images/Cover.png' },
        },
      ],
    })
    await writeFile(join(dir, 'images', 'Cover.png'), title)
    await writeFile(
      join(dir, 'index.html'),
      '<script type="application/json" id="easel-data">' + board + '</script>',
    )
    await writeFile(join(dir, 'easel.json'), i === 1 ? 'unrelated' : board)
    paths.push(i === 0 ? dir : join(dir, i === 1 ? 'index.html' : 'easel.json'))
  }
  const unrelated = join(root, 'Not a board.html')
  await writeFile(unrelated, '<h1>Ordinary web page</h1>')
  const batch = await readEaselSource([paths[2], unrelated, paths[1], paths[0]])
  const result = readCollection(batch, 'home')
  assert.deepEqual(
    result.documents.map((d) => d.title),
    ['Publish', 'Revise', 'Draft'],
  )
  assert.deepEqual(
    result.images.map((i) => new TextDecoder().decode(i)),
    ['Publish', 'Revise', 'Draft'],
  )
  assert.equal(result.skipped, 1)
  assert.equal(result.missing, 0)
  assert.deepEqual(result.recovered, [result.documents[1].id])
  assert.deepEqual(
    result.documents.map((d) => d.objects[0].href),
    ['picture:0', 'picture:1', 'picture:2'],
  )
})

test('multi-selecting individual Easels cannot silently expand a gallery, ZIP or linked folder', async (t) => {
  const root = await fixture(t)
  const entry = join(root, 'First', 'easel.json')
  await mkdir(join(root, 'First'))
  await writeFile(entry, '{"title":"First","objects":[]}')
  const archive = join(root, 'Second.zip')
  await writeFile(archive, '')
  const alias = join(root, 'Second')
  await symlink(join(root, 'First'), alias)
  for (const selection of [
    [entry, root],
    [archive, entry],
    [entry, archive],
  ])
    await assert.rejects(readEaselSource(selection), /ZIP or collection on its own/)
  await assert.rejects(readEaselSource([entry, alias]), /Arc Easels export/)
  await assert.rejects(readEaselSource(Array(MAX_BOARDS + 1).fill(entry)), /smaller collection/)
  assert.equal(readCollection(await readEaselSource([root]), 'home').documents.length, 1)
})

test('only explicitly selected PNG and JPEG files can supply flat Easels', async (t) => {
  const root = await fixture(t)
  const photo = join(root, 'Weekend.jpg')
  const fake = join(root, 'Album.png')
  await writeFile(photo, Buffer.from([255, 216, 255, 1]))
  await writeFile(fake, '<svg/>')
  await assert.rejects(readEaselSource([root]), /No readable Easels/)
  await assert.rejects(readEaselSource([fake]), /PNG or JPEG/)
  await assert.rejects(readEaselSource([photo, fake]), /PNG or JPEG/)
  await writeFile(
    join(root, 'easel.json'),
    JSON.stringify({ title: 'Ordinary board', objects: [], imageOnly: true }),
  )
  const folder = readCollection(await readEaselSource([root]), 'profile')
  assert.equal(folder.documents.length, 1)
  assert.equal(folder.imageBoards, undefined)
  const result = readCollection(await readEaselSource([photo]), 'profile')
  assert.equal(result.documents[0].title, 'Weekend')
  assert.deepEqual(result.imageBoards, [result.documents[0].id])
  assert.equal(result.documents[0].objects[0].href, 'picture:0')
  assert.equal(result.images.length, 1)
  const linked = join(root, 'Linked.jpg')
  await symlink(photo, linked)
  await assert.rejects(readEaselSource([linked]), /regular PNG/)
})
