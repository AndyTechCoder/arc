import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react'
import { GitPullRequest, RefreshCw } from 'lucide-react'
import type { Events } from '../../shared/bridge'
import type { GitHubFeed, ID } from '../../shared/types'
import { makeFolder, locate, descendants } from '../../shared/workspace'
import { githubFolder } from '../../shared/spaceMenu'
import {
  feedKey,
  acceptsOwnPull,
  adoptCreatedPull,
  syncPulls,
  validFeed,
  parsePull,
  pullRoot,
  wantsTeamReviews,
} from '../../shared/pulls'
import {
  dismiss,
  current,
  present,
  get,
  hidePanel,
  notifyError,
  organize,
  patchWorkspace,
  request,
  toast,
  update,
  useUI,
} from '../store'
import { revealItem } from '../browser/navigation'
import { Modal } from '../common/Controls'
import { lastFetch } from '../sidebar/lastFetch'

type Creation = Events['pullCreated'] & { retried?: true }

function creationTab(created: Creation, s = get()) {
  const { tab, page, profile, status, space } = current(s)
  if (
    s.options.mode !== 'browser' ||
    !s.focused ||
    s.intro ||
    s.drag ||
    s.editing ||
    s.peek ||
    !tab ||
    tab.pages.length !== 1 ||
    !page ||
    tab.todayGroup ||
    tab.name ||
    tab.icon ||
    !space.today.includes(tab.id) ||
    profile.id !== created.profileId ||
    status?.guestId !== created.guestId ||
    status.elsewhere ||
    status.error ||
    pullRoot(page.url)?.url !== created.url
  )
    return
  return { tab, space }
}

function offerSetup(created: Creation) {
  const s = get()
  const match = creationTab(created, s)
  if (!match || s.panel || !s.data.settings.offerGitHubFolder) return
  const { space } = match
  if (space.previousGitHub?.profileId === space.profileId) return
  for (const id of descendants(s.data, space.pinned)) {
    const item = s.data.items[id]
    if (item?.kind === 'folder' && (item.pendingGitHub || item.github)) return
  }
  return space
}

const offered = new Set<ID>()
export function pullCreated(created: Creation) {
  const match = creationTab(created)
  if (!match) return
  const folder = githubFolder(get().data, match.space)
  if (folder) {
    if (acceptsOwnPull(folder, created.url)) void refreshPulls(folder.id, false, created)
    return
  }
  if (offered.has(created.profileId) || !offerSetup(created)) return
  offered.add(created.profileId)
  toast('Follow your pull requests in a Live Folder?', 'Set Up', () => {
    const space = offerSetup(created)
    if (space?.id === match.space.id) present({ kind: 'github', spaceId: space.id, created })
  })
}

type FetchState = {
  key: string
  loading: boolean
  fetched?: number
  failed?: boolean
  created?: Creation
}
const states = new Map<ID, FetchState>()
// Fetch state is window-local. Notify live rows without writing transient
// errors into the user's persisted workspace or undo history.
const changes = new EventTarget()
function observe(callback: () => void) {
  changes.addEventListener('change', callback)
  return () => changes.removeEventListener('change', callback)
}
function notifyStatus() {
  changes.dispatchEvent(new Event('change'))
}
export function usePullFailure(id: ID) {
  return useSyncExternalStore(observe, () => {
    const state = states.get(id)
    return state?.failed === true && state.key === liveTarget(id)?.key
  })
}

function liveTarget(id: ID, s = get()) {
  const item = s.data.items[id]
  if (item?.kind !== 'folder' || !item.github || s.options.mode !== 'browser') return
  const spaceId = locate(s.data, id)?.spaceId
  const profile = s.data.spaces.find((space) => space.id === spaceId)?.profileId
  if (!profile) return
  const feed = feedKey(item.github)
  return { feed, key: profile + ':' + feed }
}

export function pullStatus(id: ID) {
  const state = states.get(id)
  if (!state || state.key !== liveTarget(id)?.key) return { label: 'Initializing...', loading: false }
  return {
    label: state.loading ? 'Updating…' : lastFetch(state.fetched, state.failed, 'pulls'),
    loading: state.loading,
  }
}

export async function refreshPulls(id: ID, manual = false, created?: Creation) {
  const target = liveTarget(id)
  if (!target) return
  const prior = states.get(id)
  if (prior?.key === target.key) {
    if (prior.loading) {
      if (created) prior.created = created
      return
    }
    // A folder created just before the focus poll already has its response.
    // Avoid flashing “Updating…” and disabling Refresh for a cached read.
    if (!created && !manual && prior.fetched !== undefined) {
      const elapsed = Date.now() - prior.fetched
      if (elapsed >= 0 && elapsed < 12_000) return
    }
  }
  const status: FetchState = { key: target.key, loading: true, created }
  states.set(id, status)
  notifyStatus()
  const current = () => states.get(id) === status && liveTarget(id)?.key === target.key
  try {
    const { pulls, error, fetched } = await request('pulls', { id, refresh: manual || !!created })
    if (!current()) return
    if (error) {
      status.failed = true
      if (manual) toast(error)
      return
    }
    let hidden = 0
    update((s) => {
      if (liveTarget(id, s)?.key !== target.key) return
      const match = status.created && creationTab(status.created, s)
      if (match && adoptCreatedPull(s.data, id, pulls, match.tab.id)) revealItem(s, match.tab.id)
      syncPulls(s.data, id, target.feed, pulls)
      const row = s.data.items[id]
      if (row?.kind === 'folder') hidden = row.filteredPulls?.length ?? 0
    })
    // A cached result or a search already in flight can predate the PR.
    // Retry once after the shared 12-second cooldown. Never look up a
    // possibly private repository or send a URL from the tab.
    const arrival = status.created
    if (
      arrival &&
      !arrival.retried &&
      creationTab(arrival) &&
      !pulls.some((p) => p.url.toLowerCase() === arrival.url.toLowerCase())
    ) {
      setTimeout(() => {
        if (!current() || !creationTab(arrival)) return
        const folder = get().data.items[id]
        if (folder?.kind === 'folder' && acceptsOwnPull(folder, arrival.url))
          void refreshPulls(id, false, { ...arrival, retried: true })
      }, 13_000)
    }
    status.fetched = fetched
    if (manual && current())
      toast(
        pulls.length
          ? 'Updated ' +
              pulls.length +
              ' pull request' +
              (pulls.length === 1 ? '' : 's') +
              (hidden ? ' · ' + hidden + ' hidden' : '')
          : 'No open pull requests',
      )
  } catch (error) {
    status.failed = true
    if (manual && current()) notifyError(error)
  } finally {
    delete status.created
    status.loading = false
    if (states.get(id) === status && !current()) states.delete(id)
    notifyStatus()
  }
}

// Only poll in the focused browser. The main process coalesces different
// windows requesting the same feed in one Profile.
export function useLiveFolders() {
  const enabled = useUI((s) => s.options.mode === 'browser' && !s.intro && s.focused)
  useEffect(() => {
    if (!enabled) return
    function refresh() {
      const s = get()
      if (s.drag || s.editing) return
      for (const id of states.keys()) if (!s.data.items[id]) states.delete(id)
      for (const item of Object.values(s.data.items))
        if (item.kind === 'folder' && item.github) void refreshPulls(item.id)
    }
    const first = setTimeout(refresh, 1200)
    const timer = setInterval(refresh, 300_000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [enabled])
}

export function GitHubFolder({
  spaceId,
  id,
  setupTeam,
  created,
}: {
  spaceId: ID
  id?: ID
  setupTeam?: true
  created?: Creation
}) {
  const s = useUI()
  const space = s.data.spaces.find((v) => v.id === spaceId)
  const found = id ? s.data.items[id] : space && githubFolder(s.data, space)
  const folder = found?.kind === 'folder' ? found : undefined
  const restoring =
    !folder && !id && space && space.previousGitHub?.profileId === space.profileId
      ? space.previousGitHub
      : undefined
  const feed = folder?.github ?? restoring?.feed
  const [login, setLogin] = useState(feed?.login ?? '')
  const reconnect = folder?.pendingGitHub
  const [repo, setRepo] = useState(() => {
    if (!reconnect) return feed?.repo ?? ''
    const repos = new Set<string>()
    for (const id of folder.children) {
      const child = s.data.items[id]
      if (child?.kind !== 'tab') continue
      for (const page of child.pages) {
        const link = parsePull(page.home?.url ?? page.url)
        if (link) repos.add(link.repo)
      }
    }
    return repos.size === 1 ? [...repos][0] : ''
  })
  const [team, setTeam] = useState(feed?.team ?? '')
  const filters = reconnect ? folder.pendingFilters : undefined
  const [authors, setAuthors] = useState(feed?.authors ?? filters?.authors ?? true)
  const [reviews, setReviews] = useState(feed?.reviews ?? filters?.reviews ?? true)
  const [teamReviews, setTeamReviews] = useState(
    setupTeam || (feed ? wantsTeamReviews(feed) : (filters?.teamReviews ?? false)),
  )
  const config: GitHubFeed = {
    login: login.trim().replace(/^@/, ''),
    repo: repo.trim() || undefined,
    authors,
    reviews,
    teamReviews,
    team: (teamReviews && team.trim()) || undefined,
  }
  const ok = space && validFeed(config) && (!id || !!feed || !!reconnect) && s.options.mode === 'browser'
  function save(e: FormEvent) {
    e.preventDefault()
    if (!ok) return
    let target: ID | undefined
    organize('Set Up Live Folder', (d) => {
      hidePanel(d)
      const owner = d.data.spaces.find((sp) => sp.id === spaceId)
      if (!owner || (id && locate(d.data, id)?.spaceId !== spaceId)) return
      target =
        id ??
        githubFolder(d.data, owner)?.id ??
        makeFolder(d.data, { spaceId, zone: 'pinned' }, restoring?.name ?? 'Pull Requests')
      const entry = target ? d.data.items[target] : undefined
      if (entry?.kind !== 'folder') return
      if (entry.github && feedKey(entry.github) !== feedKey(config)) delete entry.filteredPulls
      if (feed && feed.login.toLowerCase() !== config.login.toLowerCase()) {
        delete entry.hiddenRepositories
        delete entry.hiddenPulls
      } else if (restoring) {
        if (restoring.hiddenRepositories) entry.hiddenRepositories = restoring.hiddenRepositories.slice()
        if (restoring.hiddenPulls) entry.hiddenPulls = restoring.hiddenPulls.slice()
      }
      if (entry.pendingGitHub)
        for (const child of entry.children) {
          const tab = d.data.items[child]
          if (tab?.kind === 'tab' && tab.savedPull?.folderId === entry.id) delete tab.savedPull
        }
      entry.github = config
      delete entry.pendingGitHub
      delete entry.pendingFilters
      delete owner.previousGitHub
      d.layout.folders[entry.id] = true
      revealItem(d, entry.id, spaceId)
    })
    if (target) void refreshPulls(target, true, created)
  }
  function disconnect() {
    if (!folder) return
    organize('Disconnect Live Folder', (d) => {
      const group = d.data.items[folder.id]
      if (group?.kind === 'folder') {
        delete group.github
        delete group.hiddenRepositories
        delete group.hiddenPulls
        delete group.filteredPulls
        for (const key of group.children) {
          const item = d.data.items[key]
          if (item?.kind === 'tab' && item.pull?.managedBy === group.id) delete item.pull
        }
      }
      hidePanel(d)
    })
    states.delete(folder.id)
    toast('Live Folder turned into a regular folder')
  }
  return (
    <Modal className="github-folder" label="GitHub Live Folder">
      <form onSubmit={save}>
        <div className="feed-glyph">
          <GitPullRequest size={24} />
        </div>
        <h2>GitHub Live Folder</h2>
        <p>
          {reconnect
            ? 'Your saved links in “' + folder.name + '” stay in place.'
            : 'Keep open pull requests in ' + space?.name + '.'}{' '}
          GitHub receives these public search terms every five minutes while you’re browsing. Your
          sign-in stays separate.
        </p>
        <label>
          GitHub username
          <input
            className="field"
            autoFocus={!setupTeam}
            spellCheck={false}
            maxLength={40}
            autoComplete="off"
            placeholder="Username"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
          />
        </label>
        <label>
          Repository <span>Optional</span>
          <input
            className="field"
            placeholder="owner/repository"
            spellCheck={false}
            maxLength={140}
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
        </label>
        <label className="feed-switch">
          <input type="checkbox" checked={authors} onChange={(e) => setAuthors(e.target.checked)} />{' '}
          Created by Me
        </label>
        <label className="feed-switch">
          <input type="checkbox" checked={reviews} onChange={(e) => setReviews(e.target.checked)} />{' '}
          Review Requests
        </label>
        <label className="feed-switch">
          <input
            type="checkbox"
            checked={teamReviews}
            onChange={(e) => setTeamReviews(e.target.checked)}
          />{' '}
          Team Review Requests
        </label>
        {teamReviews && (
          <label>
            Team
            <input
              className="field"
              spellCheck={false}
              placeholder="organization/team"
              autoFocus={setupTeam}
              maxLength={140}
              value={team}
              onChange={(e) => setTeam(e.target.value)}
            />
          </label>
        )}
        {restoring && (
          <button
            type="button"
            className="feed-stop"
            onClick={() => {
              patchWorkspace((data) => {
                const owner = data.spaces.find((sp) => sp.id === spaceId)
                if (owner) delete owner.previousGitHub
              })
              dismiss()
            }}
          >
            Forget previous settings
          </button>
        )}
        {feed && folder && (
          <button type="button" className="feed-stop" onClick={disconnect}>
            Stop updates and keep tabs
          </button>
        )}
        <div className="actions">
          {feed && folder && (
            <button
              type="button"
              className="secondary"
              aria-label="Refresh pull requests"
              onClick={() => {
                dismiss()
                void refreshPulls(folder.id, true)
              }}
            >
              <RefreshCw size={15} />
            </button>
          )}
          <button type="button" className="secondary" onClick={dismiss}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!ok}>
            {reconnect
              ? 'Reconnect Live Folder'
              : restoring
                ? 'Restore Live Folder'
                : feed
                  ? 'Save'
                  : 'Create Live Folder'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
