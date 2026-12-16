import { useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  Columns3,
  FolderPlus,
  Palette as PaletteIcon,
  Pencil,
  Search,
  Share,
  Smile,
  Trash2,
  X,
} from 'lucide-react'
import emoji from 'emojibase-data/en/compact.json'
import { changeProfile, newProfile, profileFor, spaceById } from '../../shared/workspace'
import { themeValues } from '../../shared/themes'
import type { ID, Space } from '../../shared/types'
import { dismiss, hidePanel, organize, present, toast, useUI } from '../store'
import { IconButton, Keys, Modal, Popover } from '../common/Controls'
import { confirm, createFolder, execute } from '../browser/actions'
import { editItem, focusSpace } from '../browser/navigation'

const quick = [
  '🏡',
  '🎧',
  '💼',
  '✨',
  '🦊',
  '🎒',
  '🦉',
  '🏄',
  '🌊',
  '🌵',
  '🐝',
  '🪐',
  '🌈',
  '☕',
  '🌸',
  '🍓',
  '🍊',
  '🌍',
  '🎯',
  '🎮',
  '🎬',
  '📚',
  '🧩',
  '🧑‍💻',
  '📐',
  '🔮',
  '💡',
  '💜',
]
const icons = emoji.map(({ label, unicode, tags, group }) => ({
  label,
  unicode,
  group,
  match: (label + ' ' + (tags ?? []).join(' ')).toLowerCase(),
}))
const groups = [
  'Smileys & Emotion',
  'People & Body',
  '',
  'Animals & Nature',
  'Food & Drink',
  'Travel & Places',
  'Activities',
  'Objects',
  'Symbols',
  'Flags',
]

export function EmojiGrid({ value, onPick }: { value: string; onPick: (icon: string) => void }) {
  const [query, search] = useState('')
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q)
      return [{ title: 'Results', items: icons.filter((e) => e.match.includes(q) || e.unicode === q) }]
    return [
      {
        title: 'Suggested',
        items: quick.map((unicode) => ({
          unicode,
          label: icons.find((i) => i.unicode === unicode)?.label ?? unicode,
        })),
      },
      ...groups
        .map((title, group) => ({ title, items: icons.filter((e) => e.group === group) }))
        .filter((g) => g.items.length),
    ]
  }, [query])
  return (
    <div className="emoji-grid">
      <div className="search-box">
        <Search size={14} />
        <input
          placeholder="Search emoji"
          aria-label="Search emoji"
          autoFocus
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (results[0]?.items.length) onPick(results[0].items[0].unicode)
            }
          }}
        />
        {query && (
          <button onClick={() => search('')} aria-label="Clear search">
            <X size={13} />
          </button>
        )}
      </div>
      <div className="emoji-list" key={query}>
        {results.map(({ title, items }) => (
          <section key={title}>
            <h4>{items.length ? title : 'No matching emoji'}</h4>
            <div>
              {items.map(({ unicode, label }, i) => (
                <button
                  key={i}
                  title={label}
                  aria-label={label}
                  aria-pressed={value === unicode}
                  onClick={() => onPick(unicode)}
                  type="button"
                >
                  {unicode}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <button type="button" className="remove-icon" onClick={() => onPick('')}>
        Remove Icon
      </button>
    </div>
  )
}

export function ChooseIcon({ id, space }: { id: ID; space?: boolean }) {
  const s = useUI()
  const selected = space ? s.data.spaces.find((v) => v.id === id) : s.data.items[id]
  return (
    <Modal className="icon-dialog" label="Change Icon">
      <EmojiGrid
        value={selected?.icon ?? ''}
        onPick={(icon) => {
          organize((d) => {
            const item = space ? d.data.spaces.find((v) => v.id === id) : d.data.items[id]
            if (item) item.icon = icon
            hidePanel(d)
          })
        }}
      />
    </Modal>
  )
}

export function SpaceBadge({ space }: { space: Space }) {
  const dark = useUI((s) => s.dark)
  return (
    <div
      className="space-badge"
      style={{ background: themeValues(space.theme, dark).style['--gradient'] }}
    >
      {space.icon || <span>{space.name[0]}</span>}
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
    if (s.panel?.kind === 'spaceMenu') hidePanel(s)
  })
}

export function SpaceMenu({ id }: { id: ID }) {
  const s = useUI()
  const space = spaceById(s.data, id)
  const profile = profileFor(s.data, space)
  const index = s.data.spaces.indexOf(space)
  function focus() {
    if (id !== s.spaceId) focusSpace(id)
    else dismiss()
  }
  return (
    <Popover className="space-menu" width={235}>
      <div className="row menu-space-title">
        <button
          onClick={() => present({ kind: 'icon', id, space: true })}
          aria-label="Choose Space icon"
        >
          <SpaceBadge space={space} />
        </button>
        <button
          className="truncate"
          onClick={() => {
            focus()
            editItem(id, true)
          }}
        >
          {space.name}
        </button>
        <i className="spacer" />
        <IconButton
          label="Move Space left"
          disabled={index === 0}
          onClick={() => moveSpaceAt(id, index - 1)}
        >
          <ArrowLeft size={15} />
        </IconButton>
        <IconButton
          label="Move Space right"
          disabled={index === s.data.spaces.length - 1}
          onClick={() => moveSpaceAt(id, index + 1)}
        >
          <ArrowRight size={15} />
        </IconButton>
      </div>
      <hr />
      <button
        className="menu-line"
        onClick={() => {
          focus()
          editItem(id, true)
        }}
      >
        <Pencil />
        Rename Space
      </button>
      <button className="menu-line" onClick={() => present({ kind: 'icon', id, space: true })}>
        <Smile />
        Change Icon…
      </button>
      <button
        className="menu-line"
        onClick={() => {
          focus()
          present({ kind: 'theme', spaceId: id })
        }}
      >
        <PaletteIcon />
        Edit Theme…
      </button>
      <button className="menu-line" onClick={() => present({ kind: 'profile', spaceId: id })}>
        <CircleUserRound />
        Profile<em className="truncate">{profile.name}</em>
        <ChevronRight size={12} />
      </button>
      <hr />
      <button
        className="menu-line"
        onClick={() => {
          focus()
          createFolder()
        }}
      >
        <FolderPlus />
        New Folder
      </button>
      <button
        className="menu-line"
        onClick={() => {
          dismiss()
          organize((d) => {
            d.layout.collapsed[id] = !(d.layout.collapsed[id] ?? space.collapsed)
          })
        }}
      >
        {(s.layout.collapsed[id] ?? space.collapsed) ? <ChevronRight /> : <ChevronDown />}
        {(s.layout.collapsed[id] ?? space.collapsed) ? 'Expand Pinned Tabs' : 'Collapse Pinned Tabs'}
      </button>
      <hr />
      <button className="menu-line" onClick={() => present({ kind: 'shareGroup', ids: [], space: id })}>
        <Share />
        Share Space…
      </button>
      <button className="menu-line" onClick={() => execute('manageSpaces')}>
        <Columns3 />
        Manage Spaces…
      </button>
      <button
        className="menu-line"
        disabled={s.data.spaces.length === 1}
        onClick={() =>
          confirm(
            'Delete “' + space.name + '”?',
            'All the tabs in this Space will move to the Archive. Other Spaces and Favorites will stay as they are.',
            'Delete Space',
            'space',
            id,
          )
        }
      >
        <Trash2 />
        Delete Space…
      </button>
    </Popover>
  )
}

export function ProfilePicker({ id, create }: { id: ID; create?: boolean }) {
  const s = useUI()
  const space = spaceById(s.data, id)
  const [profileId, select] = useState(create ? 'new' : space.profileId)
  const [name, rename] = useState('')
  const creating = profileId === 'new'
  const settingsMode = s.options.mode === 'settings'
  const profile = s.data.profiles.find((p) => p.id === profileId)
  function finish(e: FormEvent) {
    e.preventDefault()
    if (creating && !name.trim()) return
    organize((d) => {
      const chosen = creating ? newProfile(name.trim()) : d.data.profiles.find((p) => p.id === profileId)
      if (!chosen) return
      if (creating) d.data.profiles.push(chosen)
      if (!settingsMode) changeProfile(d.data, id, chosen.id)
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
