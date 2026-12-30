import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Info, Plus } from 'lucide-react'
import { closeItem, moveItems, newProfile, newSpace, selectTab, tabsIn } from '../../shared/workspace'
import { emptyTheme as startTheme } from '../../shared/themes'
import type { ID, Theme } from '../../shared/types'
import {
  current,
  get,
  hidePanel,
  organize,
  irreversible,
  selectInWindow,
  toast,
  update,
  useUI,
} from '../store'
import { IconButton } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import { WindowHeader } from '../browser/Toolbar'
import { approveProfileMove, focusSpace } from '../browser/navigation'
import { IconPicker } from './IconPicker'
import { DockMark, SymbolMark } from '../common/SymbolMark'
import { ThemeCard } from './ThemePicker'
import { useDraftMotion } from './draftMotion'
import { NewSpaceEdge } from './SpaceDisc'

function CreationArt({ icon, name, creating }: { icon: string; name: string; creating: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !creating) return
    const frame = el.parentElement!.getBoundingClientRect()
    // Match the card's centre to the window even if the draft is scrolled.
    const dy = innerHeight / 2 + 10.5 - frame.top - frame.height / 2
    const frames = Array.from({ length: 169 }, (_, i) => {
      const t = i / 120
      const a = (2 * Math.PI * t) / 0.8
      const progress = 1 - (1 + a) * Math.exp(-a)
      const height = progress < 0.5 ? 41 + 2 * progress * 68 : 80 + (1 - progress) * 58
      return {
        transform:
          'translateY(' +
          dy * progress +
          'px) perspective(150px) rotateX(' +
          180 * progress +
          'deg) scaleY(' +
          height / 80 +
          ')',
      }
    })
    // The first motion starts a frame after the 300 ms pause. The same
    // sample drives distance and angle so the card is edge-on at 530 ms.
    const turn = el.animate(frames, { duration: 1400, delay: 316, fill: 'both', easing: 'linear' })
    turn.id = 'turn-space-card'
    return () => turn.cancel()
  }, [creating])
  const mark = icon ? <SymbolMark icon={icon} size={36} /> : Array.from(name.trim())[0]?.toUpperCase()
  return (
    <div className="draft-art" aria-hidden>
      <div className="turning-card" ref={ref}>
        <div className="art-front">
          <i className="art-leaf">🌴</i>
          <i className="art-books">📚</i>
        </div>
        <div className="art-laptop">
          <span>💻</span>
          <b>{mark}</b>
        </div>
        <div className="art-back">
          <b>{mark}</b>
        </div>
      </div>
    </div>
  )
}

export function NewSpace({ move, convert, swipe }: { move?: ID[]; convert?: ID; swipe?: number }) {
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
  const motion = useDraftMotion(swipe, creating || !!drawer)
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
      if (e.key !== 'Escape' || drawer || e.isComposing || get().sheet) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!creating) motion.close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [drawer, creating])
  function finish(approval?: Awaited<ReturnType<typeof approveProfileMove>>) {
    const live = get()
    const source = convert && live.data.items[convert]
    const hasItems = source && source.kind === 'folder' ? source.children.length : move?.length
    if (
      (approval && !approval.valid()) ||
      (!newAccount && !live.data.profiles.some((p) => p.id === profileId)) ||
      (convert && live.data.items[convert]?.kind !== 'folder') ||
      (!approval && hasItems && current(live).profile.id !== profileId)
    ) {
      setCreating(false)
      return
    }
    organize(approval ? irreversible : 'New Space', (d) => {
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
      if (ids.length) {
        const moved = moveItems(d.data, ids, {
          spaceId: space.id,
          zone: ids.every((k) => old.space.today.includes(k)) ? 'today' : 'pinned',
        })
        if (moved && approval?.skip) d.data.settings.warnBeforeProfileMove = false
      }
      if (group?.kind === 'folder' && !group.children.length)
        closeItem(d.data, group.id, d.spaceId, 'removed')
      d.data.lastSpaceId = space.id
      const active =
        old.tab && ids.length && tabsIn(d.data, space).includes(old.tab.id) ? old.tab.id : null
      if (active) selectTab(d.data, active, space.id)
      selectInWindow(d, active, space.id)
      hidePanel(d)
    })
    // The form temporarily reveals even a hidden sidebar. Confirm the
    // change only once the new Space has replaced it.
    if (live.layout.sidebarHidden && get().spaceId !== live.spaceId) toast('New Space Created')
  }
  async function create(e: FormEvent) {
    e.preventDefault()
    if (!valid || drawer || creating) return
    const ids = folder?.children ?? move
    const changing = ids?.length && profileId !== current(s).profile.id
    const approval = changing ? await approveProfileMove(ids, name.trim()) : undefined
    if (changing && (!approval || get().panel?.kind !== 'newSpace')) return
    if (!s.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish(approval)
      return
    }
    setCreating(true)
    finishTimer.current = window.setTimeout(() => finish(approval), 2370)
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
        {swipe !== undefined && <NewSpaceEdge exiting />}
        <form className="draft-form" onSubmit={create}>
          <CreationArt creating={creating} name={name} icon={icon} />
          <h2>Create a Space</h2>
          <p>
            Separate your tabs for life,
            <br /> work, projects, and more.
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
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                className="draft-label-icon"
                aria-hidden
                fill="currentColor"
              >
                <ellipse cx="5" cy="5.4" rx="1.05" ry="1.85" />
                <ellipse cx="11" cy="5.4" rx="1.05" ry="1.85" />
                <path
                  d="M3.2 9.3c1.6 4.7 8 4.7 9.6 0"
                  stroke="currentColor"
                  strokeWidth="1.65"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>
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
                <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden>
                  <path
                    d="m1 1 4 4 4-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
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
              <i className="draft-label-icon">
                <SystemSymbol name="brush">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="currentColor">
                    <path d="M6.8 6.8C10.1 3.7 14 .5 15 .8c.9.6-2.2 4.7-5.7 8.4zM6.1 7.5l2.5 2.4-1.4 1.4-2.5-2.5zM.5 14.5c1.2-.6 1.6-1.6 1.8-2.8.1-1 .8-1.8 1.7-2.1L6.4 12c-.4 2.1-2.9 3.3-5.9 2.5Z" />
                  </svg>
                </SystemSymbol>
              </i>
              Choose a Theme
              <i className="spacer" />
              <span aria-hidden className="draft-swatch space-preview" />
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
                <DockMark icon={sp.icon} size={16} />
              </button>
            ))}
            <span className="space-dot current">
              <DockMark icon={customized || creating ? icon : undefined} size={16} />
            </span>
          </div>
        </div>
      </aside>
      {drawer === 'emoji' && (
        <IconPicker
          space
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
