import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ChevronDown, CircleUserRound, Info, Palette, Plus } from 'lucide-react'
import { closeItem, moveItems, newProfile, newSpace, selectTab, tabsIn } from '../../shared/workspace'
import { emptyTheme as startTheme } from '../../shared/themes'
import type { ID, Theme } from '../../shared/types'
import { current, hidePanel, organize, selectInWindow, update, useUI } from '../store'
import { IconButton } from '../common/Controls'
import { WindowHeader } from '../browser/Toolbar'
import { canCloseTabs, focusSpace } from '../browser/navigation'
import { IconPicker } from './IconPicker'
import { SymbolMark } from '../common/SymbolMark'
import { ThemeCard } from './ThemePicker'
import { useDraftMotion } from './draftMotion'

function CreationArt({ icon, name, creating }: { icon: string; name: string; creating: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !creating) return
    const frame = el.parentElement!.getBoundingClientRect()
    const dy = innerHeight / 2 + 8.5 - frame.top - frame.height / 2
    const frames = Array.from({ length: 169 }, (_, i) => {
      const t = i / 120
      const a = (2 * Math.PI * t) / 0.8
      const progress = 1 - (1 + a) * Math.exp(-a)
      const height = progress < 0.5 ? 41 + 2 * progress * 68 : 79 + (1 - progress) * 60
      return {
        transform:
          'translateY(' +
          dy * progress +
          'px) perspective(150px) rotateX(' +
          180 * progress +
          'deg) scaleY(' +
          height / 79 +
          ')',
      }
    })
    const turn = el.animate(frames, { duration: 1400, delay: 300, fill: 'both', easing: 'linear' })
    turn.id = 'turn-space-card'
    return () => turn.cancel()
  }, [creating])
  return (
    <div className="draft-art">
      <div className="turning-card" ref={ref}>
        <div className="art-front">
          <div />
          <div />
          <div />
        </div>
        <div className="art-sheet" />
        <div className="art-back">
          <b>
            {icon ? <SymbolMark icon={icon} size={36} /> : Array.from(name.trim())[0]?.toUpperCase()}
          </b>
        </div>
      </div>
    </div>
  )
}

export function NewSpace({ move, convert, swipe }: { move?: ID[]; convert?: ID; swipe?: boolean }) {
  const s = useUI()
  const source = convert ? s.data.items[convert] : undefined
  const folder = source?.kind === 'folder' ? source : undefined
  const [name, setName] = useState(folder?.name ?? '')
  const [icon, setIcon] = useState(folder?.icon ?? '')
  const [drawer, setDrawer] = useState<'emoji' | 'theme'>()
  const [customized, setCustomized] = useState(!!folder?.icon)
  const theme = s.themePreview ?? startTheme
  const [profileId, select] = useState(current(s).profile.id)
  const [profileName, rename] = useState('')
  const [creating, setCreating] = useState(false)
  const motion = useDraftMotion(!!swipe, creating || !!drawer)
  const field = useRef<HTMLInputElement>(null)
  const iconButton = useRef<HTMLButtonElement>(null)
  const themeButton = useRef<HTMLButtonElement>(null)
  const newAccount = profileId === 'new'
  const valid = !!name.trim() && (!newAccount || !!profileName.trim())
  const finishTimer = useRef(0)
  function change(theme: Theme) {
    update((d) => {
      d.themePreview = theme
    })
  }
  useLayoutEffect(() => {
    change(startTheme)
    field.current?.focus()
    return () => clearTimeout(finishTimer.current)
  }, [])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || drawer || e.isComposing) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!creating) motion.close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [drawer, creating])
  function finish() {
    organize((d) => {
      const profile = newAccount
        ? newProfile(profileName.trim())
        : d.data.profiles.find((p) => p.id === profileId)
      if (!profile) return
      if (newAccount) d.data.profiles.push(profile)
      const space = newSpace(name.trim(), profile.id, theme, icon)
      d.data.spaces.push(space)
      const old = current(d)
      const group = convert ? d.data.items[convert] : undefined
      const ids = group?.kind === 'folder' ? [...group.children] : (move ?? [])
      if (ids.length)
        moveItems(d.data, ids, {
          spaceId: space.id,
          zone: ids.every((k) => old.space.today.includes(k)) ? 'today' : 'pinned',
        })
      if (group?.kind === 'folder' && !group.children.length)
        closeItem(d.data, group.id, d.spaceId, 'removed')
      d.data.lastSpaceId = space.id
      const active =
        old.tab && ids.length && tabsIn(d.data, space).includes(old.tab.id) ? old.tab.id : null
      if (active) selectTab(d.data, active, space.id)
      selectInWindow(d, active, space.id)
      hidePanel(d)
    })
  }
  async function create(e: FormEvent) {
    e.preventDefault()
    if (!valid || drawer || creating) return
    const ids = folder?.children ?? move
    if (ids?.length && profileId !== current(s).profile.id && !(await canCloseTabs(ids))) return
    if (!s.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    setCreating(true)
    finishTimer.current = window.setTimeout(finish, 2470)
  }
  const width = Math.min(innerWidth / 2, s.layout.sidebarWidth)
  return (
    <>
      <div className="panes draft-blank">
        <div className="empty-page" />
      </div>
      <aside
        className={'sidebar draft-sidebar' + (creating ? ' creating' : '')}
        aria-label="New Space"
        ref={motion.sidebar}
      >
        <WindowHeader />
        <form className="draft-form" onSubmit={create}>
          <CreationArt creating={creating} name={name} icon={icon} />
          <h2>Create a Space</h2>
          <p>
            Separate the parts of your life,
            <br /> with their own tabs and themes.
          </p>
          <div className="draft-fields">
            <div className="draft-name">
              <button
                type="button"
                ref={iconButton}
                aria-label="Choose a Space icon"
                className={'draft-icon' + (icon ? ' chosen' : '')}
                onClick={() => setDrawer('emoji')}
              >
                {icon ? <SymbolMark icon={icon} /> : <Plus size={11} />}
              </button>
              <input
                ref={field}
                autoFocus
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Space name…"
                aria-label="Space name"
              />
            </div>
            <div className="draft-profile">
              <CircleUserRound size={16} className="draft-label-icon" />
              <label htmlFor="new-space-profile">Profile</label>
              <IconButton
                data-tip-profile=""
                label="You can use a Profile to give this Space its own logins, history, and browsing data."
              >
                <Info size={13} />
              </IconButton>
              <div className="draft-select">
                <select
                  id="new-space-profile"
                  value={profileId}
                  onChange={(e) => select(e.target.value)}
                >
                  {s.data.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <option value="new">New Profile…</option>
                </select>
                <ChevronDown size={12} />
              </div>
            </div>
            {newAccount && (
              <input
                className="draft-profile-name"
                maxLength={80}
                autoFocus
                aria-label="New profile name"
                placeholder="Profile name…"
                value={profileName}
                onChange={(e) => rename(e.target.value)}
              />
            )}
            <button
              ref={themeButton}
              type="button"
              className="draft-theme"
              onClick={() => setDrawer('theme')}
            >
              <Palette className="draft-label-icon" size={16} />
              Choose a Theme
              <i className="spacer" />
              <span />
            </button>
          </div>
          <div className="draft-submit">
            <button disabled={!valid || creating} type="submit" className="create-space">
              Create Space
            </button>
            <button type="button" onClick={motion.close}>
              Cancel
            </button>
          </div>
        </form>
        <div className="sidebar-footer">
          <div className="space-dots">
            {s.data.spaces.map((sp) => (
              <button
                className="space-dot"
                key={sp.id}
                aria-label={'Switch to ' + sp.name}
                onClick={() => focusSpace(sp.id)}
              >
                {sp.icon ? <SymbolMark icon={sp.icon} /> : <i />}
              </button>
            ))}
            <span className="space-dot current">
              {icon && (customized || creating) ? <SymbolMark icon={icon} /> : <i />}
            </span>
          </div>
        </div>
      </aside>
      {drawer === 'emoji' && (
        <IconPicker
          value={icon}
          anchor={iconButton.current?.getBoundingClientRect()}
          close={() => {
            setDrawer(undefined)
            field.current?.focus()
          }}
          onPick={(i) => {
            setIcon(i)
            setDrawer(undefined)
            field.current?.focus()
          }}
        />
      )}
      {drawer === 'theme' && (
        <ThemeCard
          value={theme}
          change={(value) => {
            setCustomized(true)
            change(value)
          }}
          onClose={() => {
            setDrawer(undefined)
            field.current?.focus()
          }}
          x={width}
          y={(themeButton.current?.getBoundingClientRect().top ?? 315) + 18}
        />
      )}
    </>
  )
}
