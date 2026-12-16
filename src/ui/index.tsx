import { createRoot } from 'react-dom/client'
import { autoArchive, pageFor, findPage, HOUR } from '../shared/workspace'
import { navigateTo } from '../shared/urls'
import { App } from './App'
import { acceptPatch, current, get, init, request, toast, update } from './store'
import { execute, finishSwitcher, handleKey } from './browser/actions'
import { archiveLittle, moveSpace, closeTabs, focusTab, openURL, handleLink } from './browser/navigation'
import './base.css'
import './sidebar/sidebar.css'
import './browser/panes.css'
import './command/command.css'
import './setup/intro.css'
import './tools/documents.css'
import './spaces/spaces.css'
import './library/library.css'
import './settings/settings.css'
import './browser/toolbar.css'
import './tools/capture.css'
import './tools/boost.css'

function maintain() {
  const state = get()
  if (state.options.mode !== 'browser' || state.intro) return
  const protectedIds = new Set<string>()
  const { tab } = current()
  if (tab) protectedIds.add(tab.id)
  const now = Date.now()
  const limit = state.data.settings.sleepMinutes * 60_000
  for (const [id, runtime] of Object.entries(state.awake)) {
    const entry = findPage(state.data, id)
    if (entry && (runtime.audible || runtime.media?.playing || runtime.media?.pip))
      protectedIds.add(entry.tab.id)
  }
  update((s) => {
    autoArchive(s.data, now, protectedIds)
    if (!limit) return
    for (const id of Object.keys(s.awake)) {
      const item = findPage(s.data, id)
      if (!item || protectedIds.has(item.tab.id) || item.tab.lastActive > now - limit) continue
      delete s.awake[id]
    }
  })
}

async function start() {
  const boot = await request('bootstrap', undefined)
  init(boot)
  const on = window.arc.on
  on('patch', acceptPatch)
  on('command', (id) => {
    if (get().shortcutRecording) return
    if (get().intro && !['closeWindow', 'fullscreen', 'newWindow', 'settings', 'about'].includes(id))
      return
    execute(id)
  })
  on('link', handleLink)
  on('extensionTab', ({ url, profileId, active, key }) => {
    const s = get()
    const space =
      current(s).profile.id === profileId
        ? current(s).space
        : s.data.spaces.find((v) => v.profileId === profileId)
    if (!space) return
    const page = pageFor(url)
    openURL(url, { page, background: !active, destination: { zone: 'today', spaceId: space.id } })
    update((s) => {
      if (s.awake[page.id]) s.awake[page.id].ticket = key
    })
  })
  function matchGuest(id: number) {
    const state = get()
    const pageId = Object.keys(state.awake).find((p) => state.awake[p].guestId === id)
    return pageId ? findPage(state.data, pageId) : undefined
  }
  on('selectGuest', (id) => {
    const item = matchGuest(id)
    if (item && current().page?.id !== item.page.id) focusTab(item.tab.id, item.page.id)
  })
  on('closeGuest', (id) => {
    const item = matchGuest(id)
    if (item) closeTabs([item.tab.id])
  })
  on('permission', (p) =>
    update((s) => {
      s.permission = p
    }),
  )
  let downloadTimer = 0
  on('download', (d) => {
    update((s) => {
      const index = s.downloads.findIndex((v) => v.id === d.id)
      if (index === -1) s.downloads.unshift(d)
      else s.downloads[index] = d
      if (d.state === 'completed') s.downloadPopup = d.id
    })
    if (d.state === 'completed') {
      clearTimeout(downloadTimer)
      downloadTimer = window.setTimeout(
        () =>
          update((s) => {
            s.downloadPopup = undefined
          }),
        6800,
      )
    }
  })
  on('removeDownload', (id) =>
    update((s) => {
      s.downloads = s.downloads.filter((d) => d.id !== id)
    }),
  )
  on('shortcutRelease', finishSwitcher)
  on('context', (e) => {
    if (e.action === 'search' && e.selection) {
      const url = navigateTo(e.selection, current().profile)
      if (url) openURL(url)
    }
  })
  on('toast', (message) => toast(message))
  on('fullscreen', (value) =>
    update((s) => {
      s.fullscreen = value
    }),
  )
  on('appearance', (value) =>
    update((s) => {
      s.dark = value
    }),
  )
  on('focus', (value) =>
    update((s) => {
      s.focused = value
    }),
  )
  on('sidebarSwipe', (direction) => moveSpace(direction === 'left' ? 1 : -1, false))
  window.addEventListener('keydown', handleKey)
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Control' || e.key === 'Meta') finishSwitcher()
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (get().panel?.kind === 'bar' && !(e.target as Element).closest('.command'))
        update((s) => {
          s.panel = undefined
        })
    },
    true,
  )
  window.addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  window.addEventListener('drop', (e) => {
    e.preventDefault()
  })
  createRoot(document.getElementById('root')!).render(<App />)
  if (boot.options.url && boot.options.mode !== 'little')
    openURL(boot.options.url, {
      destination: { spaceId: boot.options.spaceId ?? get().spaceId, zone: 'today' },
    })
  if (boot.options.command) execute(boot.options.command)
  if (boot.recovered) toast('Recovered your sidebar from a previous save.')
  if (boot.options.mode === 'little') {
    const hours = boot.data.settings.littleArchiveHours
    if (hours > 0)
      window.setTimeout(() => {
        archiveLittle()
        void request('window', 'close')
      }, hours * HOUR)
  }
  if (boot.options.mode === 'browser') {
    maintain()
    setInterval(maintain, 60_000)
  }
}
void start().catch((e) => {
  console.error(e)
  document.getElementById('root')!.textContent = 'Arc could not open this profile. ' + String(e)
})
