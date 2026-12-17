// Maintainer utility. Model updates are reviewed in source control, never
// read from the mutable Remote Settings collection by the installed app.
import { readFile, writeFile } from 'node:fs/promises'
import { format } from 'prettier'

const collection =
  'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records'
const { data } = process.argv[2]
  ? JSON.parse(await readFile(process.argv[2], 'utf8'))
  : await (await fetch(collection)).json()

// Join by digest. One language model can appear under several locale names.
// In particular Chinese and Bosnian use different names in the two sources.
const source = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data'
const registry = process.argv[3]
  ? JSON.parse(await readFile(process.argv[3], 'utf8'))
  : await (await fetch(source + '/db/models.json')).json()
if (registry.baseUrl !== source) throw Error('Unknown model repository.')
const entriesByHash = new Map(
  Object.values(registry.models)
    .flat()
    .map(({ files }) => [files.model.uncompressedHash, files]),
)
const pairs = {}
for (const { fromLang: from, toLang: to, version, fileType, attachment } of data) {
  const olderAzerbaijani = from === 'az' && to === 'en' && version === '2.0a1'
  if ((!olderAzerbaijani && !/^\d+\.\d+$/.test(version)) || (from !== 'en' && to !== 'en')) continue
  if (!/^(?:[a-z]{2}|zh-Han[st])$/.test(from) || !/^(?:[a-z]{2}|zh-Han[st])$/.test(to))
    throw Error('Unexpected locale')
  const { hash, size, location } = attachment
  if (
    !/^[a-f0-9]{64}$/.test(hash) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 67_108_864 ||
    !/^main-workspace\/translations-models\/[\w-]+\.(bin|spm)$/.test(location)
  )
    throw Error('Unexpected file ' + location)
  const key = from + '>' + to
  const files = ((pairs[key] ??= {})[version] ??= {})
  files[fileType] = { hash, size }
}
const entries = Object.keys(pairs)
  .sort()
  .map((key) => {
    const versions = pairs[key]
    const version = Object.keys(versions)
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .find((v) => {
        const f = versions[v]
        return (
          f.model && entriesByHash.has(f.model.hash) && f.lex && (f.vocab || (f.srcvocab && f.trgvocab))
        )
      })
    if (!version) throw Error('Incomplete model ' + key)
    const { model, lex, vocab, srcvocab, trgvocab } = versions[version]
    const files = entriesByHash.get(model.hash)
    // Remote Settings retained the 2.0 shortlist in the 2.2 zh-Hans
    // release. The shortlist next to the new weights has a different digest.
    const keepShortlist =
      key === 'en>zh-Hans' && version === '2.2' && versions['2.0']?.lex.hash === lex.hash
    const shortlist = keepShortlist
      ? entriesByHash.get(versions['2.0'].model.hash).lexicalShortlist
      : files.lexicalShortlist
    const pin = (info, asset) => {
      if (
        !asset?.path ||
        !/^models\/[\w-]+\/[\w.-]+\/exported\/[\w.-]+\.(bin|spm)\.gz$/.test(asset.path) ||
        asset.path.includes('..') ||
        (asset.uncompressedSize && asset.uncompressedSize !== info.size)
      )
        throw Error('Unsupported file ' + key)
      return { path: asset.path, ...info }
    }
    return [
      key,
      {
        version,
        files: [
          pin(model, files.model),
          pin(lex, shortlist),
          ...(vocab
            ? [pin(vocab, files.vocab)]
            : [pin(srcvocab, files.srcVocab), pin(trgvocab, files.trgVocab)]),
        ],
      },
    ]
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
