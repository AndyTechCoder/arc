import { WebContentsView, type Session } from 'electron'
import { measuredSites, quotaOrigins, type SiteCounts } from '../shared/siteInventory'
import { webURL } from '../shared/webURL'

// Quota belongs to the storage partition. Use a short-lived target in that
// partition, never the user's page (which may be closed or under inspection).
// This view has no opener, preload or URL and is never added to a window.
async function readQuota(
  session: Session,
  origins: string[],
  measured: Map<string, number>,
  deadline: number,
) {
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
    async function read() {
      while (!closed && next < origins.length && performance.now() < deadline) {
        const origin = origins[next++]
        try {
          const { usage } = await debuggerClient.sendCommand('Storage.getUsageAndQuota', { origin })
          if (!closed && Number.isSafeInteger(usage) && usage >= 0) measured.set(origin, usage)
        } catch {
          if (closed || target.isDestroyed() || !debuggerClient.isAttached()) return
        }
      }
    }
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(origins.length, 8) }, read)),
      new Promise<void>((done) => {
        timer = setTimeout(done, Math.max(0, deadline - performance.now()))
      }),
    ])
  } finally {
    closed = true
    clearTimeout(timer)
    // Keep the unattached owner alive until all of its requests finish.
    if (!view.webContents.isDestroyed()) {
      if (debuggerClient.isAttached()) debuggerClient.detach()
      view.webContents.close({ waitForBeforeUnload: false })
    }
  }
}

async function quota(session: Session, origins: string[]) {
  const measured = new Map<string, number>()
  // A transient target can detach during a batch. Keep completed results,
  // including zero, and give the rest one fresh target within the original
  // deadline. Neither the number of workers nor the time budget doubles.
  const deadline = performance.now() + 3000
  let pending = origins
  for (let pass = 0; pass < 2 && pending.length && performance.now() < deadline; pass++) {
    await readQuota(session, pending, measured, deadline).catch(() => {})
    pending = pending.filter((origin) => !measured.has(origin))
  }
  return measured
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
  const origins = quotaOrigins(activity, saved, cookies)
  const measured = await quota(session, origins).catch(() => new Map<string, number>())
  return measuredSites(activity, saved, cookies, measured, measured.size !== origins.length)
}
