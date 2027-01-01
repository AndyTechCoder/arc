import { ipcRenderer } from 'electron'
import {
  enforceTime,
  scrub,
  scrubFactor,
  validVideoAction,
  type PictureInput,
  type VideoPanel,
  type VideoAction,
} from '../shared/picture'
const send = (input: PictureInput) => ipcRenderer.send('arc:picture-input', input)

function clock(seconds: number) {
  const count = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(count / 60)
  const s = (count % 60).toString().padStart(2, '0')
  return minutes < 60
    ? minutes + ':' + s
    : Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0') + ':' + s
}
function edge(x: number, y: number) {
  const horizontal = x < 6 ? 'w' : x > innerWidth - 6 ? 'e' : ''
  const vertical = y < 6 ? 'n' : y > innerHeight - 6 ? 's' : ''
  return vertical + horizontal
}

window.addEventListener('DOMContentLoaded', () => {
  const site = document.querySelector<HTMLElement>('#site')!
  const toggle = document.querySelector<HTMLButtonElement>('#toggle')!
  const slider = document.querySelector<HTMLElement>('#seek')!
  const line = document.querySelector<HTMLElement>('#track i')!
  const output = document.querySelector('output')!
  let state: VideoPanel | undefined
  const updateLabel = () => {
    if (!state) return
    // Preserve the registrable end of a long address. Small windows can
    // drop a leading www. without losing the site name.
    site.textContent = state.site
    if (site.scrollWidth > site.clientWidth && state.site.startsWith('www.'))
      site.textContent = state.site.slice(4)
  }
  window.addEventListener('resize', updateLabel)
  let at = performance.now()
  let frame = 0
  let start:
    { x: number; y: number; edge: string; id: number; delta?: { x: number; y: number } } | undefined
  let grip:
    | {
        id: number
        x: number
        last: number
        y: number
        time: number
        absolute: number
        resume: boolean
        moved: boolean
      }
    | undefined
  const playhead = () =>
    state
      ? enforceTime(
          state.time + (state.paused ? 0 : (state.rate * (performance.now() - at)) / 1000),
          state.duration,
        )
      : 0
  const refresh = () => {
    cancelAnimationFrame(frame)
    if (!state || slider.hidden) return
    const time = grip?.time ?? playhead()
    line.style.width = String((100 * time) / state.duration) + '%'
    slider.setAttribute('aria-valuenow', String(Math.round(time * 10) / 10))
    slider.setAttribute('aria-valuetext', clock(time) + ' of ' + clock(state.duration))
    if (
      !grip &&
      !state.paused &&
      !document.hidden &&
      document.body.matches(':hover,:has(:focus-visible)')
    )
      frame = requestAnimationFrame(refresh)
  }
  let readyBench=false
  window.addEventListener('load',async()=>{
    try {
      const info=await process.getProcessMemoryInfo()
      document.body.dataset.cost=JSON.stringify(info)
    } catch (error) {
      document.body.dataset.cost=String(error)
    }
  })
  ipcRenderer.on('arc:picture-state', (_, value: VideoPanel) => {
    if (!readyBench) {
      readyBench = true
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        ipcRenderer.send('bench:ready')
        document.body.dataset.bench = 'paint'
      }))
    }
    state = value
    document.body.classList.toggle('native-origin', !!state.chromiumOrigin)
    at = performance.now()
    if (site.title !== state.site) {
      updateLabel()
      site.title = state.site
    }
    document.body.classList.toggle('paused', state.paused)
    toggle.title = state.paused ? 'Play' : 'Pause'
    toggle.setAttribute('aria-label', toggle.title)
    slider.hidden = state.duration <= 0
    slider.setAttribute('aria-valuemax', String(state.duration))
    for (const el of document.querySelectorAll<HTMLButtonElement>('.skip')) el.disabled = slider.hidden
    refresh()
  })
  for (const button of document.querySelectorAll('button'))
    button.addEventListener('click', () => {
      const action = button.dataset.action
      if (validVideoAction(action)) send(action)
    })
  // A newly attached NSPanel can focus the first DOM button without a
  // keyboard gesture. Reveal the focus ring when the user takes control.
  document.addEventListener('pointerdown', () => document.body.classList.remove('keyboard'), true)
  window.addEventListener(
    'wheel',
    (event) => {
      if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      event.preventDefault()
      if (start || grip || !event.deltaY || !innerWidth || !innerHeight) return
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? innerHeight
            : 1
      send({
        gesture: 'zoom',
        anchor: { x: event.clientX / innerWidth, y: event.clientY / innerHeight },
        pixels: event.deltaY * unit,
      })
    },
    { passive: false },
  )

  document.addEventListener('keydown', (event) => {
    document.body.classList.add('keyboard')
    if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return
    if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) return
    const action: VideoAction | undefined =
      event.key === ' '
        ? 'toggle'
        : event.key === 'ArrowLeft'
          ? 'earlier'
          : event.key === 'ArrowRight'
            ? 'later'
            : event.key === 'Escape'
              ? 'minimize'
              : event.key === 'Home'
                ? { seek: 0 }
                : event.key === 'End' && state
                  ? { seek: state.duration }
                  : undefined
    if (!action) return
    event.preventDefault()
    if (!event.repeat || action === 'earlier' || action === 'later') send(action)
  })
  document.addEventListener('dblclick', (event) => {
    if (
      event.button === 0 &&
      event.target instanceof Element &&
      !event.target.closest('button,#seek') &&
      !edge(event.clientX, event.clientY)
    )
      send('back')
  })
  document.body.addEventListener('pointerenter', refresh)
  document.addEventListener('pointerdown', (event) => {
    if (
      event.button !== 0 ||
      start ||
      grip ||
      !(event.target instanceof Element) ||
      event.target.closest('button')
    )
      return
    event.preventDefault()
    const { screenX: x, screenY: y, pointerId: id } = event
    document.body.setPointerCapture(id)
    document.body.classList.add('held')
    if (event.target.closest('#seek') && state && state.duration > 0) {
      const track = slider.getBoundingClientRect()
      const absolute = enforceTime(
        (state.duration * (event.clientX - track.left)) / track.width,
        state.duration,
      )
      grip = { id, x, last: x, y, time: playhead(), resume: !state.paused, moved: false, absolute }
      if (grip.resume) send('pause')
      document.body.classList.add('seeking')
      output.hidden = false
      output.textContent = clock(absolute)
    } else {
      start = { x, y, id, edge: edge(event.clientX, event.clientY) }
    }
  })
  const movement = (event: PointerEvent, final = false) => {
    if (!start || start.id !== event.pointerId) return
    // Cancellation and capture loss may carry a synthetic (0, 0). Finish
    // the native drag at its last sampled displacement without inventing
    // movement for a click that never crossed the drag threshold.
    if (event.type === 'pointermove' || event.type === 'pointerup') {
      const delta = { x: event.screenX - start.x, y: event.screenY - start.y }
      if (start.delta || Math.hypot(delta.x, delta.y) >= 2) start.delta = delta
    }
    if (!start.delta) return
    send({ gesture: start.edge ? 'resize' : 'move', delta: start.delta, edge: start.edge, final })
  }
  document.addEventListener('pointermove', (event) => {
    const { screenX: x, screenY: y, pointerId: id } = event
    if (grip && state && grip.id === id) {
      if (Math.hypot(x - grip.x, y - grip.y) >= 2) grip.moved = true
      if (!grip.moved) return
      grip.time = scrub(grip.time, state.duration, slider.clientWidth, x - grip.last, y - grip.y)
      grip.last = x
      const speed = scrubFactor(y - grip.y)
      output.textContent = clock(grip.time) + (speed < 1 ? '  ·  1/' + 1 / speed + '×' : '')
      send({ seek: grip.time })
      refresh()
    } else if (start) movement(event)
    else {
      const cursor =
        event.target instanceof Element && event.target.closest('#seek')
          ? ''
          : edge(event.clientX, event.clientY)
      document.body.style.cursor = cursor ? cursor + '-resize' : ''
    }
  })
  const release = (event: PointerEvent) => {
    if (grip && grip.id === event.pointerId) {
      const value = grip.moved ? grip.time : grip.absolute
      if (event.type === 'pointerup') {
        send({ seek: value })
        if (state) {
          state.time = value
          at = performance.now()
        }
      }
      if (grip.resume) send('play')
      grip = undefined
      output.hidden = true
      document.body.classList.remove('seeking')
      refresh()
    } else if (start && start.id === event.pointerId) {
      movement(event, true)
      start = undefined
    } else return
    document.body.classList.remove('held')
    if (document.body.hasPointerCapture(event.pointerId))
      document.body.releasePointerCapture(event.pointerId)
  }
  document.addEventListener('pointerup', release)
  document.addEventListener('pointercancel', release)
  document.addEventListener('lostpointercapture', release)
})
