import { FiltersEngine } from '@ghostery/adblocker'

// Accept ordinary block / exception rules and static element selectors.
// Third-party lists can also contain program instructions for other engines.
// Never resolve includes, inject scriptlets or install response rewrites.
function rules(text: string) {
  if (!text.trim() || /^\s*<(?:!doctype|html|head|body)\b/i.test(text) || text.includes('\0'))
    throw Error('The publisher did not return a filter list.')
  const accepted: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.length > 8192 || line.startsWith('!') || line.startsWith('[')) continue
    if (
      /#(?:[?$%]|@[$%?])#|#@?#(?:\+js\(|script:|\^)|(?:^|[$,])(?:redirect(?:-rule)?|replace|csp|permissions|removeparam|rewrite|urltransform)=/i.test(
        line,
      )
    )
      continue
    if (line.includes('##') || line.includes('#@#')) {
      if (/[{}]|:style\(|:has-text\(|:remove\(|url\s*\(|@import/i.test(line)) continue
    } else if (!/[|^*/$]/.test(line) && !/^(@@)?[\w.-]+\.[a-z]{2,}$/i.test(line)) continue
    accepted.push(line)
  }
  return accepted.join('\n')
}

export function compileFilters(documents: string[]) {
  const text = documents.map(rules).join('\n')
  if (!text) throw Error('The list has no compatible rules.')
  const engine = FiltersEngine.parse(text, {
    enableHtmlFiltering: false,
    loadCSPFilters: false,
    loadExtendedSelectors: false,
    loadPreprocessors: false,
    integrityCheck: true,
  })
  const { networkFilters, cosmeticFilters } = engine.getFilters()
  if (!networkFilters.length && !cosmeticFilters.length) throw Error('The list has no compatible rules.')
  return engine.serialize()
}
