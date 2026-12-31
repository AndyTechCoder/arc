import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { prepareTabSearch } from '../shared/tabSearch'
import { savingPower } from '../shared/battery'
import { libraryWidth } from '../shared/paging'
import { edgeSpring } from '../shared/edge'
import { PlayerControls } from './sidebar/PlayerControls'
import { useEdge } from './sidebar/useEdge'
import { illuminateWindow } from './browser/launchGlow'
import { usePaging } from './sidebar/paging'
import { usePreviewHover } from './sidebar/previewHover'
import { SpaceBlend, useSpaceBlend } from './spaces/SpaceBlend'
import { useSidebarArea, useSidebarToggle } from './sidebar/sidebarInput'
import { emptyTheme, incognitoBase, themeValues } from '../shared/themes'
import { current, darkAppearance, dismissBarOutside, request, update, useUI } from './store'
import { Sidebar, DragPreview } from './sidebar/Sidebar'
import { LittleToolbar } from './browser/LittleArc'
import { ReadingPanel } from './browser/ReadingPanel'
import { ExtensionPanel } from './browser/ExtensionPanel'
import { Panes } from './browser/Panes'
import { DownloadFlights } from './sidebar/Downloads'
import { Tooltips } from './common/Tooltips'
import { BrowserSheet } from './common/DialogSheet'
import { Overlays } from './Overlays'
import { Toast } from './common/Toast'
import { Library } from './library/Library'
import { useLibraryTransition } from './library/transition'
import { Intro } from './setup/Intro'
import { useLiveFolders } from './spaces/GitHubFolder'
import { Settings } from './settings/Settings'

export function App() {
  useLiveFolders()
  const state = useUI()
  const { root, stage } = usePaging()
  // The Library can unmount the entire sidebar between swipe events.
  usePreviewHover()
  const librarySlide = stage?.kind === 'library' ? stage : undefined
  useLayoutEffect(() => {
    const stop = window.arc.on('launchGlow', () => {
      if (root.current) illuminateWindow(root.current)
    })
    // A newly attached host can select its first button on either side
    // of the native show event, even in a Space with no selected page.
    // Ignore only that first automatic selection. Let Tab and pointer
    // navigation take effect immediately, including during launch.
    const initial = new AbortController()
    const done = () => initial.abort()
    const capture = { capture: true, signal: initial.signal }
    window.addEventListener('keydown', done, capture)
    window.addEventListener('pointerdown', done, capture)
    window.addEventListener(
      'focusin',
      (event) => {
        done()
        const button = event.target
        if (
          !event.relatedTarget &&
          button instanceof HTMLButtonElement &&
          button.closest('.window-header')
        )
          button.blur()
      },
      capture,
    )
    void request('firstPaint', 'mounted')
    let handle = requestAnimationFrame(() => {
      handle = requestAnimationFrame(() => {
        void request('firstPaint', 'painted').then(() => {
          if (!initial.signal.aborted) handle = requestAnimationFrame(done)
        })
      })
    })
    return () => {
      stop()
      done()
      cancelAnimationFrame(handle)
    }
  }, [root])
  const { space, page, primary, tab, profile } = current(state)
  const data = state.data
  const canPrepare = state.options.mode === 'browser' && !state.intro && state.focused
  useEffect(() => {
    if (!canPrepare) return
    const chunks = prepareTabSearch(data, space.profileId)
    let id: number
    function work(deadline: IdleDeadline) {
      const start = performance.now()
      // Use a longer slice only when Chromium has a clear gap. Keep
      // room for the next frame and yield between batches of 64 rows.
      const budget = deadline.timeRemaining() >= 12 ? 7 : 3
      while (deadline.timeRemaining() > 1 && performance.now() - start < budget) {
        if (chunks.next().done) return
      }
      id = requestIdleCallback(work)
    }
    id = requestIdleCallback(work)
    return () => cancelIdleCallback(id)
  }, [canPrepare, data, space.profileId])
  // Most visits use selectTab. Selection can also come from a restored
  // window or another window deleting the tab this one was showing.
  const newlyShown =
    !state.intro && state.options.mode !== 'settings' && tab?.unread ? tab.id : undefined
  useEffect(() => {
    if (newlyShown)
      update((s) => {
        const selected = current(s).tab
        if (selected?.id === newlyShown && selected.unread) delete selected.unread
      })
  }, [newlyShown])
  const editingCard = state.panel?.kind === 'theme' && !!state.anchor?.width
  const preview =
    state.panel?.kind === 'theme' && state.panel.spaceId !== space.id ? undefined : state.themePreview
  const theme = preview ?? (state.panel?.kind === 'newSpace' ? emptyTheme : space.theme)
  const appearanceDark = darkAppearance(state)
  const environment = { systemDark: state.systemDark, focused: state.focused || editingCard }
  const colors = themeValues(theme, appearanceDark, environment)
  const incognito = state.options.mode === 'incognito'
  // The standard private window has an opaque, near-black background.
  // A custom temporary Space keeps its own colors.
  const privatePalette = incognito && !theme.wheel && theme.colors[0] === incognitoBase
  if (privatePalette) {
    colors.style['--gradient'] = colors.style['--window-fill'] = colors.style['--base'] = incognitoBase
    colors.style['--floating-gradient'] = colors.style['--floating-page'] = incognitoBase
    colors.style['--floating-opacity'] = 1
    colors.style['--window-opacity'] = 1
    colors.style['--tab-ink'] = '#e3e3ed'
  }
  const target = stage?.kind === 'space' ? state.data.spaces.find((sp) => sp.id === stage.id) : undefined
  const destination = target && themeValues(target.theme, appearanceDark, environment)
  const little = state.options.mode === 'little'
  const settings = state.options.mode === 'settings'
  const drafting = state.panel?.kind === 'newSpace'
  const section = state.library ?? (!state.mediaFullscreen ? state.libraryPreview?.section : undefined)
  const showingLibrary = !!section
  const full = state.fullscreen || !!state.mediaFullscreen
  const hidden =
    (state.layout.sidebarHidden || !!state.mediaFullscreen) &&
    !little &&
    !settings &&
    !drafting &&
    !showingLibrary
  const mac = state.platform === 'darwin'
  const held = hidden && !page && !state.intro
  const edge = (state.edge || held) && hidden
  const transition = useLibraryTransition(
    root,
    section,
    !!stage,
    !!state.data.settings.animations &&
      !state.intro &&
      !state.panel &&
      !state.mediaFullscreen &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches,
    edge,
  )
  const libraryPage = transition.page ?? librarySlide?.section
  const sliding = transition.moving || !!librarySlide
  const toggling = useSidebarToggle(
    root,
    hidden,
    data.settings.animations &&
      !edge &&
      !sliding &&
      !full &&
      !state.intro &&
      !settings &&
      !little &&
      !showingLibrary &&
      !drafting &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const previouslyEmpty = useRef(held)
  useLayoutEffect(() => {
    // A window with no selection must leave navigation available, even
    // while inactive. After a selection keep it only under the pointer.
    const releasing = previouslyEmpty.current && !held
    previouslyEmpty.current = held
    if (held && !state.edge)
      update((s) => {
        s.edge = true
      })
    else if (releasing && state.edge && (!hidden || !document.querySelector('.sidebar:hover')))
      update((s) => {
        s.edge = false
      })
  }, [held, state.edge, hidden])
  const player = !!state.mediaFullscreen && !little && !settings && !state.intro
  const playerPanel = player && (edge || !!state.panel || !!state.permissions.length)
  useSidebarArea(
    root,
    !mac ||
      settings ||
      little ||
      state.intro ||
      player ||
      state.sheet ||
      !state.focused ||
      (state.panel && state.panel.kind !== 'theme') ||
      (hidden && !edge)
      ? undefined
      : showingLibrary
        ? 'library'
        : edge
          ? 'floating'
          : 'sidebar',
  )
  useEdge(hidden && !sliding && !held && state.focused && !state.intro, full)
  const spring = useMemo(() => edgeSpring(state.layout.sidebarWidth), [state.layout.sidebarWidth])
  const shield =
    !!state.sheet ||
    (!!state.panel &&
      !['folder', 'pull', 'appPreview', 'recentPages', 'boost', 'bar', 'switcher'].includes(
        state.panel.kind,
      )) ||
    (state.panel?.kind === 'boost' && state.editingZap && !state.mediaFullscreen ? 'zap' : false)
  const commandBar = !shield && state.panel?.kind === 'bar'
  const commandEpoch = useRef(0)
  useLayoutEffect(() => {
    if (!commandBar) {
      void request('shieldPages', shield)
      return
    }
    // A delayed press must never close the next editor in this window.
    const token = ++commandEpoch.current
    const off = window.arc.on('dismissCommandBar', (id) => {
      if (id === token && !document.querySelector('dialog.dialog-sheet[open]')) dismissBarOutside(false)
    })
    // Capture once, before switching tabs or navigating can change the target.
    const { status } = current()
    const guestId = status?.guestId
    let alive = true
    void request('shieldPages', { commandBar: token, editGuest: guestId }).then(
      (scope) => {
        if (alive && scope && guestId)
          update((s) => {
            s.commandEditor = { guestId, scope }
          })
      },
      () => {},
    )
    return () => {
      alive = false
      off()
      update((s) => {
        delete s.commandEditor
      })
    }
  }, [shield, commandBar])
  // The card follows View → Appearance even when an imported Space
  // fixes its window material. The standard private card stays graphite.
  const darkCard = appearanceDark || privatePalette
  const empty = !primary && darkCard && !little && !drafting
  const blend = useSpaceBlend(
    root,
    space.id,
    { colors, empty },
    target && destination
      ? {
          colors: destination,
          empty: darkCard && !current({ ...state, spaceId: target.id }).primary,
        }
      : undefined,
    data.settings.animations && !drafting && !settings && !little && !state.intro,
  )
  const other = blend && (blend.finish ? blend.from : blend.to).colors.style
  const translucent = colors.style['--window-opacity'] < 1 || (other?.['--window-opacity'] ?? 1) < 1
  useLayoutEffect(() => {
    if (!mac || settings || little) return
    const reduce = matchMedia('(prefers-reduced-transparency: reduce)')
    let timer: ReturnType<typeof setTimeout> | undefined
    const updateMaterial = () => {
      clearTimeout(timer)
      if (state.intro || (translucent && !reduce.matches)) {
        void request('windowMaterial', true)
      } else {
        // Leave the blur in place through a focus change and the last
        // compositor frame of a swipe, even when animations are off.
        timer = setTimeout(() => void request('windowMaterial', false), 180)
      }
    }
    updateMaterial()
    reduce.addEventListener('change', updateMaterial)
    return () => {
      clearTimeout(timer)
      reduce.removeEventListener('change', updateMaterial)
    }
  }, [mac, settings, little, state.intro, translucent])
  const livePanel =
    page &&
    !privatePalette &&
    (colors.style['--floating-opacity'] < 1 || (other && other['--floating-opacity'] < 1))
  const classes = [
    livePanel ? 'live-sidebar' : '',
    blend ? (blend.finish ? 'space-mixing space-dissolve' : 'space-mixing') : '',
    shield || commandBar ? 'shield-pages' : '',
    'app',
    full ? 'fullscreen' : '',
    drafting ? 'drafting' : '',
    drafting && state.layout.sidebarHidden ? 'draft-from-hidden' : '',
    showingLibrary ? 'with-library' : '',
    state.layout.sidebarHidden && (libraryPage || showingLibrary) ? 'library-from-hidden' : '',
    sliding ? 'library-sliding' : '',
    toggling ? 'sidebar-toggling' : '',
    transition.floatingOrigin || (edge && librarySlide?.opening) ? 'library-floating-origin' : '',
    stage?.kind === 'space' || stage?.kind === 'end' ? 'space-sliding' : '',
    mac ? 'mac' : '',
    (settings ? state.dark : little ? appearanceDark : colors.dark) ? 'dark' : '',
    colors.lightInk ? 'light-ink' : '',
    !state.data.settings.animations ? 'reduce-motion' : '',
    savingPower(state) ? 'saving-power' : '',
    hidden || (sliding && state.layout.sidebarHidden) ? 'sidebar-hidden' : '',
    edge || transition.floatingOrigin ? 'edge' : '',
    held ? 'hold-sidebar' : '',
    environment.focused ? '' : 'inactive',
    little ? 'little' : '',
    little && !state.little && state.panel?.kind === 'bar' ? 'little-search' : '',
    state.options.mode === 'blank' ? 'standalone' : '',
    privatePalette ? 'private-palette' : '',
    settings ? 'settings' : '',
    settings && state.systemDark ? 'dark-desktop' : '',
    settings && (state.macOSMajor ?? 27) >= 27 ? 'glass-toolbar' : '',
    state.panel?.kind === 'bar' ? 'bar-open' : '',
  ].join(' ')
  useEffect(() => {
    const label = settings ? 'Arc Settings' : little ? 'Little Arc' : (page?.title ?? 'Arc Rebuilt')
    void request('setTitle', label)
  }, [page?.title, little, settings])
  const leavingFullScreen = useRef(false)
  useLayoutEffect(() => {
    if (!mac) return
    const visible = !little && !full && !sliding && !toggling && (!hidden || state.intro)
    const apply = () => {
      leavingFullScreen.current = full
      void request('trafficLights', {
        visible,
        lightInk: colors.lightInk,
        intro: state.intro,
        library: showingLibrary,
      })
    }
    if (!visible || !leavingFullScreen.current || state.intro) return apply()
    // AppKit draws above the web view. Present one frame with the sidebar
    // button back in its docked position before showing the window buttons.
    // Cancel a pending reveal if the sidebar hides or we re-enter full screen.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(apply)
    })
    return () => cancelAnimationFrame(frame)
  }, [hidden, mac, full, little, state.intro, showingLibrary, sliding, toggling, colors.lightInk])
  const sidebar = (
    <Sidebar
      movingLights={sliding || toggling}
      journey={stage?.kind === 'space' || stage?.kind === 'end' ? stage : undefined}
    />
  )
  const note = state.toast
  const notification = note && (
    <Toast
      key={note.click ?? note.message}
      note={note}
      floating={!!state.mediaFullscreen && !playerPanel}
    />
  )
  const overlays = (
    <>
      <Overlays navigating={!!stage} />
      {(!player || playerPanel) && notification}
      <Tooltips />
    </>
  )
  return (
    <div
      ref={root}
      className={classes}
      data-appearance={appearanceDark ? 'dark' : 'light'}
      style={
        {
          ...colors.style,
          '--other-floating': other?.['--floating-gradient'],
          '--other-page': other?.['--floating-page'],
          '--other-opacity': other?.['--floating-opacity'],
          '--edge-spring': spring,
          '--system-accent': state.accent,
          '--page-canvas': appearanceDark ? '#000' : '#fff',
          '--document-wash': appearanceDark ? 'rgb(0 0 0 / 50%)' : 'rgb(255 255 255 / 85%)',
          '--document-ink': appearanceDark ? '#f5f5f9' : '#242428',
          '--note-scheme': appearanceDark ? 'dark' : 'light',
          '--sidebar-width': state.layout.sidebarWidth + 'px',
          '--library-width': libraryWidth(state.data.spaces.length, libraryPage === 'spaces'),
        } as CSSProperties
      }
    >
      {state.intro ? (
        <Intro />
      ) : settings ? (
        <Settings />
      ) : (
        <>
          <div className="window-material" aria-hidden />
          {empty && (
            <div className="empty-wash" aria-hidden>
              <div className="empty-lift" />
            </div>
          )}
          {little ? (
            <LittleToolbar />
          ) : player ? (
            <PlayerControls shown={playerPanel}>
              {sidebar}
              {overlays}
            </PlayerControls>
          ) : (
            (!showingLibrary || sliding) && sidebar
          )}
          {libraryPage && <Library section={libraryPage} movingLights={sliding} />}
          {drafting && (
            <div
              aria-hidden
              className="swipe-color draft-shade space-preview"
              style={themeValues(space.theme, appearanceDark, environment).style as CSSProperties}
            />
          )}
          {blend && <SpaceBlend key={space.id} {...blend} />}
          <Panes />
          {!player &&
            !showingLibrary &&
            !drafting &&
            (state.readingProfile === profile.id ? (
              <ReadingPanel key={profile.id} profileId={profile.id} dark={appearanceDark} />
            ) : (
              state.extensionPanel?.profileId === profile.id && (
                <ExtensionPanel key={state.extensionPanel.key} heading={state.extensionPanel} />
              )
            ))}
          {hidden && !edge && <div className="edge-sensor" />}
          <DragPreview />
          <DownloadFlights />
        </>
      )}
      {!player && overlays}
      {player && !playerPanel && notification}
      {state.sheet && <BrowserSheet key={state.sheet.id} sheet={state.sheet} />}
    </div>
  )
}
