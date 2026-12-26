import type { Desktop } from './browser'
import { strToU8 } from 'fflate'

// The signed local packages log only their own lifecycle events. Watching
// Chromium's worker console avoids waking a disabled add-on for inspection.
export const reportWorker = strToU8(
  [
    'const report=name=>console.log("Clock event "+chrome.runtime.id+" "+name)',
    'chrome.runtime.onInstalled.addListener(info=>report(info.reason+(info.previousVersion?" "+info.previousVersion:"")))',
    'chrome.runtime.onStartup.addListener(()=>report("startup"))',
  ].join('\n'),
)

type Reports = typeof globalThis & { workerReports: string[] }
export async function watchWorkers(d: Desktop, profileId: string) {
  await d.app.evaluate(({ session }, profile) => {
    const reports: string[] = []
    ;(globalThis as Reports).workerReports = reports
    session
      .fromPartition('persist:arc-' + profile)
      .serviceWorkers.on('console-message', (_event, details) => {
        if (details.message.startsWith('Clock event ')) reports.push(details.message.slice(12))
      })
  }, profileId)
  return () => d.app.evaluate(() => (globalThis as Reports).workerReports)
}
