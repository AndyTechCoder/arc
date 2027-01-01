import { useLayoutEffect, useState, type FormEvent } from 'react'
import {
  changeProfile,
  departingSpaceItems,
  newProfile,
  numberUnnamedSpaces,
  spaceById,
  removeSpace,
  spaceAfterRemoval,
  sameSpaceContents,
  renameSpace,
  spaceIntoFolder,
} from '../../shared/workspace'
import type { ID, Profile, Workspace } from '../../shared/types'
import {
  current,
  dismiss,
  get,
  hidePanel,
  organize,
  selectInWindow,
  showToast,
  toast,
  useUI,
  type BrowserState,
  type Panel,
} from '../store'
import { canCloseTabs } from '../browser/navigation'
import { builtInAvatar } from '../../shared/profileAvatar'
import { ProfileAvatar } from '../common/ProfileAvatar'
import { Keys, Modal } from '../common/Controls'
import { DialogSheet } from '../common/DialogSheet'
import { SpaceSwatch } from './SpaceSwatch'
export { ChooseIcon } from './IconPicker'

export function moveSpaceAt(id: ID, to: number) {
  organize('Move Space', (s) => {
    const spaces = s.data.spaces
    const index = spaces.findIndex((v) => v.id === id)
    if (index < 0 || to < 0 || to >= spaces.length) return
    const [space] = spaces.splice(index, 1)
    spaces.splice(to, 0, space)
    numberUnnamedSpaces(spaces)
  })
}

// An empty Space has no content to confirm. A folder still counts, as
// do live Favorites about to lose the last Space in their Profile.
export function deleteSpace(
  before: Workspace,
  id: ID,
  dialog?: Extract<Panel, { kind: 'spaceDialog' }>,
) {
  const space = before.spaces.find((space) => space.id === id)
  if (!space || (!dialog && departingSpaceItems(before, space).length)) return false
  let removed = false
  organize('Delete Space', (s) => {
    // A native menu, a leave prompt or a commit retry can outlive an edit
    // in another window. Never sweep a new tab into an earlier decision.
    removed = false
    if ((dialog && get().panel !== dialog) || !sameSpaceContents(before, get().data, id)) return
    const nextId = spaceAfterRemoval(s.data.spaces, id)
    removed = removeSpace(s.data, id)
    if (!removed) return
    if (dialog) hidePanel(s)
    if (s.spaceId === id) {
      s.data.lastSpaceId = nextId
      s.spaceId = nextId
    }
  })
  if (!removed || get().data.spaces.some((space) => space.id === id)) return false
  showToast({ message: 'Space deleted!', undoHint: true })
  return true
}

const reviewSpace = 'This Space changed. Review its tabs and try again.'

export function SpaceDialog({ panel: p }: { panel: Extract<Panel, { kind: 'spaceDialog' }> }) {
  const state = useUI()
  const [changed, setChanged] = useState(false)
  const space = state.data.spaces.find((s) => s.id === p.id)
  const destination = state.data.spaces.find((s) => s.id === p.to)
  const [name, rename] = useState(space?.automaticName ? '' : (space?.name ?? ''))
  const editing = p.action === 'rename'
  const removing = p.action === 'delete'
  const unavailable =
    !space || (removing && state.data.spaces.length === 1) || (p.action === 'export' && !destination)
  useLayoutEffect(() => {
    if (unavailable) {
      dismiss()
      return
    }
  }, [unavailable])
  if (!space || unavailable) return null
  const title = editing
    ? 'Rename “' + space.name + '”'
    : removing
      ? 'Delete your “' + space.name + '” Space?'
      : 'Turn “' + space.name + '” into a Folder?'
  const body = removing
    ? 'This will archive all the tabs and folders inside it.'
    : 'Move Pinned and Today tabs into a folder in “' +
      destination?.name +
      '” and remove this Space.' +
      (destination?.profileId !== space.profileId
        ? ' Tabs will reload in the new Profile. Save open drafts first.'
        : '')
  const primary = editing ? 'Rename' : removing ? 'Delete' : 'Export'
  async function finish() {
    if (!space) return
    const unchanged = () => {
      const latest = get().data
      return (
        sameSpaceContents(state.data, latest, p.id) &&
        (!p.to || destination?.profileId === latest.spaces.find((sp) => sp.id === p.to)?.profileId)
      )
    }
    if (
      !editing &&
      (removing || space.profileId !== destination?.profileId) &&
      !(await canCloseTabs(departingSpaceItems(state.data, space)))
    ) {
      if (!unchanged()) setChanged(true)
      return
    }
    if (removing) {
      if (!deleteSpace(state.data, p.id, p) && get().panel === p && !unchanged()) setChanged(true)
      return
    }
    let exported = false
    organize(editing ? 'Rename Space' : 'Convert Space to Folder', (s) => {
      if (get().panel !== p || (!editing && !unchanged())) return
      hidePanel(s)
      const current = s.data.spaces.find((sp) => sp.id === p.id)
      if (!current) return
      if (editing) {
        renameSpace(s.data, current.id, name)
        return
      }
      if (p.to) {
        const folder = spaceIntoFolder(s.data, p.id, p.to)
        if (!folder) return
        s.layout.collapsed[p.to] = false
        s.layout.folders[folder] = true
        if (s.spaceId === p.id) {
          const target = spaceById(s.data, p.to)
          if (s.library) {
            s.selected[p.to] = target.activeId
            s.spaceId = p.to
          } else selectInWindow(s, target.activeId, p.to)
        }
        exported = true
      }
    })
    if (!editing && get().panel === p && !unchanged()) setChanged(true)
    if (exported) toast('Space turned into folder')
  }
  return (
    <DialogSheet variant={p.action} title={title} action={primary} onConfirm={finish}>
      {editing ? (
        <input
          className="field"
          value={name}
          aria-label="Space name"
          maxLength={300}
          spellCheck={false}
          onChange={(e) => rename(e.target.value)}
        />
      ) : changed ? (
        <p role="alert">{reviewSpace}</p>
      ) : (
        <p>{body}</p>
      )}
    </DialogSheet>
  )
}

function setSpaceProfile(s: BrowserState, id: ID, to: Profile) {
  const space = s.data.spaces.find((sp) => sp.id === id)
  if (!space || space.profileId === to.id) return
  const { profile, tab } = current(s)
  changeProfile(s.data, id, to.id)
  if (s.spaceId !== id) return
  // Only remember which tile was selected. Never move a Favorite or
  // mount its page under a different Profile.
  const prior = s.favoriteOnReturn
  if (prior?.spaceId === id && prior.profileId === to.id && to.favorites.includes(prior.tabId)) {
    space.activeId = prior.tabId
    selectInWindow(s, prior.tabId, id)
    delete s.favoriteOnReturn
  } else if (tab && profile.favorites.includes(tab.id)) {
    s.favoriteOnReturn = { spaceId: id, profileId: profile.id, tabId: tab.id, fallback: space.activeId }
  }
}

export function ProfilePicker({ id, create, initial }: { id: ID; create?: boolean; initial?: ID }) {
  const s = useUI()
  const space = spaceById(s.data, id)
  const [profileId, select] = useState(create ? 'new' : (initial ?? space.profileId))
  const [changed, setChanged] = useState(false)
  const [name, rename] = useState('')
  const creating = profileId === 'new'
  const settingsMode = s.options.mode === 'settings'
  const profile = s.data.profiles.find((p) => p.id === profileId)
  async function finish(e: FormEvent) {
    e.preventDefault()
    if (creating && !name.trim()) return
    const unchanged = () => settingsMode || sameSpaceContents(s.data, get().data, id)
    if (
      !settingsMode &&
      profileId !== space.profileId &&
      !(await canCloseTabs(departingSpaceItems(s.data, space)))
    ) {
      if (!unchanged()) setChanged(true)
      return
    }
    organize(creating ? 'Create Profile' : 'Change Profile', (d) => {
      if (get().panel !== s.panel || !unchanged()) return
      const chosen = creating ? newProfile(name.trim()) : d.data.profiles.find((p) => p.id === profileId)
      if (!chosen) return
      if (creating) d.data.profiles.push(chosen)
      if (!settingsMode) setSpaceProfile(d, id, chosen)
      hidePanel(d)
    })
    if (get().panel === s.panel && !unchanged()) setChanged(true)
    if (settingsMode) toast('Profile created')
  }
  return (
    <Modal className="change-profile" label={creating ? 'New Profile' : 'Change Profile'}>
      <form onSubmit={finish}>
        <div className="profile-badge">
          <SpaceSwatch className="space-badge" space={space} theme={space.theme} size={25} />
          <i>
            <ProfileAvatar profile={profile} size={18} fallback={profile?.icon || '🙂'} />
          </i>
        </div>
        <h2>
          {creating ? (
            'New Profile'
          ) : (
            <>
              Change <strong>{space.name}’s</strong> Profile
            </>
          )}
        </h2>
        {creating ? (
          <p>
            Profiles keep logins, browsing history, Favorites, and extensions separate.
            {!settingsMode && ' This Space will use your new Profile.'}
          </p>
        ) : (
          <p>
            Each Profile has different browser data, so you might get logged out of some websites, see
            different Favorites up top, or need to re-install extensions.
          </p>
        )}
        {!settingsMode && (
          <div className="row profile-row">
            <label htmlFor="change-profile">
              <b>{space.name}’s</b> Profile
            </label>
            <select id="change-profile" value={profileId} onChange={(e) => select(e.target.value)}>
              {s.data.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {builtInAvatar(p.avatarIndex) ? p.name : p.icon + ' ' + p.name}
                </option>
              ))}
              <option value="new">+ New Profile…</option>
            </select>
          </div>
        )}
        {creating && (
          <input
            className="field"
            maxLength={80}
            autoFocus
            aria-label="Profile name"
            placeholder="Profile Name"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        )}
        {changed && <p role="alert">{reviewSpace}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={dismiss}>
            Cancel <kbd>ESC</kbd>
          </button>
          <button className="primary" disabled={creating && !name.trim()}>
            {creating ? 'Create Profile' : 'Change Profile'} <Keys keys="Enter" />
          </button>
        </div>
      </form>
    </Modal>
  )
}
