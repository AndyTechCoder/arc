export interface LoadVersion {
  version: string
  chromium: string
}

export type LoadAction = 'startup' | 'install' | 'enable' | 'reload' | 'update'
export type InstallDetails =
  { reason: 'install' | 'chrome_update' } | { reason: 'update'; previousVersion: string }

export interface LoadEvents {
  startup: boolean
  installed?: InstallDetails
}

// An existing installation from an older browser build can be unknown to
// this index. A missing entry alone is never evidence of a fresh install.
export function loadEvents(action: LoadAction, now: LoadVersion, prior?: LoadVersion): LoadEvents {
  const result: LoadEvents = { startup: action === 'startup' }
  if (action === 'install') result.installed = { reason: 'install' }
  else if (prior && (action === 'update' || action === 'reload' || prior.version !== now.version))
    result.installed = { reason: 'update', previousVersion: prior.version }
  else if (result.startup && prior && prior.chromium !== now.chromium)
    result.installed = { reason: 'chrome_update' }
  return result
}
