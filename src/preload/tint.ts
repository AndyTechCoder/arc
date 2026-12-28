import { ipcRenderer } from 'electron'
import type { Tint } from '../shared/boost'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'
import { desktopScheme } from './canvasAppearance'
import { tintDocument } from './tintDocument'

// A constructed stylesheet belongs to exactly one Document. Never share
// page colors or rules across frames, even if they have the same origin.
const layers = new Map<Document, ReturnType<typeof tintDocument>>()
let palette: Tint | undefined
let frame = 0
let reconcile = false

function request(checkFrames: boolean) {
  if (!palette) return
  reconcile ||= checkFrames
  if (!frame) frame = requestAnimationFrame(draw)
}

function draw() {
  frame = 0
  if (!palette) return
  if (reconcile) {
    reconcile = false
    const owners = new Set(sameOriginDocuments())
    for (const [owner, layer] of layers) {
      if (!owners.has(owner) || !owner.defaultView) {
        layer.clear()
        layers.delete(owner)
      }
    }
    for (const owner of owners) {
      const view = owner.defaultView
      if (view && !layers.has(owner)) layers.set(owner, tintDocument(owner, view, request))
    }
  }
  for (const [owner, layer] of layers) {
    if (owner.defaultView) layer.draw(palette)
  }
}

function refresh() {
  for (const layer of layers.values()) layer.refresh()
}

desktopScheme.addEventListener('change', refresh)
// insertCSS and webFrame styles don't create a DOM mutation.
ipcRenderer.on('site-palette', refresh)
ipcRenderer.on('boost-style-applied', refresh)
ipcRenderer.on('tint', (_event, value: Tint | undefined) => {
  palette = value
  if (value) return request(!layers.size)
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  reconcile = false
  for (const layer of layers.values()) layer.clear()
  layers.clear()
})
