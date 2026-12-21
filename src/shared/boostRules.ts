// Only styles that can be reconstructed from this small grammar travel in
// links. The local code editor continues to support arbitrary personal CSS.
const simple =
  /^(?:[a-zA-Z][\w-]*|\*)?(?:[.#][a-zA-Z_-][\w-]*)*(?::(?:first-child|last-child|nth-(?:child|of-type)\([1-9]\d{0,3}\)))?$/

export function zapSelector(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 180) return
  const value = raw
    .trim()
    .replace(/\s*>\s*/g, '>')
    .replace(/\s+/g, ' ')
  const parts = value.split(/[ >]/)
  if (!parts.length || parts.length > 10 || parts.some((part) => !part || !simple.test(part))) return
  return value.replaceAll('>', ' > ')
}

function declaration(raw: string) {
  const pair = raw.toLowerCase().split(':')
  if (pair.length !== 2) return
  const key = pair[0].trim()
  const important = /!\s*important\s*$/.test(pair[1])
  const value = pair[1].replace(/!\s*important\s*$/, '').trim()
  switch (key) {
    case 'color':
    case 'background':
    case 'background-color':
    case 'border-color':
    case 'text-decoration-color':
      if (
        !/^(?:#(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})|[a-z]{1,24}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0?\.\d{1,3}|[01]))?\s*\))$/.test(
          value,
        )
      )
        return
      break
    case 'font-weight':
      if (!/^(?:normal|bold|lighter|bolder|[1-9]00)$/.test(value)) return
      break
    case 'font-style':
      if (!/^(?:normal|italic|oblique)$/.test(value)) return
      break
    case 'text-decoration':
      if (!/^(?:none|underline|overline|line-through)$/.test(value)) return
      break
    case 'text-align':
      if (!/^(?:start|end|left|right|center|justify)$/.test(value)) return
      break
    case 'text-transform':
      if (!/^(?:none|uppercase|lowercase|capitalize)$/.test(value)) return
      break
    case 'border-radius':
    case 'letter-spacing':
    case 'font-size':
      if (!/^(?:0|(?:\d{1,3}(?:\.\d{1,3})?|\.\d{1,3})(?:px|rem|em|%))$/.test(value)) return
      break
    default:
      return
  }
  return key + ': ' + value + (important ? ' !important' : '') + ';'
}

export function sharedCSS(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 4096) return
  let source = raw.replace(/\/\*[\s\S]*?\*\//g, ' ').trim()
  const blocks: string[] = []
  while (source) {
    const rule = /^([^{}]+)\{([^{}]+)\}/.exec(source)
    if (!rule || blocks.length >= 32) return
    const list = rule[1].split(',').map(zapSelector)
    const items = rule[2]
      .split(';')
      .filter((x) => x.trim())
      .map(declaration)
    if (list.length > 8 || list.includes(undefined) || !items.length || items.includes(undefined)) return
    blocks.push(list.join(', ') + ' { ' + items.join(' ') + ' }')
    source = source.slice(rule[0].length).trim()
  }
  const result = blocks.join('\n')
  return result.length <= 4096 ? result : undefined
}
