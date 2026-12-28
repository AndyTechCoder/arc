import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { Workspace } from '../../shared/types'
import type { SyncReview } from '../../shared/sidebarSync'
import type { Patch } from 'immer'
import { dict } from '../../shared/arcFormat'
import type { WorkspaceStore } from '../storage'
import { atomicWrite } from '../atomic'
import { project, materialize, changes, joinBase } from './sidebar'
import {
  edited,
  footprint,
  live,
  merge,
  readBaseline,
  readReplica,
  same,
  totals,
  validDevice,
  type Replica,
  type Baseline,
} from './records'
import { encodePhrase, seal, unseal, newDevice } from './seal'
import {
  createFolder,
  identify,
  inspectFiles,
  readFolder,
  regular,
  writeReplica,
  type Folder,
} from './folder'

export interface Hooks {
  home: string
  store: WorkspaceStore
  publish: (revision: number, patches: Patch[]) => void
  loaded: (ids: string[], parents: string[]) => { ids: string[]; peeks: string[] }
  confirm: (ids: string[]) => Promise<boolean>
}
export type Identity = Folder & { writer: string }
export type Preview = { group: string; stamp: string }
interface Checkpoint {
  document: Replica
  baseline: Baseline
  devices: number
  time: number
}
function localBaseline(data: Workspace, rows = project(data)) {
  return footprint(rows, (id) => {
    const tab = data.items[id]
    return tab?.kind === 'tab' ? tab.restoredFrom : undefined
  })
}

function expiredTabs(data: Workspace) {
  return new Set(data.archive.filter((entry) => entry.reason === 'auto').map((entry) => entry.tab.id))
}

// A device may miss the deletion between two identical live rows. Start a
// new local archive interval only for a new remote content revision. Clock
// values and local selection history never enter the shared document.
function receiveUpdates(data: Workspace, prior: Replica | undefined, document: Replica, writer: string) {
  if (!prior) return data
  const now = Date.now()
  let items: Workspace['items'] | undefined
  for (const space of data.spaces) {
    for (const id of space.today) {
      const before = prior[id]?.body
      const after = document[id]?.body
      const tab = data.items[id]
      if (
        !before ||
        !after ||
        after.writer === writer ||
        tab?.kind !== 'tab' ||
        (before.tick === after.tick && before.writer === after.writer)
      )
        continue
      items ??= { ...data.items }
      items[id] = { ...tab, receivedAt: now }
    }
  }
  return items ? { ...data, items } : data
}

function equal(a: Replica, b: Replica) {
  const ids = Object.keys(a)
  return ids.length === Object.keys(b).length && ids.every((id) => same(a[id], b[id]))
}
export function localFile(home: string, writer: string) {
  if (!validDevice(writer)) throw Error('Unknown sidebar sync identity.')
  return join(home, 'Sidebar Sync ' + writer + '.state')
}
function purpose(target: Identity) {
  return target.group + '/private/' + target.writer
}

export class SyncEngine {
  private lastStamp = ''
  private lastRevision = -1
  private saved?: Checkpoint
  private stopped = false
  private constructor(
    private hooks: Hooks,
    readonly identity: Identity,
    private key: Buffer,
  ) {}
  private save(checkpoint: Checkpoint, bytes: Buffer) {
    atomicWrite(localFile(this.hooks.home, this.identity.writer), bytes)
    this.saved = checkpoint
  }
  static async create(hooks: Hooks, folder: string, key: Buffer) {
    const writer = newDevice()
    const rows = project(hooks.store.data)
    const document = edited({}, {}, rows, writer)
    if (!hooks.store.flush()) throw Error('Save the current sidebar before starting sync.')
    const dest = await createFolder(folder, key, writer, document)
    const engine = new SyncEngine(hooks, { ...dest, writer }, Buffer.from(key))
    const checkpoint: Checkpoint = {
      document,
      baseline: localBaseline(hooks.store.data, rows),
      devices: 1,
      time: Date.now(),
    }
    engine.save(checkpoint, seal(key, purpose(engine.identity), checkpoint))
    return engine
  }
  static async join(hooks: Hooks, folder: string, key: Buffer) {
    const dest = await identify(folder, key)
    return new SyncEngine(hooks, { ...dest, writer: newDevice() }, Buffer.from(key))
  }
  static async resume(hooks: Hooks, identity: Identity, key: Buffer) {
    const bytes = await regular(localFile(hooks.home, identity.writer))
    const saved = dict(unseal(key, purpose(identity), bytes))
    const document = readReplica(saved.document),
      baseline = readBaseline(saved.baseline)
    const engine = new SyncEngine(hooks, identity, Buffer.from(key))
    engine.saved = {
      document,
      baseline,
      devices: Number(saved.devices) || 1,
      time: Number(saved.time) || 0,
    }
    return engine
  }
  stats() {
    if (!this.saved) return
    const { devices, time, document } = this.saved
    return { ...totals(live(document)), devices, time }
  }
  recoveryPhrase() {
    this.verify()
    return encodePhrase(this.key)
  }
  close() {
    this.stopped = true
    this.key.fill(0)
    this.saved = undefined
  }
  private verify() {
    if (this.stopped) throw Error('Sync has been turned off.')
  }
  async run(
    force = false,
    approval?: string,
    preview?: Preview,
  ): Promise<{ waiting: number; review?: SyncReview; changed: boolean }> {
    this.verify()
    const {
      identity: dest,
      hooks: { store },
    } = this
    const prior = this.saved
    const idle = { waiting: 0, changed: false }
    if (
      !force &&
      prior &&
      this.lastRevision === store.revision &&
      this.lastStamp &&
      (await inspectFiles(dest.folder)).stamp === this.lastStamp
    )
      return idle
    const remote = await readFolder(dest, this.key, dest.writer)
    this.verify()
    if (preview && (dest.group !== preview.group || preview.stamp !== remote.stamp))
      throw Error('This folder changed after the preview. Cancel and choose it again before merging.')
    const revision = store.revision
    const combined = merge(remote.own ?? {}, remote.others)
    const current = store.data
    const initial = prior ? current : joinBase(current, live(combined))
    const local = project(initial)
    // Never infer a deletion from a device's first connection. Its
    // unsynced rows join the existing sidebar at their own positions.
    const outgoing = prior
      ? edited(
          prior.document,
          prior.baseline,
          local,
          dest.writer,
          localBaseline(initial, local),
          expiredTabs(initial),
        )
      : edited(
          {},
          {},
          Object.fromEntries(Object.entries(local).filter(([id]) => !combined[id])),
          dest.writer,
        )
    const document = merge(combined, outgoing)
    const publish = !remote.own || !equal(document, remote.own)
    const next = receiveUpdates(
      materialize(initial, live(document)),
      prior?.document,
      document,
      dest.writer,
    )
    const { patches, removed, parents } = changes(current, next)
    function sorted({ ids, peeks }: ReturnType<Hooks['loaded']>) {
      return { ids: ids.sort(), peeks: peeks.sort() }
    }
    const affected = () => sorted(this.hooks.loaded(removed, parents))
    const pending = affected()
    const { ids, peeks } = pending
    const waiting = ids.length + peeks.length
    if (waiting) {
      // A review grants consent only for the visible list and the remote
      // version that produced it. A second incoming edit requires review.
      const token = createHash('sha256')
        .update(JSON.stringify([ids, peeks, remote.stamp]))
        .digest('hex')
      if (approval !== token || !(await this.hooks.confirm([...ids, ...peeks])))
        return { waiting, review: { token, ids, peeks: peeks.length }, changed: false }
      this.verify()
      if (store.revision !== revision || !same(affected(), pending))
        throw Error('Your sidebar changed. Review the new changes before applying.')
    }
    const checkpoint: Checkpoint = {
      document,
      baseline: localBaseline(next),
      time: Date.now(),
      devices: remote.devices + (remote.own ? 0 : 1),
    }
    const changed = !!(
      patches.length ||
      publish ||
      !prior ||
      !equal(prior.document, document) ||
      prior.devices !== checkpoint.devices ||
      !same(prior.baseline, checkpoint.baseline)
    )
    if (!changed) {
      this.lastStamp = remote.stamp
      this.lastRevision = revision
      return idle
    }
    // Reject oversize data before changing the workspace. Commit the local
    // sidebar and its encrypted baseline before publishing a new revision.
    // After a crash, an unpublished revision is retried under the same ID.
    const bytes = seal(this.key, purpose(dest), checkpoint)
    if (!store.flush()) throw Error('Sync paused because the local sidebar could not be saved.')
    if (patches.length) {
      store.backups?.save(current, 'sync')
      if (store.commit(revision, patches)) throw Error('The sidebar changed during sync. Try again.')
      this.hooks.publish(store.revision, patches)
      if (!store.flush()) throw Error('The new sidebar could not be saved. Sync will retry.')
    }
    this.save(checkpoint, bytes)
    this.lastRevision = store.revision
    this.lastStamp = ''
    if (publish) await writeReplica(dest, this.key, dest.writer, document)
    else this.lastStamp = remote.stamp
    return { waiting: 0, changed: true }
  }
}
