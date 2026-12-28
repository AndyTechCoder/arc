import test from 'node:test'
import assert from 'node:assert/strict'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, symlink } from 'node:fs/promises'
import { selectFile } from '../../src/main/fileReader'
import { saveArchive, pageFormat, pageName, pdfName, saveDocumentCopy } from '../../src/main/pageArchive'

async function withFolder(fn: (folder: string, path: string) => Promise<void>) {
  const temp = await mkdtemp(join(tmpdir(), 'arc-page-'))
  try {
    await fn(temp, join(temp, 'Map.html'))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

test('the format menu distinguishes the two HTML choices, preserves Unicode and bounds filenames', () => {
  assert.equal(pageFormat('a.HTML'), 'HTMLComplete')
  assert.equal(pageFormat('a.html', 'HTMLOnly'), 'HTMLOnly')
  assert.equal(pageFormat('a.htm'), 'HTMLOnly')
  assert.equal(pageFormat('a.mht'), 'MHTML')
  assert.equal(pageFormat('a.mhtml', 'HTMLOnly'), undefined)
  assert.equal(pageFormat('a.html', 'MHTML'), undefined)
  assert.equal(pageFormat('a.html.app'), undefined)
  assert.equal(pageName('   .来週：京都🗺.html', 'example.test'), '来週：京都🗺.html')
  assert.equal(pageName(' .  . ', 'example.test'), 'example.test.html')
  assert.ok(Buffer.byteLength(pageName('🤝'.repeat(220), '')) < 230)
  assert.doesNotMatch(pageName('../file/\u202e.abc\u0000', ''), /[\/\u202e\u0000]/)
})

test('the PDF viewer can suggest a name, never a path or a different executable format', () => {
  assert.equal(pdfName('Via Giulia.PDF'), 'Via Giulia.pdf')
  assert.equal(pdfName('...'), 'Document.pdf')
  assert.equal(pdfName('plan.app'), 'plan.app.pdf')
  assert.equal(pdfName('Réserver – 京都'), 'Réserver – 京都.pdf')
  assert.ok(Buffer.byteLength(pdfName('🗺'.repeat(120))) < 230)
  assert.doesNotMatch(pdfName('../docs\\file/\u202e.abc\u0000'), /[\/\\\u202e\u0000]/)
})

test('failed serialization, navigation and replacement leave the original intact', () =>
  withFolder(async (folder, path) => {
    await writeFile(path, 'original')
    const complete = async (output: string) => {
      const files = join(dirname(output), basename(output, '.html') + '_files')
      await mkdir(files)
      await writeFile(join(files, 'map.png'), 'a picture')
      await writeFile(output, 'new')
    }
    await assert.rejects(
      saveArchive(
        path,
        'HTMLComplete',
        async (out) => {
          await complete(out)
          throw Error('interrupted')
        },
        () => true,
      ),
      /interrupted/,
    )
    assert.equal(await readFile(path, 'utf8'), 'original')
    await assert.rejects(
      saveArchive(
        path,
        'HTMLComplete',
        async (out) => {
          await complete(out)
          await writeFile(path, 'newer version')
        },
        () => true,
      ),
      /destination changed/,
    )
    assert.equal(await readFile(path, 'utf8'), 'newer version')
    let active = true
    await assert.rejects(
      saveArchive(
        path,
        'HTMLComplete',
        async (out) => {
          await complete(out)
          active = false
        },
        () => active,
      ),
      /page changed/,
    )
    assert.equal(await readFile(path, 'utf8'), 'newer version')
    assert.deepEqual(await readdir(folder), ['Map.html'])
    const result = await saveArchive(path, 'HTMLComplete', complete, () => true)
    assert.equal(result.bytes, 12)
    assert.equal(await readFile(path, 'utf8'), 'new')
    assert.equal(await readFile(join(folder, 'Map_files', 'map.png'), 'utf8'), 'a picture')
  }))

test('saving never follows a symlink destination or writes into a preexisting resource directory', () =>
  withFolder(async (folder, path) => {
    const other = join(folder, 'other')
    await mkdir(other)
    await writeFile(join(other, 'keep.me'), 'old')
    await symlink(join(other, 'keep.me'), path)
    await assert.rejects(
      saveArchive(
        path,
        'HTMLComplete',
        async () => assert.fail(),
        () => true,
      ),
      /regular file/,
    )
    await symlink(other, join(folder, 'Elsewhere_files'))
    const result = await saveArchive(
      join(folder, 'Elsewhere.html'),
      'HTMLComplete',
      async (output) => {
        assert.equal(basename(output), 'Elsewhere (1).html')
        const assets = join(dirname(output), 'Elsewhere (1)_files')
        await mkdir(assets)
        await writeFile(join(assets, 'keep.me'), 'new')
        await writeFile(output, 'html')
      },
      () => true,
    )
    assert.equal(result.resources, join(folder, 'Elsewhere (1)_files'))
    assert.equal(await readFile(join(other, 'keep.me'), 'utf8'), 'old')
    assert.equal(await readFile(join(result.resources!, 'keep.me'), 'utf8'), 'new')
  }))

test('a document can be copied without changing its type, including an empty document', () =>
  withFolder(async (folder, path) => {
    const write = (target: string) => writeFile(target, '')
    await assert.rejects(
      async () => saveDocumentCopy(path, 'map.txt', write, () => true),
      /original file extension/,
    )
    await assert.rejects(
      saveArchive(path, 'HTMLOnly', write, () => true),
      /could not save/,
    )
    assert.deepEqual(await readdir(folder), [])
    const result = await saveDocumentCopy(path, 'map.html', write, () => true)
    assert.equal(result.bytes, 0)
    const source = await selectFile(path)
    assert.ok(source)
    await assert.rejects(
      saveDocumentCopy(path, 'map.html', write, () => true, source.file.identity),
      /new file/,
    )
    assert.deepEqual(await readdir(folder), ['Map.html'])
  }))
