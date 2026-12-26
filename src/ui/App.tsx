import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { prepareTabSearch } from '../shared/tabSearch'
import { savingPower } from '../shared/battery'
import { libraryWidth } from '../shared/paging'
import { edgeSpring } from '../shared/edge'
import { PlayerControls } from './sidebar/PlayerControls'
import { useEdge } from './sidebar/useEdge'
import { illuminateWindow } from './browser/launchGlow'
import { usePaging } from './sidebar/paging'
import { useSidebarArea } from './sidebar/sidebarInput'
import { emptyTheme, incognitoBase, themeValues } from '../shared/themes'
import { current, request, update, useUI } from './store'
import { Sidebar, DragPreview } from './sidebar/Sidebar'
import { LittleToolbar } from './browser/LittleArc'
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
      while (deadline.timeRemaining() > 1 && performance.now() - start < 3) {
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
  const natural = state.data.settings.appearance
  const editingCard = state.panel?.kind === 'theme' && !!state.anchor?.width
  const preview =
    state.panel?.kind === 'theme' && state.panel.spaceId !== space.id ? undefined : state.themePreview
  const theme = preview ?? (state.panel?.kind === 'newSpace' ? emptyTheme : space.theme)
  const appearanceDark = natural === 'auto' ? state.dark : natural === 'dark'
  const environment = { systemDark: state.systemDark, focused: state.focused || editingCard }
  const colors = themeValues(theme, appearanceDark, environment)
  const incognito = state.options.mode === 'incognito'
  // The standard private window has an opaque, near-black background.
  // A custom temporary Space keeps its own colors.
  const privatePalette = incognito && !theme.wheel && theme.colors[0] === incognitoBase
  if (privatePalette) {
    colors.style['--gradient'] = colors.style['--window-fill'] = colors.style['--base'] = incognitoBase
    colors.style['--floating-gradient'] = incognitoBase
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
  useEdge(hidden && !sliding && !held && state.focused && !state.intro)
  const spring = useMemo(() => edgeSpring(state.layout.sidebarWidth), [state.layout.sidebarWidth])
  const shield =
    !!state.sheet ||
    (!!state.panel &&
      !['folder', 'pull', 'appPreview', 'recentPages', 'boost', 'bar', 'switcher'].includes(
        state.panel.kind,
      )) ||
    (state.panel?.kind === 'boost' && state.editingZap && !state.mediaFullscreen ? 'zap' : false)
  useLayoutEffect(() => {
    void request('shieldPages', shield)
  }, [shield])
  const classes = [
    shield ? 'shield-pages' : '',
    'app',
    full ? 'fullscreen' : '',
    drafting ? 'drafting' : '',
    drafting && state.layout.sidebarHidden ? 'draft-from-hidden' : '',
    showingLibrary ? 'with-library' : '',
    state.layout.sidebarHidden && (libraryPage || showingLibrary) ? 'library-from-hidden' : '',
    sliding ? 'library-sliding' : '',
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
    state.panel?.kind === 'bar' ? 'bar-open' : '',
  ].join(' ')
  useEffect(() => {
    const label = settings ? 'Arc Settings' : little ? 'Little Arc' : (page?.title ?? 'Arc Rebuilt')
    void request('setTitle', label)
  }, [page?.title, little, settings])
  useEffect(() => {
    if (mac)
      void request('trafficLights', {
        visible: !little && !full && !sliding && (!hidden || state.intro),
        lightInk: colors.lightInk,
        intro: state.intro,
      })
  }, [hidden, mac, full, little, state.intro, sliding, colors.lightInk])
  const previousSpace = useRef(space.id)
  const gradient = colors.style['--gradient']
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const last = el.dataset.fill
    el.dataset.fill = gradient
    const different = space.id !== previousSpace.current
    previousSpace.current = space.id
    if (
      !different ||
      !state.data.settings.animations ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    if (last && last !== gradient && !el.hasAttribute('data-finished-swipe')) {
      const layer = document.createElement('div')
      layer.className = 'theme-transition'
      layer.style.background = last
      el.appendChild(layer)
      const animation = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 340,
        easing: 'ease-out',
      })
      animation.onfinish = () => layer.remove()
    }
  }, [space.id, gradient])
  const sidebar = (
    <Sidebar
      movingLights={sliding}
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
      style={
        {
          ...colors.style,
          '--edge-spring': spring,
          '--system-accent': state.accent,
          '--page-canvas': appearanceDark ? '#000' : '#fff',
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
          {!primary && colors.dark && !little && !drafting && (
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
              className="swipe-color draft-shade"
              style={{
                background: themeValues(space.theme, appearanceDark, environment).style['--gradient'],
              }}
            />
          )}
          {destination && (
            <div
              aria-hidden
              className="swipe-color"
              style={{ background: destination.style['--gradient'] }}
            />
          )}
          <Panes />
          {state.extensionPanel?.profileId === profile.id && !player && !showingLibrary && !drafting && (
            <ExtensionPanel key={state.extensionPanel.key} heading={state.extensionPanel} />
          )}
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
