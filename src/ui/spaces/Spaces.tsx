import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  changeProfile,
  newProfile,
  spaceById,
  removeSpace,
  spaceIntoFolder,
} from '../../shared/workspace'
import { themeValues } from '../../shared/themes'
import type { ID, Space } from '../../shared/types'
import { dismiss, hidePanel, organize, selectInWindow, toast, useUI, type Panel } from '../store'
import { canCloseTabs } from '../browser/navigation'
import { Keys, Modal } from '../common/Controls'
import { AppMark } from '../common/Icons'
import { SymbolMark } from '../common/SymbolMark'
export { ChooseIcon } from './IconPicker'

export function SpaceBadge({ space }: { space: Space }) {
  const dark = useUI((s) => s.dark)
  return (
    <div
      className="space-badge"
      style={{ background: themeValues(space.theme, dark).style['--gradient'] }}
    >
      {space.icon ? <SymbolMark icon={space.icon} size={25} /> : <span>{space.name[0]}</span>}
    </div>
  )
}

export function moveSpaceAt(id: ID, to: number) {
  organize((s) => {
    const spaces = s.data.spaces
    const index = spaces.findIndex((v) => v.id === id)
    if (index < 0 || to < 0 || to >= spaces.length) return
    const [space] = spaces.splice(index, 1)
    spaces.splice(to, 0, space)
  })
}

export function SpaceDialog({ panel: p }: { panel: Extract<Panel, { kind: 'spaceDialog' }> }) {
  const state = useUI()
  const input = useRef<HTMLInputElement>(null)
  const space = state.data.spaces.find((s) => s.id === p.id)
  const destination = state.data.spaces.find((s) => s.id === p.to)
  const [name, rename] = useState(space?.name ?? '')
  const editing = p.action === 'rename'
  const removing = p.action === 'delete'
  const unavailable =
    !space || (removing && state.data.spaces.length === 1) || (p.action === 'export' && !destination)
  useLayoutEffect(() => {
    if (unavailable) {
      dismiss()
      return
    }
    input.current?.focus()
    input.current?.select()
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
  async function finish(e: FormEvent) {
    e.preventDefault()
    if (!space || (editing && !name.trim())) return
    if (
      !editing &&
      (removing || space.profileId !== destination?.profileId) &&
      !(await canCloseTabs([...space.pinned, ...space.today]))
    )
      return
    let exported = false
    organize((s) => {
      hidePanel(s)
      const current = s.data.spaces.find((sp) => sp.id === p.id)
      if (!current) return
      if (editing) {
        current.name = name.trim()
        return
      }
      if (removing) {
        const index = s.data.spaces.indexOf(current)
        if (removeSpace(s.data, p.id) && s.spaceId === p.id) {
          const next = s.data.spaces[Math.max(0, index - 1)]
          s.data.lastSpaceId = next.id
          s.spaceId = next.id
        }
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
    if (exported) toast('Space turned into folder')
  }
  return (
    <Modal className={'space-dialog ' + p.action} label={title}>
      <form onSubmit={finish}>
        {!editing && <AppMark size={52} />}
        <h2 className="truncate">{title}</h2>
        {editing ? (
          <input
            ref={input}
            className="field"
            value={name}
            aria-label="Space name"
            maxLength={300}
            spellCheck={false}
            onChange={(e) => rename(e.target.value)}
          />
        ) : (
          <p>{body}</p>
        )}
        <div className="actions">
          <button type="button" className="secondary" autoFocus={!editing} onClick={dismiss}>
            Cancel <kbd>ESC</kbd>
          </button>
          <button className={removing ? 'danger' : 'primary'} disabled={editing && !name.trim()}>
            {primary}
            <kbd>↩︎</kbd>
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function ProfilePicker({ id, create, initial }: { id: ID; create?: boolean; initial?: ID }) {
  const s = useUI()
  const space = spaceById(s.data, id)
  const [profileId, select] = useState(create ? 'new' : (initial ?? space.profileId))
  const [name, rename] = useState('')
  const creating = profileId === 'new'
  const settingsMode = s.options.mode === 'settings'
  const profile = s.data.profiles.find((p) => p.id === profileId)
  async function finish(e: FormEvent) {
    e.preventDefault()
    if (creating && !name.trim()) return
    if (
      !settingsMode &&
      profileId !== space.profileId &&
      !(await canCloseTabs([...space.pinned, ...space.today]))
    )
      return
    organize((d) => {
      const chosen = creating ? newProfile(name.trim()) : d.data.profiles.find((p) => p.id === profileId)
      if (!chosen) return
      if (creating) d.data.profiles.push(chosen)
      if (!settingsMode && d.data.spaces.some((sp) => sp.id === id)) changeProfile(d.data, id, chosen.id)
      hidePanel(d)
    })
    if (settingsMode) toast('Profile created')
  }
  return (
    <Modal className="change-profile" label={creating ? 'New Profile' : 'Change Profile'}>
      <form onSubmit={finish}>
        <div className="profile-badge">
          <SpaceBadge space={space} />
          <i>{profile?.icon || '🙂'}</i>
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
                  {p.icon} {p.name}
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
