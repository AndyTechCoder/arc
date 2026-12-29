import { WebContentsView, type Session } from 'electron'

// Quota belongs to the storage partition. Use a short-lived target in that
// partition, never the user's page (which may be closed or under inspection).
// This view has no opener, preload or URL and is never added to a window.
async function quota(session: Session, origin: string): Promise<number | undefined> {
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
  try {
    debuggerClient.attach()
    const { usage } = await Promise.race([
      debuggerClient.sendCommand('Storage.getUsageAndQuota', { origin }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Storage query timed out')), 3000)
      }),
    ])
    return Number.isSafeInteger(usage) && usage >= 0 ? usage : undefined
  } finally {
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
    quota(session, site.origin).catch(() => undefined),
  ])
  const cookies = stored.filter((c) => c.domain?.replace(/^\./, '') === site.hostname).length
  return { cookies, bytes }
}
