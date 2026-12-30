import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { downloadFile, verifiedFile, type LanguageFile } from '../../src/main/translationFile'
import models from '../../src/main/translation-models.json' with { type: 'json' }

// The Actions cache is only a bandwidth optimization. Recheck every byte
// against the app's pinned, uncompressed files before giving a test a path.
const folder = process.argv[2]
if (!folder) throw Error('Specify a private fixture directory.')
await mkdir(folder, { recursive: true, mode: 0o700 })
if (!(await lstat(folder)).isDirectory()) throw Error('Unexpected translation fixture directory.')

async function install(file: LanguageFile) {
  if (!/^[a-f0-9]{64}$/.test(file.hash)) throw Error('Invalid fixture name.')
  const target = join(folder, file.hash)
  const existing = await lstat(target).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (existing) {
    if (!existing.isFile()) throw Error('Unexpected translation fixture.')
    if (existing.size === file.size && verifiedFile(await readFile(target), file)) return 'verified'
  }
  const bytes = await downloadFile(file, fetch)
  const temp = target + '.' + randomUUID()
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 })
    await rename(temp, target)
  } finally {
    await unlink(temp).catch(() => {})
  }
  return 'downloaded'
}

await Promise.all(
  (['fr>en', 'de>en'] as const).map(async (pair) => {
    for (const file of models[pair].files) console.log(pair, file.hash, await install(file))
  }),
)
