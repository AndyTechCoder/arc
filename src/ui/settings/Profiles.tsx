import { useEffect, useState, type FormEvent } from 'react'
import { Bell, ChevronRight, Minus, Pencil, Plus, Shield, Trash2, type LucideIcon } from 'lucide-react'
import { ENGINES, webURL } from '../../shared/urls'
import { newProfile, removeDocument, uid } from '../../shared/workspace'
import type { Profile, SearchEngine, SiteSearch } from '../../shared/types'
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
import { Card, Choice, Row, Sheet } from './Fields'
import { SitePermissions } from './Permissions'

function change(id: string, edit: (p: Profile) => void) {
  patchWorkspace((d) => {
    const profile = d.profiles.find((p) => p.id === id)
    if (profile) edit(profile)
  })
}

function ManageSearch({ p, close }: { p: Profile; close: () => void }) {
  const [draft, edit] = useState<SiteSearch>()
  const [error, fail] = useState('')
  const update = (value: Partial<SiteSearch>) => {
    if (draft) edit({ ...draft, ...value })
    fail('')
  }
  function save(e: FormEvent) {
    e.preventDefault()
    if (!draft) return
    const result = {
      ...draft,
      name: draft.name.trim(),
      keyword: draft.keyword.toLowerCase().trim(),
      template: draft.template.trim(),
    }
    const { keyword, template } = result
    if (!result.name || !keyword || /\s/.test(keyword))
      return fail('Use a name and a shortcut without spaces.')
    if (p.searches.some((s) => s.keyword === keyword && s.id !== result.id))
      return fail('That shortcut is already in use.')
    if (!template.includes('%s') || !webURL(template.replaceAll('%s', 'test')))
      return fail('Include %s in a web address where the search terms should go.')
    change(p.id, (profile) => {
      const index = profile.searches.findIndex((s) => s.id === result.id)
      if (index < 0) profile.searches.push(result)
      else profile.searches[index] = result
    })
    edit(undefined)
    fail('')
  }
  return (
    <Sheet
      title={draft ? 'Edit Site Search' : 'Search Settings'}
      close={() => (draft ? edit(undefined) : close())}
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
              maxLength={42}
              value={draft.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Shortcut
            <input
              className="field"
              required
              maxLength={32}
              value={draft.keyword}
              onChange={(e) => update({ keyword: e.target.value })}
            />
          </label>
          <label>
            URL with %s in place of query
            <input
              className="field"
              required
              maxLength={2000}
              placeholder="https://example.com/search?q=%s"
              value={draft.template}
              onChange={(e) => update({ template: e.target.value })}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                edit(undefined)
                fail('')
              }}
            >
              Cancel
            </button>
            <button className="primary">Save</button>
          </div>
        </form>
      ) : (
        <>
          <p>Type a shortcut in the Command Bar and press Tab to search that site.</p>
          {!!p.searches.length && (
            <Card className="search-settings-list">
              {p.searches.map((site) => (
                <Row key={site.id} label={site.name}>
                  <kbd>{site.keyword}</kbd>
                  <IconButton label={'Edit ' + site.name} onClick={() => edit(site)}>
                    <Pencil size={14} />
                  </IconButton>
                  <IconButton
                    label={'Remove ' + site.name}
                    onClick={() =>
                      change(p.id, (q) => {
                        q.searches = q.searches.filter((s) => s.id !== site.id)
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </Row>
              ))}
            </Card>
          )}
          <div className="actions">
            <button
              className="secondary"
              onClick={() => edit({ id: uid(), keyword: '', name: '', template: '' })}
            >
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
      {available.length === 0 ? (
        <div className="pref-none">No exceptions saved</div>
      ) : (
        <Card className="site-list">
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
                        onClick={() =>
                          change(p.id, (profile) => {
                            delete profile.sites[origin]
                          })
                        }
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

function DataRow({
  title,
  icon: Icon,
  color,
  action,
}: {
  title: string
  icon: LucideIcon
  color: string
  action: () => void
}) {
  return (
    <button className="pref-action" onClick={action}>
      <i style={{ background: color }}>
        <Icon size={15} />
      </i>
      <span>{title}</span>
      <ChevronRight size={14} />
    </button>
  )
}
type Pane = 'rename' | 'create' | 'remove' | 'search' | 'security' | 'notifications'

export function Profiles() {
  const state = useUI()
  const { data } = state
  const [id, select] = useState(current(state).profile.id)
  const [pane, show] = useState<Pane>()
  const [folder, setFolder] = useState('')
  const [deleting, setDeleting] = useState(false)
  const p = data.profiles.find((p) => p.id === id) ?? data.profiles[0]
  const hasSpaces = data.spaces.some((s) => s.profileId === p.id)
  const ask = p.askDownload ?? data.settings.askDownload
  const close = () => show(undefined)
  useEffect(() => {
    let closed = false
    void request('downloadPath', p.id).then((dir) => {
      if (!closed) setFolder(dir)
    }, notifyError)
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
    if (hasSpaces || deleting) return
    setDeleting(true)
    try {
      if (!(await request('deleteProfile', p.id))) return toast('This Profile is still in use.')
      update((s) => {
        const d = s.data
        if (d.spaces.some((space) => space.profileId === p.id)) return
        p.favorites.forEach((id) => {
          delete d.items[id]
        })
        for (const doc of Object.values(d.docs)) if (doc.profileId === p.id) removeDocument(d, doc.id)
        d.archive = d.archive.filter((entry) => entry.profileId !== p.id)
        d.boosts = d.boosts.filter((b) => b.profileId !== p.id)
        s.downloads = s.downloads.filter((item) => item.profileId !== p.id)
        d.media = d.media.filter((item) => item.profileId !== p.id)
        d.profiles = d.profiles.filter((q) => q.id !== p.id)
      })
      select(get().data.profiles[0].id)
      close()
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
      <p>Use Profiles to keep browsing data like logins, cookies, and history separate across Spaces.</p>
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
                  onDoubleClick={() => show('rename')}
                  onClick={() => select(q.id)}
                >
                  <span>{q.name}</span>
                  <small>
                    — {count} {count === 1 ? 'Space' : 'Spaces'}
                  </small>
                </button>
              )
            })}
          </div>
          <footer>
            <IconButton label="Add Profile" onClick={() => show('create')}>
              <Plus size={15} />
            </IconButton>
            <IconButton
              label="Delete Profile"
              disabled={hasSpaces}
              title={hasSpaces ? 'Assign its Spaces to a different Profile first' : undefined}
              onClick={() => show('remove')}
            >
              <Minus size={15} />
            </IconButton>
            <i className="spacer" />
            <IconButton label="Rename Profile" onClick={() => show('rename')}>
              <Pencil size={13} />
            </IconButton>
          </footer>
        </Card>
        <div>
          <Card>
            <Row label="Search engine">
              <Choice
                label="Search engine"
                value={p.engine}
                onChange={(v) =>
                  change(p.id, (q) => {
                    q.engine = v as SearchEngine
                  })
                }
              >
                {Object.keys(ENGINES).map((engine) => (
                  <option key={engine}>{engine}</option>
                ))}
              </Choice>
            </Row>
            <Row label="Manage search">
              <button className="pref-button" onClick={() => show('search')}>
                Search Settings…
              </button>
            </Row>
            <Row label="Include search engine suggestions" short>
              <Toggle
                label="Include search engine suggestions"
                checked={p.suggest ?? data.settings.suggest}
                onChange={(v) =>
                  change(p.id, (q) => {
                    q.suggest = v
                  })
                }
              />
            </Row>
          </Card>
          <Card>
            <Row label="Archive tabs after">
              <Choice
                label="Archive tabs after"
                value={p.archiveHours}
                onChange={(v) =>
                  change(p.id, (q) => {
                    q.archiveHours = Number(v)
                  })
                }
              >
                <option value="12">12 hours (default)</option>
                <option value="24">24 hours</option>
                <option value="168">7 days</option>
                <option value="720">30 days</option>
              </Choice>
            </Row>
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
                <option value="">Arc Note</option>
                {['Confluence Page', 'Google Doc', 'Notion Page', 'Word Doc'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </Choice>
            </Row>
            <Row label="Download location">
              <Choice
                label="Download location"
                value={ask ? 'ask' : 'location'}
                onChange={(v) => void choose(v)}
              >
                <option value="location" title={folder}>
                  {folder.split(/[\\/]/).filter(Boolean).at(-1) || 'Downloads'}
                </option>
                <option value="other">Other…</option>
                {folder && !folder.endsWith('Downloads') && <option value="reset">Downloads</option>}
                <option value="ask">Ask every time</option>
              </Choice>
            </Row>
          </Card>
          <h3>Your Data and Settings</h3>
          <Card>
            <DataRow
              title="Privacy and Security"
              icon={Shield}
              color="#2774e9"
              action={() => show('security')}
            />
            <DataRow
              title="Notifications"
              icon={Bell}
              color="#fc4b55"
              action={() => show('notifications')}
            />
            <DataRow
              title="Clear Browsing Data"
              icon={Trash2}
              color="#86858e"
              action={() => present({ kind: 'clearData', profileId: p.id })}
            />
          </Card>
        </div>
      </div>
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
            Easels, and Boosts from this device. Downloaded files stay on disk.
          </p>
          <div className="actions">
            <button className="secondary" disabled={deleting} onClick={close}>
              Cancel
            </button>
            <button
              className="primary danger"
              disabled={deleting || hasSpaces}
              onClick={() => void remove()}
            >
              Delete Profile
            </button>
          </div>
        </Sheet>
      )}
      {pane === 'search' && <ManageSearch p={p} close={close} />}
      {(pane === 'security' || pane === 'notifications') && (
        <Privacy notifications={pane === 'notifications'} p={p} close={close} />
      )}
    </>
  )
}
