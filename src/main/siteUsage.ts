import { WebContentsView, type Session } from 'electron'
import { measuredSites, type SiteCounts } from '../shared/siteInventory'
import { webURL } from '../shared/webURL'

// Quota belongs to the storage partition. Use a short-lived target in that
// partition, never the user's page (which may be closed or under inspection).
// This view has no opener, preload or URL and is never added to a window.
async function quota(session: Session, origins: string[]) {
  const measured = new Map<string, number>()
  if (!origins.length) return measured
  const view = new WebContentsView({
    webPreferences: {
      session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
    },
  })
  const target = view.webContents
  const debuggerClient = target.debugger
  let timer: NodeJS.Timeout | undefined
  let closed = false
  try {
    debuggerClient.attach()
    let next = 0
    // A long list uses one isolated target, at most eight outstanding
    // requests and a single deadline. Missing measurements stay unknown.
    async function read() {
      while (!closed && next < origins.length) {
        const origin = origins[next++]
        try {
          const { usage } = await debuggerClient.sendCommand('Storage.getUsageAndQuota', { origin })
          if (!closed && Number.isSafeInteger(usage) && usage >= 0) measured.set(origin, usage)
        } catch {
          if (target.isDestroyed() || !debuggerClient.isAttached()) return
        }
      }
    }
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(origins.length, 8) }, read)),
      new Promise<void>((done) => {
        timer = setTimeout(done, 3000)
      }),
    ])
    return measured
  } finally {
    closed = true
    clearTimeout(timer)
    if (!target.isDestroyed()) {
      if (debuggerClient.isAttached()) debuggerClient.detach()
      target.close({ waitForBeforeUnload: false })
    }
  }
}

export async function siteUsage(session: Session, site: URL) {
  // If quota storage is unavailable, still show the cookie count. Keep
  // names and contents entirely within the main process.
  const [stored, bytes] = await Promise.all([
    session.cookies.get({ domain: site.hostname }),
    quota(session, [site.origin]).then(
      (values) => values.get(site.origin),
      () => undefined,
    ),
  ])
  const cookies = stored.filter((c) => c.domain?.replace(/^\./, '') === site.hostname).length
  return { cookies, bytes }
}

export async function cookieCounts(session: Session): Promise<SiteCounts> {
  const counts = new Map<string, number>()
  for (const cookie of await session.cookies.get({})) {
    const domain = cookie.domain?.replace(/^\./, '')
    if (domain && webURL('https://' + domain)?.hostname === domain)
      counts.set(domain, (counts.get(domain) ?? 0) + 1)
  }
  return Array.from(counts, ([domain, count]) => ({ domain, count }))
}

export async function siteInventory(
  session: Session,
  activity: Map<string, number>,
  preferences: string[],
) {
  const saved = preferences.filter((origin) => webURL(origin)?.origin === origin)
  // Electron cannot enumerate quota origins. Start with known settings
  // and recent visits. No cookies are read by a page or sent over IPC.
  const cookies = await cookieCounts(session)
  const origins = new Set([...activity.keys(), ...saved])
  const measured = await quota(session, [...origins].slice(0, 256)).catch(
    () => new Map<string, number>(),
  )
  return measuredSites(activity, saved, cookies, measured, measured.size !== origins.size)
}
