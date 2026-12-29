import { app } from 'electron'
import { join } from 'node:path'
import { atomicWrite } from './atomic'
import { readLaunchFlag } from './launchFlag'
import { windows, send, type WindowContext } from './windows'
import type { GraphicsControls } from '../shared/bridge'

let file: string
let state: GraphicsControls

export function startGraphics(home: string) {
  file = join(home, 'Graphics acceleration')
  const managed = app.commandLine.hasSwitch('disable-gpu')
  const enabled = !managed && readLaunchFlag(file, { initial: true, invalid: false })
  // Calling disableHardwareAcceleration after ready has no effect. Leave
  // Chromium's own device checks and blocklist intact when allowed.
  if (!enabled && !managed) app.disableHardwareAcceleration()
  state = { enabled, active: enabled, managed }
}

export function graphicsControls(ctx: WindowContext, value?: boolean) {
  if (ctx.options.mode !== 'browser')
    throw Error('Use a regular browser window to manage graphics acceleration.')
  if (value === undefined) return state
  if (typeof value !== 'boolean' || state.managed)
    throw Error('Browser launch options control graphics acceleration.')
  if (value === state.enabled) return state
  try {
    atomicWrite(file, value ? '1' : '0')
  } catch {
    throw Error('Couldn’t save the graphics preference.')
  }
  state = { ...state, enabled: value }
  for (const win of windows.values())
    if (win.options.mode === 'browser') send(win, 'graphicsControlsChanged', state)
  return state
}
