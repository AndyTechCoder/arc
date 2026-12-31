import { forgetVisit } from '../../shared/tabTimes'
import { runningDownload } from '../../shared/downloads'
import { readArchive } from '../../shared/archivePatches'
import { useEffect, useState, type FormEvent } from 'react'
import { ChevronRight, Minus, Pencil, Plus, Trash2 } from 'lucide-react'
import { DataRow, FolderMark, ProfileRename } from './ProfileSymbols'
import { DialogSheet } from '../common/DialogSheet'
import { defaultChoice, offersSuggestions, removeSearch, setSearchActive } from '../../shared/search'
import { engineRows } from '../../shared/engines'
import { searchOrigin, searchProvider } from '../../shared/urls'
import { setProfileEngine } from './searchEngine'
import { archivePeriod, newProfile, removeDocument } from '../../shared/workspace'
import { useSearchOffers } from './useSearchOffers'
import { useSearchEditor } from './useSearchEditor'
import type { Profile } from '../../shared/types'
import {
  current,
  get,
  notifyError,
  patchWorkspace,
  present,
  request,
  toast,
  update,
  useUI,
} from '../store'
import { IconButton, Toggle } from '../common/Controls'
import { useSuggestionBlocker } from '../common/Blockers'
import { Card, Choice, InfoButton, Row, Sheet, useSheetClose } from './Fields'
import { SitePermissions, permissions, siteBlockDeadline } from './Permissions'
import { activeSiteBlocks, setPatternBlock } from '../../shared/sitePatterns'

function change(id: string, edit: (p: Profile) => void) {
  patchWorkspace((d) => {
    const profile = d.profiles.find((p) => p.id === id)
    if (profile) edit(profile)
  })
}

function ManageSearch({ p, close }: { p: Profile; close: () => void }) {
  const { offers, review } = useSearchOffers(p)
  const { draft, edit, change: update, cancel, save, stale, error } = useSearchEditor(p)
  return (
    <Sheet
      title={draft ? 'Edit Site Search' : 'Search Settings'}
      close={draft ? cancel : close}
      width={465}
    >
      {draft ? (
        <form onSubmit={save}>
          <label>
            Name
            <input
              className="field"
              autoFocus
              required
              autoComplete="off"
              spellCheck={false}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Shortcut
            <input
              className="field"
              required
              autoComplete="off"
              spellCheck={false}
              value={draft.keyword}
              onChange={(e) => update({ keyword: e.target.value })}
            />
          </label>
          <label>
            URL with %s in place of query
            <input
              className="field"
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="https://example.com/search?q=%s"
              value={draft.template}
              onChange={(e) => update({ template: e.target.value })}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="secondary" onClick={cancel}>
              Cancel
            </button>
            <button disabled={!!stale} className="primary">
              Save
            </button>
          </div>
        </form>
      ) : (
        <>
          <p>Type a shortcut and press Tab to search. For a fixed address, press Return.</p>
          {!!p.searches.length && (
            <Card className="search-settings-list">
              {p.searches.map((site) => (
                <Row key={site.id} label={site.name}>
                  <kbd>{site.keyword}</kbd>
                  {site.inactive && (
                    <button
                      className="pref-button"
                      aria-label={'Activate ' + site.name}
                      onClick={() => change(p.id, (q) => setSearchActive(q, site.id, true))}
                    >
                      Activate
                    </button>
                  )}
                  <IconButton label={'Edit ' + site.name} onClick={() => edit(site)}>
                    <Pencil size={14} />
                  </IconButton>
                  <IconButton
                    label={'Remove ' + site.name}
                    disabled={site.id === p.defaultSearchId}
                    onClick={() => change(p.id, (q) => removeSearch(q, site.id))}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </Row>
              ))}
            </Card>
          )}
          {!!offers.length && (
            <>
              <p>Inactive shortcuts</p>
              <Card className="search-settings-list">
                {offers.map((site) => (
                  <Row key={site.id} label={site.name}>
                    <kbd title={site.template}>{site.keyword}</kbd>
                    <button
                      className="pref-button"
                      aria-label={'Activate ' + site.name + ' (' + site.keyword + ')'}
                      onClick={() => void review(site, 'activate')}
                    >
                      Activate
                    </button>
                    <IconButton
                      label={'Remove ' + site.name + ' (' + site.keyword + ')'}
                      onClick={() => void review(site, 'dismiss')}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </Row>
                ))}
              </Card>
            </>
          )}
          <div className="actions">
            <button className="secondary" onClick={() => edit()}>
              Add Site Search
            </button>
            <i className="spacer" />
            <button className="primary" onClick={close}>
              Done
            </button>
          </div>
        </>
      )}
    </Sheet>
  )
}

function Privacy({
  p,
  notifications,
  close,
}: {
  p: Profile
  notifications: boolean
  close: () => void
}) {
  const [selected, select] = useState('')
  const blocks = Object.entries(activeSiteBlocks(p)).filter(
    ([, keys]) => !notifications || keys.includes('notifications'),
  )
  const available = Object.entries(p.sites).filter(
    ([, site]) => !notifications || site.permissions?.notifications,
  )
  return (
    <Sheet title={notifications ? 'Notifications' : 'Privacy and Security'} close={close}>
      <p>
        {notifications
          ? 'Sites that requested permission to send notifications.'
          : 'Manage permissions and custom settings for sites in ' + p.name + '.'}
      </p>
      {available.length + blocks.length === 0 ? (
        <div className="pref-none">No exceptions saved</div>
      ) : (
        <Card className="site-list">
          {blocks.map(([pattern, keys]) => (
            <section key={'rule:' + pattern}>
              <button
                className="pref-action"
                aria-expanded={selected === 'rule:' + pattern}
                onClick={() => select('rule:' + pattern === selected ? '' : 'rule:' + pattern)}
              >
                <span>{pattern}</span>
                <small>Blocked</small>
                <ChevronRight
                  size={14}
                  style={{ rotate: selected === 'rule:' + pattern ? '90deg' : '0deg' }}
                />
              </button>
              {'rule:' + pattern === selected && (
                <div className="site-permissions">
                  {keys
                    .filter((k) => !notifications || k === 'notifications')
                    .map((key) => {
                      const label = permissions.find(([id]) => id === key)?.[1] ?? key
                      const ends = siteBlockDeadline(p, pattern, key)
                      return (
                        <div key={key} className="permission-choice">
                          <span>
                            {label}
                            {ends && <small className="permission-expiry">{ends}</small>}
                          </span>
                          <button
                            className="pref-button"
                            aria-label={'Remove block for ' + label}
                            onClick={() => change(p.id, (q) => setPatternBlock(q, pattern, key, false))}
                          >
                            Remove
                          </button>
                        </div>
                      )
                    })}
                </div>
              )}
            </section>
          ))}
          {available.map(([origin, site]) => (
            <section key={origin}>
              <button className="pref-action" onClick={() => select(origin === selected ? '' : origin)}>
                <span>{origin}</span>
                <small>
                  {notifications
                    ? site.permissions?.notifications === 'allow'
                      ? 'Allowed'
                      : 'Blocked'
                    : ''}
                </small>
                <ChevronRight size={14} style={{ rotate: selected === origin ? '90deg' : '0deg' }} />
              </button>
              {origin === selected && (
                <>
                  <SitePermissions
                    origin={origin}
                    profile={p}
                    only={notifications ? 'notifications' : undefined}
                  />
                  {!notifications && (
                    <div className="row pref-delete">
                      <button
                        className="pref-button"
                        onClick={() => {
                          change(p.id, (profile) => {
                            delete profile.sites[origin]
                          })
                          void request('forgetDevices', { profileId: p.id, origin }).catch(notifyError)
                        }}
                      >
                        Reset Site Settings
                      </button>
                      <button
                        className="pref-button"
                        onClick={() =>
                          void request('clear', { profileId: p.id, origin, kinds: ['cookies'] }).then(
                            () => toast('Site data cleared'),
                            notifyError,
                          )
                        }
                      >
                        Clear Site Data…
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          ))}
        </Card>
      )}
      <div className="actions">
        <button className="primary" onClick={close}>
          Done
        </button>
      </div>
    </Sheet>
  )
}

type Pane = 'rename' | 'create' | 'remove' | 'search' | 'security' | 'notifications' | 'info' | 'archive'

export function Profiles() {
  const state = useUI()
  const { data } = state
  const [id, select] = useState(current(state).profile.id)
  const [interval, askInterval] = useState<{ profileId: string; hours: number }>()
  const closeInterval = useSheetClose(() => askInterval(undefined))
  function setIntervalFor(all: boolean) {
    if (!interval) return
    patchWorkspace((d) => {
      if (!d.profiles.some((q) => q.id === interval.profileId)) return
      for (const q of d.profiles) if (all || q.id === interval.profileId) q.archiveHours = interval.hours
    })
    closeInterval()
  }
  const [pane, show] = useState<Pane>()
  // Settings is a single window and may already be displaying another
  // Profile. Consume the incoming destination once, after the window has
  // focus, and keep the standard protected manager as the only data UI.
  useEffect(() => {
    const [, route, target] = state.settingsSection.split('/')
    if (!target || !state.focused || !['Profile', 'Search', 'Passwords'].includes(route)) return
    const exists = get().data.profiles.some((profile) => profile.id === target)
    update((s) => {
      s.settingsSection = 'Profiles'
    })
    if (!exists) return
    select(target)
    show(route === 'Search' ? 'search' : undefined)
    if (route === 'Passwords')
      void request('openManager', { profileId: target, section: 'passwords' }).catch(notifyError)
  }, [state.settingsSection, state.focused])
  const [folder, setFolder] = useState('')
  const [defaultFolder, setDefaultFolder] = useState('')
  const [deleting, setDeleting] = useState(false)
  const p = data.profiles.find((p) => p.id === id) ?? data.profiles[0]
  const controller = useSuggestionBlocker(p.id)
  const hasSpaces = data.spaces.some((s) => s.profileId === p.id)
  const hasTransfers = state.downloads.some((d) => d.profileId === p.id && runningDownload(d))
  const inUse = hasSpaces
    ? 'Assign its Spaces to a different Profile first'
    : hasTransfers
      ? 'Finish or cancel its downloads first'
      : undefined
  const ask = p.askDownload ?? data.settings.askDownload
  const close = useSheetClose(() => show(undefined))
  useEffect(() => {
    let closed = false
    void Promise.all([request('downloadPath', p.id), request('downloadPath', undefined)]).then(
      ([dir, system]) => {
        if (closed) return
        setFolder(dir)
        setDefaultFolder(system)
      },
      notifyError,
    )
    return () => {
      closed = true
    }
  }, [p.id])
  function name(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = String(new FormData(e.currentTarget).get('name') ?? '').trim()
    if (!value) return
    if (pane === 'create') {
      const fresh = newProfile(value)
      patchWorkspace((d) => {
        d.profiles.push(fresh)
      })
      select(fresh.id)
    } else
      change(p.id, (q) => {
        q.name = value
      })
    close()
  }
  async function remove() {
    if (inUse || deleting) return
    setDeleting(true)
    try {
      if (!(await request('deleteProfile', p.id))) return toast('This Profile is still in use.')
      update((s) => {
        const d = s.data
        if (d.spaces.some((space) => space.profileId === p.id)) return
        p.favorites.forEach((id) => {
          forgetVisit(d, id)
          delete d.items[id]
        })
        for (const doc of Object.values(d.docs)) if (doc.profileId === p.id) removeDocument(d, doc.id)
        d.archive = readArchive(d).filter((entry) => entry.profileId !== p.id)
        if (d.archiveFolders)
          d.archiveFolders = d.archiveFolders.filter((folder) => folder.profileId !== p.id)
        d.boosts = d.boosts.filter((b) => b.profileId !== p.id)
        s.downloads = s.downloads.filter((item) => item.profileId !== p.id)
        d.media = d.media.filter((item) => item.profileId !== p.id)
        d.settings.routes = d.settings.routes.filter((r) => r.profileId !== p.id)
        if (d.settings.defaultRouteProfile === p.id) delete d.settings.defaultRouteProfile
        d.profiles = d.profiles.filter((q) => q.id !== p.id)
      })
      select(get().data.profiles[0].id)
      // Remove the confirmation before its contents switch to the next Profile.
      show(undefined)
    } catch (e) {
      notifyError(e)
    } finally {
      setDeleting(false)
    }
  }
  const choose = async (v: string) => {
    try {
      if (v === 'ask') {
        change(p.id, (q) => {
          q.askDownload = true
        })
        return
      }
      if (v !== 'location') {
        const path = await request('chooseDownloadPath', { profileId: p.id, reset: v === 'reset' })
        if (!path) return
        setFolder(path)
      }
      change(p.id, (q) => {
        q.askDownload = false
      })
    } catch (e) {
      notifyError(e)
    }
  }
  return (
    <>
      <p>
        Profiles help keep your data separate across Spaces — like history, logins, cookies, and
        extensions. You can use any Profile across one or more Spaces.{' '}
        <button onClick={() => show('info')}>Learn more.</button>
      </p>
      <div className="profile-settings-grid">
        <Card className="profile-list">
          <h3>Your Profiles</h3>
          <div>
            {data.profiles.map((q) => {
              const count = data.spaces.filter((s) => s.profileId === q.id).length
              return (
                <button
                  key={q.id}
                  aria-pressed={q.id === p.id}
                  aria-label={q.name + ' — ' + count + (count === 1 ? ' Space' : ' Spaces')}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault()
                      const sibling =
                        e.key === 'ArrowDown'
                          ? e.currentTarget.nextElementSibling
                          : e.currentTarget.previousElementSibling
                      if (sibling instanceof HTMLButtonElement) {
                        sibling.focus()
                        sibling.click()
                      }
                    }
                    if (e.key === 'F2') {
                      select(q.id)
                      show('rename')
                    }
                  }}
                  onDoubleClick={() => show('rename')}
                  onClick={() => select(q.id)}
                >
                  <span>{q.name}</span>
                  <small>
                    {count} {count === 1 ? 'Space' : 'Spaces'}
                  </small>
                </button>
              )
            })}
          </div>
          <footer>
            <IconButton label="Add Profile" onClick={() => show('create')}>
              <Plus size={16} strokeWidth={1.7} />
            </IconButton>
            <IconButton
              label="Delete Profile"
              disabled={!!inUse}
              title={inUse}
              data-tip={inUse ?? 'Delete Profile'}
              onClick={() => show('remove')}
            >
              <Minus size={16} strokeWidth={1.7} />
            </IconButton>
            <IconButton label="Rename Profile" onClick={() => show('rename')}>
              <ProfileRename />
            </IconButton>
          </footer>
        </Card>
        <div>
          <Card>
            <Row
              label="Search engine"
              help={p.extensionSearch && 'Controlled by ' + p.extensionSearch.extensionName}
            >
              <Choice
                label="Search engine"
                value={defaultChoice(p)}
                onChange={(v) => {
                  const site = v.startsWith('site:') && p.searches.find((s) => s.id === v.slice(5))
                  setProfileEngine(p, v, site ? site.template : undefined)
                }}
              >
                {!searchProvider(p) && (
                  <option value={defaultChoice(p)} disabled>
                    Choose…
                  </option>
                )}
                {p.extensionSearch && searchProvider(p) && (
                  <option value={defaultChoice(p)}>
                    {p.extensionSearch.name} —{' '}
                    {searchOrigin(p.extensionSearch.template)?.slice('https://'.length)}
                  </option>
                )}
                {engineRows(p).map(({ engine, name }) => (
                  <option key={engine} value={engine}>
                    {name}
                  </option>
                ))}
                <optgroup label="Site search">
                  {p.searches.map((site) => {
                    const origin = !site.inactive && searchOrigin(site.template)
                    return origin ? (
                      <option key={site.id} value={'site:' + site.id}>
                        {site.name} — {new URL(origin).host}
                      </option>
                    ) : null
                  })}
                </optgroup>
              </Choice>
            </Row>
            <Row label="Manage search">
              <button className="pref-button" onClick={() => show('search')}>
                Search Settings…
              </button>
            </Row>
            <Row
              label="Include search engine suggestions"
              short={!controller}
              help={controller && 'Controlled by ' + controller.name}
            >
              <Toggle
                label="Include search engine suggestions"
                checked={!controller && offersSuggestions(p) && (p.suggest ?? data.settings.suggest)}
                disabled={!!controller || !offersSuggestions(p)}
                onChange={(v) =>
                  change(p.id, (q) => {
                    q.suggest = v
                  })
                }
              />
            </Row>
          </Card>
          <Card>
            <div className="pref-field">
              <span className="pref-name">
                Archive tabs after
                <InfoButton label="Learn more about Auto-Archive" action={() => show('archive')} />
              </span>
              <Choice
                label="Archive tabs after"
                value={interval?.profileId === p.id ? interval.hours : p.archiveHours}
                onChange={(v) => {
                  const hours = Number(v)
                  if (data.profiles.length > 1) askInterval({ profileId: p.id, hours })
                  else
                    change(p.id, (q) => {
                      q.archiveHours = hours
                    })
                }}
              >
                {![12, 24, 168, 720].includes(p.archiveHours) && (
                  <option value={p.archiveHours}>{archivePeriod(p.archiveHours)}</option>
                )}
                <option value="12">12 hours (default)</option>
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
              </Choice>
            </div>
            <Row label="New documents">
              <Choice
                label="New documents"
                value={p.noteProvider ?? ''}
                onChange={(v) =>
                  change(p.id, (q) => {
                    q.noteProvider = (v || undefined) as Profile['noteProvider']
                  })
                }
              >
                <option value="" title="Arc Note">
                  ——
                </option>
                {['Confluence Page', 'Google Doc', 'Notion Page', 'Word Doc'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Choice>
            </Row>
            <Row label="Download location">
              {!ask && <FolderMark />}
              <Choice
                label="Download location"
                value={ask ? 'ask' : 'location'}
                onChange={(v) => void choose(v)}
              >
                <option value="location" title={folder}>
                  {folder.split(/[\\/]/).filter(Boolean).at(-1) || 'Downloads'}
                </option>
                <option value="other">Other…</option>
                {folder && defaultFolder && folder !== defaultFolder && (
                  <option value="reset" title={defaultFolder}>
                    Downloads
                  </option>
                )}
                <option value="ask">Ask every time</option>
              </Choice>
            </Row>
          </Card>
          <h3>Your Data and Settings</h3>
          <Card className="profile-data">
            <DataRow title="Privacy and Security" action={() => show('security')} />
            <DataRow
              title="Passwords"
              action={() =>
                void request('openManager', { profileId: p.id, section: 'passwords' }).catch(notifyError)
              }
            />
            <DataRow
              title="Credit Cards"
              action={() =>
                void request('openManager', { profileId: p.id, section: 'cards' }).catch(notifyError)
              }
            />
            <DataRow title="Notifications" action={() => show('notifications')} />
            <DataRow
              title="Clear Browsing Data"
              action={() => present({ kind: 'clearData', profileId: p.id })}
            />
          </Card>
        </div>
      </div>
      {interval && interval.profileId === p.id && (
        <DialogSheet
          variant="info"
          title={
            interval.hours
              ? 'Arc will now archive your tabs after ' + archivePeriod(interval.hours)
              : 'Arc will never auto-archive your tabs.'
          }
          action="Only this Profile"
          alternative={{ label: 'All Profiles', select: () => setIntervalFor(true) }}
          onConfirm={() => setIntervalFor(false)}
          onCancel={closeInterval}
        >
          <p>
            Would you like to apply this change to all of your Profiles, or only your {p.name} Profile?
          </p>
        </DialogSheet>
      )}
      {(pane === 'info' || pane === 'archive') && (
        <DialogSheet
          variant="info"
          title={pane === 'info' ? 'Profiles and Spaces' : 'Auto-Archive'}
          action="Done"
          onConfirm={close}
          onCancel={close}
        >
          {pane === 'info' ? (
            <>
              <p>
                Spaces with the same Profile share Favorites, signed-in accounts, history, cookies, site
                permissions and extensions. Each Space keeps its own tabs and folders.
              </p>
              <p>
                Click + to add a Profile. From a Space’s menu, choose Change Profile to switch. You may
                need to sign in again.
              </p>
            </>
          ) : (
            <>
              <p>
                Arc archives inactive Today tabs after the time you choose for this Profile. Favorites
                and Pinned tabs stay in the sidebar.
              </p>
              <p>Open the Library and choose Archive to find a tab or bring it back.</p>
            </>
          )}
        </DialogSheet>
      )}
      {(pane === 'create' || pane === 'rename') && (
        <Sheet title={pane === 'create' ? 'New Profile' : 'Rename Profile'} close={close}>
          <form onSubmit={name}>
            <input
              className="field"
              required
              maxLength={64}
              name="name"
              aria-label="Profile name"
              autoFocus
              onFocus={(e) => e.target.select()}
              defaultValue={pane === 'create' ? '' : p.name}
              placeholder="Profile name"
            />
            <div className="actions">
              <button type="button" className="secondary" onClick={close}>
                Cancel
              </button>
              <button className="primary">{pane === 'create' ? 'Create Profile' : 'Save'}</button>
            </div>
          </form>
        </Sheet>
      )}
      {pane === 'remove' && (
        <Sheet title={'Delete “' + p.name + '”?'} close={deleting ? () => {} : close}>
          <p>
            This permanently removes this Profile’s Favorites, history, extensions, browsing data, Notes,
            Easels, Boosts, saved passwords and cards from this device. Downloaded files stay on disk.
          </p>
          <div className="actions">
            <button className="secondary" disabled={deleting} onClick={close}>
              Cancel
            </button>
            <button
              className="primary danger"
              disabled={deleting || !!inUse}
              onClick={() => void remove()}
            >
              Delete Profile
            </button>
          </div>
        </Sheet>
      )}
      {pane === 'search' && <ManageSearch key={p.id} p={p} close={close} />}
      {(pane === 'security' || pane === 'notifications') && (
        <Privacy notifications={pane === 'notifications'} p={p} close={close} />
      )}
    </>
  )
}
