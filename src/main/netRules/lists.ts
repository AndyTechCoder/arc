import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { record, RequestRules, type Decision, type Request } from './match'
import type { PublicFiles } from './publicFiles'
import type { FramePolicy } from './policy'
import { extensionAccess } from '../../shared/extensionActions'

type Result = Decision | { action: 'modifyHeaders'; policies: FramePolicy[]; redirectURL?: never }
export type Resource = { id: string; path: string; enabled: boolean; disabled?: number[] }
export type PackageRules = PublicFiles & {
  root: string
  storage: string
  hosts?: string[]
  hostPermissions?: string[]
  sets: Resource[]
}

const maxFile = 32 * 1024 * 1024

// The caller chooses either a manifest resource under the installed
// package or Chromium's fixed dynamic rules file in this Profile. Never
// accept a file name or a directory from a renderer.
export function readRules(directory: string, relative: string) {
  const parts = relative.split('/')
  if (parts.length > 32 || parts.some((p) => !p || p === '.' || p === '..' || /[\x00-\x1f\\:]/.test(p)))
    return
  try {
    let path = realpathSync(directory)
    for (const part of parts) {
      path = join(path, part)
      if (lstatSync(path).isSymbolicLink()) return
    }
    const before = lstatSync(path, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || before.size > maxFile || realpathSync(path) !== path)
      return
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const now = fstatSync(fd, { bigint: true })
      if (!now.isFile() || now.dev !== before.dev || now.ino !== before.ino || now.size !== before.size)
        return
      const value: unknown = JSON.parse(readFileSync(fd, 'utf8').replace(/^\uFEFF/, ''))
      return Array.isArray(value) ? value : undefined
    } finally {
      closeSync(fd)
    }
  } catch {
    // Most packages do not have a dynamic list. Invalid resources stay inert.
    return undefined
  }
}

function compile(
  files: PublicFiles,
  raw: unknown,
  limit: number,
  disabled: number[] = [],
  session = false,
) {
  const rules = new RequestRules(files)
  if (!Array.isArray(raw)) return rules
  const exclude = new Set(disabled)
  for (const entry of raw) {
    if (rules.size >= limit) break
    if (
      !record(entry) ||
      typeof entry.id !== 'number' ||
      !Number.isSafeInteger(entry.id) ||
      entry.id < 1 ||
      entry.id > 2147483647 ||
      exclude.has(entry.id)
    )
      continue
    exclude.add(entry.id)
    rules.add(entry, session)
  }
  return rules
}

export class Lists {
  private static = new Map<string, { key: string; rules: RequestRules }>()
  private dynamic = new RequestRules()
  private session = new RequestRules()
  constructor(private info: PackageRules) {
    this.configure(info.sets)
    this.refresh()
  }
  refresh() {
    // Same location as Chromium's FileBackedRulesetSource::CreateDynamic.
    if (!/^[a-p]{32}$/.test(this.info.id)) return
    this.dynamic = compile(
      this.info,
      readRules(resolve(this.info.storage), 'DNR Extension Rules/' + this.info.id + '/rules.json'),
      30000,
    )
  }
  temporary(value: unknown) {
    this.session = compile(this.info, value, 5000, [], true)
  }
  configure(sets: Resource[]) {
    const next = new Map<string, { key: string; rules: RequestRules }>()
    let remaining = 300000
    for (const set of sets) {
      if (!set.enabled || remaining <= 0 || next.size >= 50) continue
      const key = JSON.stringify([set.path, set.disabled])
      const existing = this.static.get(set.id)
      const list =
        existing?.key === key && existing.rules.size <= remaining
          ? existing
          : {
              key,
              rules: compile(this.info, readRules(this.info.root, set.path), remaining, set.disabled),
            }
      remaining -= list.rules.size
      next.set(set.id, list)
    }
    this.static = next
  }
  get editsFrames() {
    if (!this.info.hostPermissions?.length) return false
    if (this.dynamic.editsFrames || this.session.editsFrames) return true
    for (const { rules } of this.static.values()) if (rules.editsFrames) return true
    return false
  }
  headers() {
    const keys = new Map<string, boolean>()
    if (this.info.hostPermissions?.length) {
      for (const list of [this.dynamic, this.session, ...[...this.static.values()].map((s) => s.rules)])
        for (const [name, value] of list.headers) keys.set(name, value || !!keys.get(name))
    }
    return [...keys.entries()]
  }
  get size() {
    let count = this.dynamic.size + this.session.size
    for (const { rules } of this.static.values()) count += rules.size
    return count
  }
  private allowed(r: Request, requireHosts = !!r.headers) {
    const hosts = requireHosts ? (this.info.hostPermissions ?? []) : this.info.hosts
    if (!hosts) return true
    const access = (url: string) =>
      extensionAccess({ hosts }, url.replace(/^ws(s?):/, 'http$1:')) !== 'none'
    return (
      access(r.url) &&
      (r.type === 'main_frame' || r.type === 'sub_frame' || (!!r.initiatorURL && access(r.initiatorURL)))
    )
  }
  private decide(request: Request, result?: Decision, inherited = false) {
    if (!this.allowed(request)) return result
    let access: boolean | undefined
    const hasAccess = () => (access ??= this.allowed(request, true))
    for (const { rules } of this.static.values())
      result = rules.decide(request, result, inherited, hasAccess)
    result = this.dynamic.decide(request, result, inherited, hasAccess)
    return this.session.decide(request, result, inherited, hasAccess)
  }
  action(request: Request, parents: Request[]): Result | undefined {
    let match = this.decide(request)
    const frame = request.type === 'main_frame' || request.type === 'sub_frame'
    const append = request.headers && frame && this.editsFrames && this.allowed(request)
    if (!append && match?.action !== 'block' && !match?.redirectURL) return
    for (const parent of parents) match = this.decide(parent, match, true)
    if (match?.action === 'block' || match?.redirectURL) return match
    if (!append) return
    // A matched allow (including one on an ancestor) protects the frame
    // from equal or lower priority header changes within this package.
    const minimum = match?.priority ?? 0
    const policies: FramePolicy[] = []
    this.session.appendTo(request, minimum, policies)
    this.dynamic.appendTo(request, minimum, policies)
    for (const { rules } of this.static.values()) rules.appendTo(request, minimum, policies)
    if (!policies.length) return
    return { action: 'modifyHeaders', policies }
  }
}
