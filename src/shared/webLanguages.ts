// Chromium website language tags. Translation models are a smaller,
// independent set. Never pass an arbitrary preference to the network.
export const webLanguages =
  `af ak am an ar as ast ay az be bg bho bm bn br bs ca ceb chr ckb co cs cy da de de-AT
de-CH de-DE de-LI doi dv ee el en en-AU en-CA en-GB en-GB-oxendict en-IE en-IN en-NZ
en-US en-ZA eo es es-419 es-AR es-CL es-CO es-CR es-ES es-HN es-MX es-PE es-US es-UY
es-VE et eu fa fi fil fo fr fr-CA fr-CH fr-FR fy ga gd gl gn gu ha haw he hi hmn hr ht hu
hy ia id ig ilo is it it-CH it-IT ja jv ka kk km kn ko kok kri ku ky la lb lg ln lo lt
lus lv mai mg mi mk ml mn mni-Mtei mr ms mt my nb ne nl nn no nso ny oc om or pa pl ps pt
pt-BR pt-PT qu rm ro ro-MD ru rw sa sd sh si sk sl sm sn so sq sr st su sv sw ta te tg th
ti tk tn to tr ts tt ug uk ur uz vi wa wo xh yi yo zh zh-CN zh-HK zh-TW zu`.split(/\s+/)
const spelling = new Map(webLanguages.map((tag) => [tag.toLowerCase(), tag]))
for (const [old, tag] of [
  ['iw', 'he'],
  ['in', 'id'],
  ['ji', 'yi'],
  ['tl', 'fil'],
])
  spelling.set(old, tag)

function known(value: string) {
  return spelling.get(value.trim().replaceAll('_', '-').toLowerCase())
}
export function languageOrder(value: unknown): string[] {
  const values = typeof value === 'string' && value.length <= 4096 ? value.split(',') : value
  if (!Array.isArray(values)) return []
  const result = new Set<string>()
  for (const raw of values.slice(0, 512)) {
    if (typeof raw !== 'string' || raw.length > 32) continue
    const code = known(raw)
    if (code) result.add(code)
  }
  return [...result]
}
export function preferredLanguages(value: unknown, locale: string) {
  const list = languageOrder(value)
  return list.length ? list : [known(locale) ?? known(locale.split(/[-_]/)[0]) ?? 'en-US']
}

// Place the language-only fallback after a run of regional variants,
// keeping the first occurrence of every tag. Electron assigns q-values.
export function networkLanguages(value: unknown, incognito = false) {
  const list = languageOrder(value)
  if (incognito) return list[0]
  const order = new Set<string>()
  for (const [index, tag] of list.entries()) {
    order.add(tag)
    const base = tag.split('-')[0]
    if (list[index + 1]?.split('-')[0] !== base) order.add(base)
  }
  return [...order].join(',') || undefined
}
