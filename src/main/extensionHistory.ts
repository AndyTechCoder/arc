import { askApplication } from './browserQuestions'
import { type Extension, type Session } from 'electron'
import { broadcast, type WindowContext } from './windows'
import { forgetHistory } from './forgetHistory'
import {
  addExtensionMethod,
  extensionHost,
  selectedExtensionProfile,
  extensionFocused,
} from './extensionHost'
import { historyEdit, historyRequest } from './extensionHistoryQuery'
import type { LibraryDB } from './storage'

function declared(ext: Extension | null): ext is Extension {
  const permissions = ext?.manifest.permissions
  return Array.isArray(permissions) && permissions.includes('history')
}

const controls = new WeakMap<
  Session,
  {
    allowed: (id: string, path: string) => boolean
    change: (id: string, allow: boolean) => void
  }
>()
export function extensionHistory(ses: Session) {
  return controls.get(ses)
}

function displayName(value: string, fallback: string) {
  return (
    value
      .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
      .trim()
      .slice(0, 80) || fallback
  )
}

export function bindExtensionHistory(
  ses: Session,
  library: LibraryDB,
  profile: string,
  owner: () => WindowContext | undefined,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const key = 'extension-history-' + profile
  const grants = () => library.get<Record<string, string>>(key, {})
  const allowed = (id: string, path: string) => !!path && grants()[id] === path
  const live = (id: string) => {
    const ext = ses.extensions.getExtension(id)
    return declared(ext) && allowed(ext.id, ext.path) ? ext : undefined
  }
  // Existing installs and transferred packages must explicitly opt in.
  // Never carry a grant across a package replacement at a different path.
  const revisions = new Map<string, number>()
  function invalidate(id: string) {
    revisions.set(id, (revisions.get(id) ?? 0) + 1)
  }
  function subscribe(exclude?: string) {
    const paths = grants()
    const targets = ses.extensions
      .getAllExtensions()
      .filter((ext) => ext.id !== exclude && declared(ext) && !!ext.path && paths[ext.id] === ext.path)
      .map((ext) => ext.id)
    if (!targets.length) return library.visits.watch(profile)
    library.visits.watch(profile, (event) => {
      for (const id of targets) {
        try {
          if (!live(id)) continue
          if (event.type === 'onVisitRemoved' && event.item.urls && event.item.urls.length > 256) {
            const urls = event.item.urls
            for (let i = 0; i < urls.length; i += 256)
              router?.sendEvent(id, 'history.onVisitRemoved', {
                allHistory: false,
                urls: urls.slice(i, i + 256),
              })
          } else router?.sendEvent(id, 'history.' + event.type, event.item)
        } catch {
          // Closing a Profile or worker cannot interrupt a navigation.
        }
      }
    })
  }
  function change(id: string, allow: boolean) {
    const paths = grants()
    if (allow) {
      const ext = ses.extensions.getExtension(id)
      if (!declared(ext) || !ext.path)
        throw Error('Enable an extension with the history permission first.')
      paths[id] = ext.path
    } else {
      if (!Object.hasOwn(paths, id)) return
      delete paths[id]
    }
    library.put(key, paths)
    invalidate(id)
    subscribe()
  }
  controls.set(ses, { allowed, change })
  ses.extensions.on('extension-loaded', () => subscribe())
  ses.extensions.on('extension-unloaded', (_, ext) => {
    invalidate(ext.id)
    subscribe(ext.id)
  })
  subscribe()
  function guard(ext: Extension) {
    const generation = revisions.get(ext.id)
    return () => {
      if (!declared(ext) || generation !== revisions.get(ext.id) || live(ext.id)?.path !== ext.path)
        throw Error('Allow access to browsing history in Extensions → Details first.')
    }
  }

  for (const [name, op] of [
    ['search', 'search'],
    ['getVisits', 'visits'],
  ] as const) {
    addExtensionMethod(ses, 'history.' + name, async (ext, details) => {
      const requireAccess = guard(ext)
      requireAccess()
      const request = historyRequest(profile, op, details)
      const rows = await library.queryHistory(request)
      requireAccess()
      return rows
    })
  }

  // A read grant never lets an extension silently change or erase a
  // library. Keep the actual operation and Profile in a browser-owned
  // sheet. A concurrent request cannot share the same confirmation.
  let pending = false
  for (const name of ['addUrl', 'deleteUrl', 'deleteRange', 'deleteAll'] as const) {
    addExtensionMethod(ses, 'history.' + name, async (ext, details) => {
      const requireAccess = guard(ext)
      requireAccess()
      const edit = historyEdit(name, details)
      const ctx = owner()
      if (
        !ctx ||
        ctx.library !== library ||
        !selectedExtensionProfile(ctx, profile) ||
        !extensionFocused(ctx, ses, ext.id)
      )
        throw Error('Use an active window in this Profile first.')
      if (pending) throw Error('Another history change is pending.')
      const current = ctx.store.data.profiles.find((p) => p.id === profile)
      if (!current) throw Error('Profile unavailable.')
      const by = displayName(ext.name, 'Extension')
      const inProfile = displayName(current.name, 'Profile')
      const adding = name === 'addUrl'
      const action = adding
        ? 'add a visit'
        : name === 'deleteAll'
          ? 'delete all browsing history'
          : name === 'deleteRange'
            ? 'delete a range of visits'
            : 'delete all visits to this address'
      const detail =
        edit.op === 'deleteAll'
          ? 'This removes all visits in this Profile, including imported visits.'
          : edit.op === 'deleteRange'
            ? 'From ' +
              new Date(edit.start).toLocaleString() +
              ' up to ' +
              new Date(edit.end).toLocaleString()
            : edit.url
      if (detail.length > 1600) throw Error('The address is too long to review.')
      pending = true
      try {
        const { response } = await askApplication(ctx.window, {
          type: adding ? 'question' : 'warning',
          message: 'Allow “' + by + '” to ' + action + ' in “' + inProfile + '”?',
          detail: detail + (adding ? '' : '\n\nThis can’t be undone.'),
          buttons: [
            'Cancel',
            adding ? 'Add Visit' : edit.op === 'deleteAll' ? 'Delete All History' : 'Delete Visits',
          ],
          defaultId: 0,
          cancelId: 0,
        })
        requireAccess()
        if (
          response !== 1 ||
          !selectedExtensionProfile(ctx, profile) ||
          !extensionFocused(ctx, ses, ext.id)
        )
          throw Error('The history change was cancelled.')
        if (edit.op === 'addUrl') {
          library.visits.addLink(profile, edit.url)
          broadcast(ctx.store, 'visitRecorded', profile)
        } else if (edit.op === 'deleteAll') forgetHistory(ctx, profile, { since: 0 })
        else if (edit.op === 'deleteRange')
          forgetHistory(ctx, profile, { start: edit.start, end: edit.end })
        else forgetHistory(ctx, profile, { url: edit.url })
      } finally {
        pending = false
      }
    })
  }
}
