import { FiltersEngine } from '@ghostery/adblocker'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'

const versions = {
  EasyList: '2984bb72d41a1f3fd6531ad5ca79075e82bd3ffa6b9c30318666fdee80445f10',
  EasyPrivacy: 'a1f7f7149282f452f835f36230d93c56b25fa9ad942ea4da5256a09b4143cdf9',
  CookieMonster: 'f99cb0d0416de78f63a17ef6348bd3e43381206fd5a7795208097c955007600e',
  AdGuardCookies: 'e7f588cf7b5f69f7eb641bdc34f1ef8d1b4a9fae13d739ef29da4bdd51de1a60',
}
const groups = {
  ads: ['EasyList', 'EasyPrivacy'],
  fanboy: ['CookieMonster'],
  adguard: ['AdGuardCookies'],
}

// Parsing 180k+ rules on the main thread during a first navigation causes
// a visible stall. Build independent, integrity-checked indexes offline.
export async function buildFilters() {
  const directory = 'dist/filters/'
  await mkdir(directory, { recursive: true })
  const lists = {}
  for (const [id, expected] of Object.entries(versions)) {
    const filename = id + '.txt'
    const data = gunzipSync(await readFile('assets/filters/' + filename + '.gz'))
    if (createHash('sha256').update(data).digest('hex') !== expected)
      throw Error('Unexpected filter list ' + filename)
    await writeFile(directory + filename, data)
    lists[id] = data.toString('utf8')
  }
  for (const file of ['NOTICE.txt', 'AdGuard-LICENSE.txt'])
    await copyFile('assets/filters/' + file, directory + file)
  for (const [name, ids] of Object.entries(groups)) {
    const engine = FiltersEngine.parse(ids.map((id) => lists[id]).join('\n'), {
      enableHtmlFiltering: false,
      loadCSPFilters: false,
      loadExtendedSelectors: false,
      integrityCheck: true,
    })
    await writeFile(directory + name + '.bin', engine.serialize())
  }
}
