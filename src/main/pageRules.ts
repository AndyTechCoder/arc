import { navigationFilter } from '../shared/extensionUrl'

// Keep declarative effects in the browser. The extension gets its rule
// definitions back, never a list of matches or the page facts behind one.
type Fields = Record<string, unknown>
export interface PageRule {
  id: string
  priority: number
  tags?: string[]
  conditions: Fields[]
  actions: Fields[]
}
export interface PageEffect {
  show?: boolean
  icon?: string
}
interface Condition {
  matches: (url: URL) => boolean
  bookmarked?: boolean
  css: string[]
}
interface Compiled {
  priority: number
  conditions: Condition[]
  show: boolean
  icon?: string
}

function fields(value: unknown, keys?: string[]): asserts value is Fields {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (keys && Object.keys(value).some((k) => !keys.includes(k)))
  )
    throw Error('Invalid declarative content rule.')
}

function word(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256
}

export function ruleIds(ids: unknown) {
  if (ids === undefined || ids === null) return
  if (!Array.isArray(ids) || ids.length > 512 || !ids.every(word))
    throw Error('Expected rule identifiers.')
  return new Set<string>(ids)
}

// Reject a batch as a whole. Allocate automatic IDs only after reserving
// explicit ones, including those later in the same addRules call.
export function appendRules(saved: PageRule[], input: unknown): PageRule[] {
  if (!Array.isArray(input) || input.length + saved.length > 512)
    throw Error('Expected a list of up to 512 rules.')
  const names = new Set(saved.map((rule) => rule.id))
  for (const rule of input) {
    fields(rule, ['id', 'conditions', 'actions', 'tags', 'priority'])
    if (rule.id !== undefined) {
      if (!word(rule.id)) throw Error('Expected a rule identifier.')
      if (names.has(rule.id)) throw Error('Duplicate rule identifier.')
      names.add(rule.id)
    }
  }
  let next = 0
  return saved.concat(
    input.map((rule) => {
      const { actions, conditions, tags, priority = 100 } = rule
      let id = rule.id
      if (id === undefined) {
        do id = '_' + next++ + '_'
        while (names.has(id))
      }
      if (
        !Number.isInteger(priority) ||
        priority < -2147483648 ||
        priority > 2147483647 ||
        (tags !== undefined && (!Array.isArray(tags) || tags.length > 64 || !tags.every(word))) ||
        !Array.isArray(conditions) ||
        !conditions.length ||
        conditions.length > 128 ||
        !Array.isArray(actions) ||
        !actions.length ||
        actions.length > 32
      )
        throw Error('Invalid declarative content rule.')
      return { id, priority, ...(tags !== undefined && { tags }), conditions, actions }
    }),
  )
}

// The manifest spells a condition or action's constructor "type".
// Chromium lists these with the dynamic rules but does not let a worker
// remove them. They are always read from the installed package.
export function manifestPageRules(value: unknown) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw Error('Expected event rules.')
  function convert(input: unknown) {
    if (!Array.isArray(input)) throw Error('Invalid event rule.')
    return input.map((item) => {
      fields(item)
      const { type, ...options } = item
      if (typeof type !== 'string' || Object.hasOwn(options, 'instanceType'))
        throw Error('Missing or conflicting event rule type.')
      return { instanceType: type, ...options }
    })
  }
  return appendRules(
    [],
    value
      .filter((r) => r?.event === 'declarativeContent.onPageChanged')
      .map(({ event: _, conditions, actions, ...rest }) => ({
        ...rest,
        conditions: convert(conditions),
        actions: convert(actions),
      })),
  )
}

// Chrome takes compound selectors here. Leave selector evaluation in the
// isolated renderer. No combinators, relational selectors or history tests.
export function compound(value: unknown): value is string {
  if (!word(value)) return false
  let bracket = false
  let quote = ''
  let paren = false
  for (let i = 0; i < value.length; i++) {
    const c = value[i]
    if (c === '\\') {
      if (++i === value.length) return false
    } else if (quote) {
      if (c === quote) quote = ''
    } else if (bracket) {
      if (c === '"' || c === "'") quote = c
      else if (c === ']') bracket = false
      else if (c === '[') return false
    } else if (c === '[') bracket = true
    else if (c === '(') {
      if (paren || !value.slice(0, i).toLowerCase().endsWith(':not')) return false
      paren = true
    } else if (c === ')') {
      if (!paren) return false
      paren = false
    } else if (/[\s>+~,"'\]{};|]/.test(c)) return false
  }
  return !bracket && !quote && !paren && !/::|:visited/i.test(value)
}

function iconBytes(raw: unknown) {
  fields(raw)
  // ImageData reaches us as raw RGBA samples, never a package path or
  // a caller-supplied compressed image. Select the nearest 2× variant.
  let size = 0
  let bytes: Buffer | undefined
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(k)
    if (
      !Number.isInteger(n) ||
      String(n) !== k ||
      n < 1 ||
      n > 128 ||
      typeof v !== 'string' ||
      v.length !== Math.ceil((n * n * 4) / 3) * 4
    )
      throw Error('Invalid rule icon size.')
    const data = Buffer.from(v, 'base64')
    if (data.length !== n * n * 4 || data.toString('base64') !== v) throw Error('Invalid rule icon.')
    if (!size || (size < 32 ? n > size : n >= 32 && n < size)) {
      size = n
      bytes = data
    }
  }
  if (!bytes) throw Error('Expected icon ImageData.')
  return { size, bytes }
}

export function compilePageRules(
  rules: PageRule[],
  bookmarks: boolean,
  render: (size: number, bytes: Buffer) => string,
) {
  if (JSON.stringify(rules).length > 1048576) throw Error('Too much declarative content rule data.')
  const selectors = new Set<string>()
  let observesBookmarks = false
  let count = 0
  let patterns = 0
  // Page matches run on the browser thread. A short expression with
  // counted repetitions can expand into thousands of instructions.
  let instructions = 0
  function account(size: number) {
    if (size > 2048 || (instructions += size) > 16384) throw Error('URL pattern is too complex.')
  }
  function prepare(input: unknown): Condition {
    fields(input, ['instanceType', 'css', 'isBookmarked', 'pageUrl'])
    const { instanceType, css = [], isBookmarked, pageUrl } = input
    if (instanceType !== 'declarativeContent.PageStateMatcher' || ++count > 1024)
      throw Error('Expected up to 1024 page state conditions.')
    if (!Array.isArray(css) || css.length > 128 || !css.every(compound))
      throw Error('Expected compound CSS selectors.')
    for (const item of css) selectors.add(item)
    if (selectors.size > 128) throw Error('Too many page selectors.')
    if (isBookmarked !== undefined) {
      if (!bookmarks || typeof isBookmarked !== 'boolean')
        throw Error('isBookmarked requires the bookmarks permission and a boolean value.')
      observesBookmarks = true
    }
    if (pageUrl !== undefined) {
      fields(pageUrl)
      for (const [key, value] of Object.entries(pageUrl)) {
        if (Array.isArray(value) && value.length > 256) throw Error('Too many URL filter entries.')
        if (typeof value === 'string' && value.length > 4096) throw Error('URL filter is too long.')
        if (key === 'urlMatches' || key === 'originAndPathMatches') {
          if (++patterns > 64 || typeof value !== 'string' || value.length > 1024)
            throw Error('Too many or too large URL patterns.')
        }
      }
    }
    return {
      matches: navigationFilter(pageUrl === undefined ? undefined : { url: [pageUrl] }, account),
      bookmarked: isBookmarked,
      css,
    }
  }

  const entries = rules
    .map((rule): Compiled => {
      const entry: Compiled = {
        priority: rule.priority,
        show: false,
        conditions: rule.conditions.map(prepare),
      }
      for (const action of rule.actions) {
        fields(action)
        if (
          action.instanceType === 'declarativeContent.ShowAction' ||
          action.instanceType === 'declarativeContent.ShowPageAction'
        ) {
          fields(action, ['instanceType'])
          entry.show = true
        } else if (action.instanceType === 'declarativeContent.SetIcon') {
          fields(action, ['instanceType', 'imageData'])
          const { size, bytes } = iconBytes(action.imageData)
          entry.icon = render(size, bytes)
        } else throw Error('Expected ShowAction or SetIcon.')
      }
      return entry
    })
    .sort((a, b) => b.priority - a.priority)
  return {
    rules,
    selectors,
    observesBookmarks,
    // Resolve address and grant conditions once on navigation or a rule
    // change. Do not monitor unrelated documents or re-run URL expressions
    // for mutations in a matching document.
    select(url: URL, bookmarked: boolean | undefined, wanted: Set<string>) {
      const candidates: { rule: Compiled; any: string[][] }[] = []
      for (const rule of entries) {
        const any: string[][] = []
        for (const c of rule.conditions) {
          if (c.bookmarked !== undefined && c.bookmarked !== bookmarked) continue
          if (!c.matches(url)) continue
          if (!c.css.length) {
            any.length = 0
            any.push([])
            break
          }
          any.push(c.css)
        }
        if (!any.length) continue
        for (const selectors of any) for (const s of selectors) wanted.add(s)
        candidates.push({ rule, any })
      }
      return (matched: ReadonlySet<string>) => {
        const result: PageEffect = {}
        for (const { rule, any } of candidates) {
          if (!any.some((list) => list.every((s) => matched.has(s)))) continue
          if (rule.show) result.show = true
          if (rule.icon && !result.icon) result.icon = rule.icon
          if (result.icon && result.show) break
        }
        return result
      }
    },
  }
}
