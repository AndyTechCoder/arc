import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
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
import type { LibraryDB, WorkspaceStore } from './storage'
import { bindExtensionSessions } from './extensionSessions'
import { hasOptional, optionalPermissions } from './extensionPermissions'

type Scope = 'history' | 'topSites' | 'sessions'
function declared(ext: Extension | null, scope: Scope = 'history'): ext is Extension {
  const permissions = ext?.manifest.permissions
  return Array.isArray(permissions) && permissions.includes(scope)
}

const controls = new WeakMap<
  Session,
  {
    allowed: (id: string, path: string, scope?: Scope) => boolean
    change: (id: string, allow: boolean, scope?: Scope) => void
    permissionsChanged: (id: string, delta: string[]) => void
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
  store: WorkspaceStore,
  profile: string,
  owner: () => WindowContext | undefined,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const key = (scope: Scope) => 'extension-' + scope + '-' + profile
  const grants = (scope: Scope = 'history') => library.get<Record<string, string>>(key(scope), {})
  const allowed = (id: string, path: string, scope: Scope = 'history') =>
    !!path && grants(scope)[id] === path
  function permitted(ext: Extension, scope: Scope, paths = grants(scope)) {
    if (!ext.path) return false
    return declared(ext, scope) ? paths[ext.id] === ext.path : hasOptional(ses, ext, scope)
  }
  const live = (id: string, scope: Scope = 'history') => {
    const ext = ses.extensions.getExtension(id)
    return ext && permitted(ext, scope) ? ext : undefined
  }
  // Existing installs and transferred packages must explicitly opt in.
  // Never carry a grant across a package replacement at a different path.
  const revisions = new Map<string, number>()
  function invalidate(id: string, scope: Scope) {
    const key = scope + ':' + id
    revisions.set(key, (revisions.get(key) ?? 0) + 1)
  }
  const watchSessions = bindExtensionSessions(ses, store, profile, owner, (ext) =>
    guard(ext, 'sessions'),
  )
  function subscribe(exclude?: string) {
    function recipients(scope: Scope) {
      const paths = grants(scope)
      return ses.extensions
        .getAllExtensions()
        .filter((ext) => ext.id !== exclude && permitted(ext, scope, paths))
        .map((ext) => ext.id)
    }
    watchSessions(recipients('sessions'))
    const targets = recipients('history')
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
  function change(id: string, allow: boolean, scope: Scope = 'history') {
    const paths = grants(scope)
    if (allow) {
      const ext = ses.extensions.getExtension(id)
      if (!declared(ext, scope) || !ext.path)
        throw Error('Enable an extension with the ' + scope + ' permission first.')
      paths[id] = ext.path
    } else {
      if (!declared(ses.extensions.getExtension(id), scope)) optionalPermissions(ses)?.revoke(id, scope)
      if (!Object.hasOwn(paths, id)) return
      delete paths[id]
    }
    library.put(key(scope), paths)
    invalidate(id, scope)
    if (scope !== 'topSites') subscribe()
  }
  // Revoking and re-approving a scope while a query or a native history
  // edit sheet is outstanding must not revive the original request.
  function permissionsChanged(id: string, delta: string[]) {
    for (const scope of delta) {
      if (scope === 'history' || scope === 'sessions' || scope === 'topSites') invalidate(id, scope)
    }
    if (delta.includes('history') || delta.includes('sessions')) subscribe()
  }
  controls.set(ses, { allowed, change, permissionsChanged })
  whenExtensionLoads(ses, () => subscribe())
  whenExtensionUnloads(ses, (ext) => {
    invalidate(ext.id, 'history')
    invalidate(ext.id, 'topSites')
    invalidate(ext.id, 'sessions')
    subscribe(ext.id)
  })
  subscribe()
  function guard(ext: Extension, scope: Scope = 'history') {
    const key = scope + ':' + ext.id
    const generation = revisions.get(key)
    return () => {
      const current = live(ext.id, scope)
      if (
        !current ||
        generation !== revisions.get(key) ||
        current.path !== ext.path ||
        current.version !== ext.version
      ) {
        const label = {
          topSites: 'most visited sites',
          history: 'browsing history',
          sessions: 'recently closed tabs',
        }[scope]
        throw Error(
          'Allow access to ' +
            label +
            (declared(ext, scope) ? ' in Extensions → Details first.' : ' first.'),
        )
      }
    }
  }

  addExtensionMethod(ses, 'topSites.get', async (ext) => {
    const requireAccess = guard(ext, 'topSites')
    requireAccess()
    const rows = await library.queryTopSites(profile)
    requireAccess()
    return rows
  })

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
