import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { ID, Workspace } from '../shared/types'
import {
  backupPreview,
  restoredWorkspace,
  sidebarCopy,
  type BackupEntry,
  type BackupReason,
  type SidebarCopy,
} from '../shared/recovery'
import { atomicWrite } from './atomic'

const minute = 60_000
const day = 24 * 60 * minute
const interval = 30 * minute
const name = /^(\d{13})-(automatic|manual|restore|sync)-([a-f0-9]{64})\.json$/
function digest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

// Keep recent half-hour checkpoints, then one per day for a week. Manual
// copies stay until removed. A restore always keeps its own undo point.
export function expiredBackups(entries: BackupEntry[], now: number) {
  const days = new Set<number>()
  let recent = 0,
    undo = 0,
    sync = 0
  return [...entries]
    .sort((a, b) => b.when - a.when)
    .filter((entry) => {
      if (entry.reason === 'manual') return false
      if (entry.reason === 'restore') return ++undo > 10
      if (entry.reason === 'sync') return ++sync > 10
      if (now - entry.when > day * 7) return true
      const date = Math.floor(entry.when / day)
      const first = !days.has(date)
      days.add(date)
      return ++recent > 24 && !first
    })
}

export class SidebarBackups {
  private directory: string
  private nextCheck = 0
  constructor(home: string) {
    this.directory = join(home, 'Sidebar Backups')
  }
  list(): BackupEntry[] {
    if (!existsSync(this.directory)) return []
    const result: BackupEntry[] = []
    for (const entry of readdirSync(this.directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const id = entry.name
      const m = name.exec(id)
      if (!m) continue
      const bytes = lstatSync(join(this.directory, id)).size
      result.push({ id, when: Number(m[1]), reason: m[2] as BackupReason, bytes })
    }
    return result.sort((a, b) => b.when - a.when || b.id.localeCompare(a.id))
  }
  private file(id: string) {
    if (typeof id !== 'string' || !name.test(id)) throw Error('Select a saved sidebar.')
    const path = join(this.directory, id)
    if (!lstatSync(path).isFile()) throw Error('This backup is unavailable.')
    return path
  }
  private read(id: string): SidebarCopy {
    const body = readFileSync(this.file(id), 'utf8')
    if (digest(body) !== name.exec(id)![3]) throw Error('The backup has changed since it was saved.')
    return JSON.parse(body) as SidebarCopy
  }
  resolve(id: string, current: Workspace) {
    return restoredWorkspace(current, this.read(id))
  }
  preview(id: string, current: Workspace) {
    return backupPreview(this.resolve(id, current))
  }
  save(data: Workspace, reason: BackupReason, now = Date.now()) {
    if (reason === 'automatic' && (!data.onboarded || now < this.nextCheck)) return
    const entries = this.list()
    if (reason === 'automatic') {
      const previous = entries.find((e) => e.reason === 'automatic')
      this.nextCheck = now + interval
      if (previous && now >= previous.when && now < previous.when + interval) {
        this.nextCheck = previous.when + interval
        return
      }
    }
    const text = JSON.stringify(sidebarCopy(data))
    const hash = digest(text)
    const id = now + '-' + reason + '-' + hash + '.json'
    if (!name.test(id)) throw Error('Invalid backup date.')
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    atomicWrite(join(this.directory, id), text)
    for (const old of expiredBackups(
      [{ id, reason, when: now, bytes: Buffer.byteLength(text) }, ...entries],
      now,
    )) {
      if (old.id !== id) this.remove(old.id)
    }
    return id
  }
  remove(id: string) {
    unlinkSync(this.file(id))
  }
  removeProfiles(ids: Set<ID>) {
    for (const { id } of this.list()) {
      try {
        const backup = this.read(id)
        if (!backup.profiles.some((profile) => ids.has(profile.id))) continue
      } catch {
        // A damaged copy may still contain the deleted Profile's URLs.
      }
      this.remove(id)
    }
    this.nextCheck = 0
  }
}
