import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { libraryWidth } from '../shared/paging'
import { usePaging } from './sidebar/paging'
import { themeValues } from '../shared/themes'
import { current, request, update, useUI } from './store'
import { Sidebar, DragPreview } from './sidebar/Sidebar'
import { LittleToolbar } from './browser/Toolbar'
import { Panes } from './browser/Panes'
import { DownloadFlights } from './sidebar/Downloads'
import { Tooltips } from './common/Tooltips'
import { Overlays } from './Overlays'
import { Library } from './library/Library'
import { Intro } from './setup/Intro'
import { useLiveFolders } from './spaces/GitHubFolder'
import { Settings } from './settings/Settings'

export function App() {
  useLiveFolders()
  const state = useUI()
  const { root, stage } = usePaging()
  const librarySlide = stage?.kind === 'library' ? stage : undefined
  const libraryPage = state.library ?? librarySlide?.section
  useLayoutEffect(() => {
    let handle = requestAnimationFrame(() => {
      handle = requestAnimationFrame(() => {
        void request('firstPaint', undefined)
      })
    })
    return () => cancelAnimationFrame(handle)
  }, [])
  const { space, page } = current(state)
  const natural = state.data.settings.appearance
  const theme = state.themePreview ?? space.theme
  const appearanceDark = natural === 'auto' ? state.dark : natural === 'dark'
  const environment = { systemDark: state.dark, focused: state.focused }
  const colors = themeValues(theme, appearanceDark, environment)
  const target = stage?.kind === 'space' ? state.data.spaces.find((sp) => sp.id === stage.id) : undefined
  const destination = target && themeValues(target.theme, appearanceDark, environment)
  const little = state.options.mode === 'little'
  const settings = state.options.mode === 'settings'
  const drafting = state.panel?.kind === 'newSpace'
  const showingLibrary = !!state.library
  const hidden = state.layout.sidebarHidden && !little && !settings && !drafting && !showingLibrary
  const mac = state.platform === 'darwin'
  const edge = state.edge && hidden
  const timer = useRef(0)
  useEffect(() => {
    if (!edge) return
    const leave = (e: PointerEvent) => {
      if (e.clientX <= Math.min(state.layout.sidebarWidth, innerWidth / 2) + 10) return
      update((s) => {
        if (!s.editing && !s.drag && !s.panel && !document.querySelector('.dragging-space'))
          s.edge = false
      })
    }
    window.addEventListener('pointermove', leave)
    return () => window.removeEventListener('pointermove', leave)
  }, [edge, state.layout.sidebarWidth])
  useEffect(() => () => clearTimeout(timer.current), [hidden])
  const shield =
    !!state.panel &&
    !['folder', 'pull', 'recentPages', 'boost', 'bar', 'switcher'].includes(state.panel.kind)
  useLayoutEffect(() => {
    void request('shieldPages', shield)
  }, [shield])
  const classes = [
    shield ? 'shield-pages' : '',
    'app',
    drafting ? 'drafting' : '',
    showingLibrary ? 'with-library' : '',
    state.layout.sidebarHidden && (libraryPage || showingLibrary) ? 'library-from-hidden' : '',
    librarySlide ? 'library-sliding' : '',
    stage?.kind === 'space' || stage?.kind === 'end' ? 'space-sliding' : '',
    mac ? 'mac' : '',
    (settings ? state.dark : colors.dark) ? 'dark' : '',
    colors.lightInk ? 'light-ink' : '',
    !state.data.settings.animations ? 'reduce-motion' : '',
    hidden ? 'sidebar-hidden' : '',
    edge ? 'edge' : '',
    state.focused ? '' : 'inactive',
    little ? 'little' : '',
    state.options.mode === 'blank' ? 'standalone' : '',
    settings ? 'settings' : '',
    state.panel?.kind === 'bar' ? 'bar-open' : '',
  ].join(' ')
  useEffect(() => {
    const label = settings ? 'Arc Settings' : little ? 'Little Arc' : (page?.title ?? 'Arc Rebuilt')
    void request('setTitle', label)
  }, [page?.title, little, settings])
  useEffect(() => {
    if (mac)
      void request('trafficLights', {
        visible: !state.mediaFullscreen && (!hidden || edge || state.intro),
        floating: edge,
        intro: state.intro,
      })
  }, [hidden, edge, mac, state.mediaFullscreen, state.intro])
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
  return (
    <div
      ref={root}
      className={classes}
      style={
        {
          ...colors.style,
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
          {little ? (
            <LittleToolbar />
          ) : (
            !drafting &&
            (!showingLibrary || !!librarySlide) && (
              <Sidebar journey={stage?.kind === 'space' || stage?.kind === 'end' ? stage : undefined} />
            )
          )}
          {libraryPage && <Library section={libraryPage} />}
          {destination && (
            <div
              aria-hidden
              className="swipe-color"
              style={{ background: destination.style['--gradient'] }}
            />
          )}
          <Panes />
          {hidden && !edge && (
            <div
              className="edge-sensor"
              onMouseEnter={() => {
                timer.current = window.setTimeout(
                  () =>
                    update((s) => {
                      if (
                        s.focused &&
                        !s.panel &&
                        !s.drag &&
                        !document.body.classList.contains('resizing-sidebar')
                      )
                        s.edge = true
                    }),
                  142,
                )
              }}
              onMouseLeave={() => clearTimeout(timer.current)}
            />
          )}
          <DragPreview />
          <DownloadFlights />
        </>
      )}
      <Overlays navigating={!!stage} />
      <Tooltips />
    </div>
  )
}
