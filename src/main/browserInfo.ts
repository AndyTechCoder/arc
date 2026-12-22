import { app, session } from 'electron'
import { sep } from 'node:path'
import type { BrowserInfo } from '../shared/bridge'
import { buildVersion, installedBuild } from './updates'
import { partition, type WindowContext } from './windows'

export function browserAgent(agent: string) {
  return agent.replace(/\s(?:arc-rebuilt|ArcRebuilt|Electron)\/\S+/gi, '')
}

function abbreviate(path: string) {
  const home = app.getPath('home')
  return path.startsWith(home + sep) ? '~' + path.slice(home.length) : path
}

export function browserInfo(ctx: WindowContext): BrowserInfo {
  const mac = process.platform === 'darwin'
  const system = mac ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux'
  const x64 = mac && app.runningUnderARM64Translation ? 'x86_64 translated' : 'x86_64'
  const data = ctx.store.data
  const space = data.spaces.find((s) => s.id === ctx.state.spaceId)
  const regular = ctx.options.mode === 'browser' && ctx.store === ctx.shared
  // No arbitrary paths, launch arguments or environment values. Resolve
  // the current partition in main and never initialize sites or extensions.
  const current =
    regular && space && data.profiles.some((p) => p.id === space.profileId)
      ? session.fromPartition(partition(space.profileId, false))
      : undefined
  const storage = current?.getStoragePath()
  return {
    version: buildVersion(),
    architecture: process.arch === 'x64' ? x64 : process.arch,
    revision: installedBuild.commit,
    system: system + ' ' + process.getSystemVersion(),
    engine: process.versions.chrome,
    electron: process.versions.electron,
    javascript: 'V8 ' + process.versions.v8,
    userAgent: browserAgent(current?.getUserAgent() ?? app.userAgentFallback),
    executable: abbreviate(app.getPath('exe')),
    profilePath: storage ? abbreviate(storage) : undefined,
  }
}
