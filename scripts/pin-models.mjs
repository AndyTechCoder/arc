// Maintainer utility. Model updates are reviewed in source control, never
// read from the mutable Remote Settings collection by the installed app.
import { readFile, writeFile } from 'node:fs/promises'
import { format } from 'prettier'

const collection =
  'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records'
const { data } = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : await (await fetch(collection)).json()

const pairs = {}
for (const { fromLang: from, toLang: to, version, fileType, attachment } of data) {
  if (!/^\d+\.\d+$/.test(version) || (from !== 'en' && to !== 'en')) continue
  if (!/^(?:[a-z]{2}|zh-Han[st])$/.test(from) || !/^(?:[a-z]{2}|zh-Han[st])$/.test(to))
    throw Error('Unexpected locale')
  const { hash, size, location } = attachment
  const path = location.replace(/^main-workspace\/translations-models\//, '')
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 67_108_864 ||
    !/^[\w-]+\.(bin|spm)$/.test(path)
  )
    throw Error('Unexpected file ' + location)
  const key = from + '>' + to
  const files = ((pairs[key] ??= {})[version] ??= {})
  files[fileType] = { path, hash, size }
}
const entries = Object.keys(pairs)
  .sort()
  .map((key) => {
    const versions = pairs[key]
    const version = Object.keys(versions)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .find((v) => {
        const f = versions[v]
        return f.model && f.lex && (f.vocab || (f.srcvocab && f.trgvocab))
      })
    if (!version) throw Error('Incomplete model ' + key)
    const { model, lex, vocab, srcvocab, trgvocab } = versions[version]
    return [key, { version, files: [model, lex, ...(vocab ? [vocab] : [srcvocab, trgvocab])] }]
  })
const languages = [...new Set(entries.flatMap(([key]) => key.split('>')))].sort()
if (!languages.every((l) => l === 'en' || (pairs['en>' + l] && pairs[l + '>en'])))
  throw Error('Missing reverse pair')
for (const [name, contents] of [
  ['src/main/translation-models.json', Object.fromEntries(entries)],
  ['src/shared/languages.json', languages],
]) {
  await writeFile(name, await format(JSON.stringify(contents), { parser: 'json', printWidth: 105 }))
}
console.log(languages.length, 'locales and', entries.length, 'directional models')
