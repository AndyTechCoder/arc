import type { Profile, Page } from './types'
import { defaultZoom, zoomForPage } from './pageZoom'

// Scoped to a live WebContents, never a Page in the saved sidebar.
export interface TabZoom {
  mode: 'isolated' | 'manual' | 'disabled'
  factor: number
  owner: string
}

export type ZoomMode = 'default' | TabZoom['mode']

export function readZoomMode(settings: unknown): ZoomMode {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings))
    throw Error('Expected zoom settings.')
  const { mode, scope } = settings as Record<string, unknown>
  if (mode !== undefined && mode !== 'automatic' && mode !== 'manual' && mode !== 'disabled')
    throw Error('Invalid zoom mode.')
  if (scope !== undefined && scope !== 'per-origin' && scope !== 'per-tab')
    throw Error('Invalid zoom scope.')
  if (mode === 'manual' || mode === 'disabled') {
    if (scope === 'per-origin') throw Error('Per-origin zoom requires automatic mode.')
    return mode
  }
  return scope === 'per-tab' ? 'isolated' : 'default'
}

export function zoomSettings(defaultZoomFactor = 1, local?: TabZoom) {
  return {
    mode: !local || local.mode === 'isolated' ? 'automatic' : local.mode,
    scope: local ? 'per-tab' : 'per-origin',
    defaultZoomFactor,
  } as const
}

// Manual zoom reports the requested factor to the extension, which
// supplies the magnification itself. Disabled zoom only reports the base.
export function requestedZoom(
  local: TabZoom | undefined,
  profile: Profile | undefined,
  page: Page | undefined,
  boost?: Parameters<typeof zoomForPage>[2],
) {
  if (local?.mode === 'disabled') return defaultZoom(profile)
  return local?.factor ?? zoomForPage(profile, page, boost)
}

export function displayedZoom(local: TabZoom | undefined, requested: number, base: number) {
  return local && local.mode !== 'isolated' ? base : requested
}
