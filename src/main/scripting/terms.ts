// The four-character identifiers are the browser's public Apple Event
// vocabulary. Resolve against a bounded set of objects, never against the
// properties of a BrowserWindow, a WebContents or a workspace object.
export type Kind = 'capp' | 'WiND' | 'sPaC' | 'tAbB'
type Descriptor = Record<string, unknown>
export interface EventBody extends Descriptor {
  token: number
  command: string
}
export type Property = string | number | boolean | null | Item
export interface Item {
  kind: Kind
  id: string
  parent?: Item
  fields: Record<string, Property>
  children: Partial<Record<Kind, Item[]>>
}
type Result = Property | Result[] | { code: string } | { record: Record<string, Property> }
type Encoded = string | number | boolean | null | Encoded[] | { [k: string]: Encoded }
export type Action = {
  type:
    'create' | 'set' | 'select' | 'close' | 'focus' | 'back' | 'forward' | 'reload' | 'stop' | 'execute'
  placement?: 'first' | 'last' | 'before' | 'after'
  property?: string
  value?: unknown
}
export class EventError extends Error {
  constructor(
    message: string,
    readonly code = -1708,
  ) {
    super(message)
  }
}
export const descriptor = (v: unknown): v is Descriptor =>
  !!v && typeof v === 'object' && !Array.isArray(v)
function missing(): never {
  throw new EventError('No matching browser object.', -1728)
}
function unsupported(): never {
  throw new EventError('Unsupported Apple Event specifier.', -1700)
}
function isItem(value: Result): value is Item {
  return !!value && typeof value === 'object' && 'kind' in value
}
function item(value: Result) {
  return isItem(value) ? value : missing()
}
export function ancestor(object: Item, kind: Kind): Item | undefined {
  return object.kind === kind ? object : object.parent && ancestor(object.parent, kind)
}

function encode(value: Result): Encoded {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(encode)
  if (isItem(value)) {
    if (value.kind === 'capp') return null
    const ref: Encoded = { ref: value.kind, id: value.id }
    if (value.parent && value.parent.kind !== 'capp') ref.parent = encode(value.parent)
    return ref
  }
  if ('record' in value)
    return Object.fromEntries(Object.entries(value.record).map(([key, v]) => [key, encode(v)]))
  return value
}

const actions = new Map<string, Action['type']>([
  ['CrSelect', 'select'],
  ['coreclos', 'close'],
  ['SpaFocus', 'focus'],
  ['CrSuBack', 'back'],
  ['CrSuFwd ', 'forward'],
  ['CrSuRlod', 'reload'],
  ['CrSustop', 'stop'],
  ['CrSuExJa', 'execute'],
])
const kindFor = (code: unknown): Kind => {
  if (code === 'WiND' || code === 'sPaC' || code === 'tAbB' || code === 'capp') return code
  return unsupported()
}
type Run = (target: Item, action: Action) => Promise<Result | undefined>
export async function handleEvent(root: Item, event: EventBody, run: Run) {
  // Limit nested "every" and filtering work on large sidebars.
  let budget = 100_000
  const step = () => {
    if (--budget < 0) throw new EventError('The selection is too large.', -1719)
  }
  function test(clause: unknown, candidate: Item): boolean {
    step()
    if (!descriptor(clause)) return unsupported()
    if (clause.$ === 'logi' && Array.isArray(clause.term)) {
      if (clause.logc === 'AND ') return clause.term.every((v) => test(v, candidate))
      if (clause.logc === 'OR  ') return clause.term.some((v) => test(v, candidate))
      if (clause.logc === 'NOT ') return !test(clause.term[0], candidate)
    }
    if (clause.$ !== 'cmpd') return unsupported()
    const value = (v: unknown) => {
      const raw = descriptor(v) ? resolve(v, candidate) : v
      if (typeof raw === 'string') return raw.normalize('NFC').toLowerCase()
      return raw
    }
    const a = value(clause.obj1),
      b = value(clause.obj2)
    if (clause.relo === '=   ') return a === b
    if (typeof a === 'string' && typeof b === 'string') {
      if (clause.relo === 'cont') return a.includes(b)
      if (clause.relo === 'bgwt') return a.startsWith(b)
      if (clause.relo === 'ends') return a.endsWith(b)
    }
    if (typeof a === 'number' && typeof b === 'number') {
      if (clause.relo === '<   ') return a < b
      if (clause.relo === '>   ') return a > b
      if (clause.relo === '<=  ') return a <= b
      if (clause.relo === '>=  ') return a >= b
    }
    return unsupported()
  }
  function child(parent: Item, spec: Descriptor): Result {
    step()
    const { form, want, seld } = spec
    if (form === 'prop' && typeof seld === 'string') {
      if (seld === 'pcls') return { code: parent.kind }
      if (seld === 'pALL') return { record: parent.fields }
      if (seld === 'ID  ') return parent.id
      if (!Object.hasOwn(parent.fields, seld)) return missing()
      return parent.fields[seld]
    }
    if (want === 'capp') return root
    if (form === 'rele') {
      if (parent.kind !== want || !parent.parent) return missing()
      const siblings = parent.parent.children[parent.kind] ?? []
      const i = siblings.indexOf(parent)
      const delta = seld === 'prev' ? -1 : seld === 'next' ? 1 : unsupported()
      if (i < 0) return missing()
      return siblings[i + delta] ?? missing()
    }
    const choices = parent.children[kindFor(want)] ?? []
    if (form === 'indx') {
      if (seld === 'all ') return choices
      if (seld === 'firs') return choices[0] ?? missing()
      if (seld === 'last') return choices.at(-1) ?? missing()
      if (seld === 'midd') return choices[Math.floor((choices.length - 1) / 2)] ?? missing()
      if (seld === 'any ') return choices[Math.floor(Math.random() * choices.length)] ?? missing()
      if (seld === 0) return missing()
      if (typeof seld === 'number' && Number.isInteger(seld))
        return choices.at(seld > 0 ? seld - 1 : seld) ?? missing()
    }
    if (form === 'ID  ') return choices.find((c) => c.id === String(seld)) ?? missing()
    if (form === 'name' && typeof seld === 'string')
      return choices.find((c) => String(c.fields.pnam).toLowerCase() === seld.toLowerCase()) ?? missing()
    if (form === 'test') return choices.filter((c) => test(seld, c))
    if (form === 'rang' && descriptor(seld)) {
      const start = choices.indexOf(item(resolve(seld.star, parent)))
      const stop = choices.indexOf(item(resolve(seld.stop, parent)))
      if (start < 0 || stop < 0) return missing()
      return choices.slice(start, stop + 1)
    }
    return unsupported()
  }
  function resolve(spec: unknown, candidate?: Item): Result {
    step()
    if (spec == null) return root
    if (!descriptor(spec)) return unsupported()
    if (spec.$ === 'exmn' || spec.$ === 'ccnt') return candidate ?? missing()
    if (spec.$ === 'insl') return resolve(spec.kobj, candidate)
    if (spec.$ !== 'obj ') return unsupported()
    const owner = resolve(spec.from, candidate)
    // A chain like "URL of tabs of windows" projects over a list
    // of lists. Preserve the groups, including Incognito's empty list.
    const project = (group: Result): Result => {
      if (Array.isArray(group)) {
        step()
        return group.map(project)
      }
      return group === null ? null : child(item(group), spec)
    }
    return Array.isArray(owner) ? owner.map(project) : child(item(owner), spec)
  }
  const direct = event['----'] ?? event.subj
  switch (event.command) {
    case 'coregetd':
      return encode(resolve(direct))
    case 'coredoex': {
      try {
        const o = resolve(direct)
        return o !== null && (!Array.isArray(o) || o.length > 0)
      } catch (e) {
        if (e instanceof EventError && e.code === -1728) return false
        throw e
      }
    }
    case 'corecnte': {
      const o = resolve(direct)
      if (Array.isArray(o)) return o.length
      if (!o) return 0
      if (event.kocl) return item(o).children[kindFor(event.kocl)]?.length ?? 0
      return 1
    }
    case 'corecrel': {
      const container = event.insh ?? direct
      let target = container
      const property = kindFor(event.kocl)
      let placement: Action['placement']
      if (descriptor(container) && container.$ === 'insl') {
        const { kpos, kobj } = container
        switch (kpos) {
          case 'befo':
          case 'afte':
            placement = kpos === 'befo' ? 'before' : 'after'
            target = kobj
            break
          case 'bgng':
          case 'end ':
            placement = kpos === 'bgng' ? 'first' : 'last'
            // "end of tabs of window 1" names a collection even when
            // there are no tabs. Resolve its owner, not the last tab.
            target =
              descriptor(kobj) &&
              kobj.$ === 'obj ' &&
              kobj.want === property &&
              kobj.form === 'indx' &&
              kobj.seld === 'all '
                ? kobj.from
                : kobj
            break
          default:
            return unsupported()
        }
      }
      const owner = resolve(target)
      if (!isItem(owner)) return unsupported()
      if (placement === 'before' || placement === 'after') {
        if (property !== 'tAbB' || owner.kind !== 'tAbB') return unsupported()
      } else if (owner.kind === 'tAbB') return unsupported()
      const result = await run(owner, {
        type: 'create',
        property,
        placement,
        value: event.prdt,
      })
      return result === undefined ? undefined : encode(result)
    }
    case 'coresetd': {
      if (!descriptor(direct) || direct.form !== 'prop' || typeof direct.seld !== 'string')
        return unsupported()
      await run(item(resolve(direct.from)), { type: 'set', property: direct.seld, value: event.data })
      return
    }
    default: {
      const type = actions.get(event.command)
      if (!type) return unsupported()
      const o = resolve(direct)
      if (Array.isArray(o) && type === 'close') {
        for (const selected of o) await run(item(selected), { type })
        return
      }
      const result = await run(item(o), { type, value: event.JvSc })
      return result === undefined ? undefined : encode(result)
    }
  }
}
