import type { Desktop } from './browser'
import { desktopFeed } from '../../src/shared/updates'

// An available, unexpired build. This feed is entirely local to this Electron instance.
export async function offerBuild(d: Desktop) {
  await d.app.evaluate((_electron, url) => {
    const real = globalThis.fetch
    let count = 0
    Object.assign(globalThis, { updateChecks: count })
    globalThis.fetch = async (input, init) => {
      if (String(input).endsWith('/runs/88888888/artifacts?per_page=100'))
        return Response.json({ artifacts: [] })
      if (input !== url) return real(input, init)
      Object.assign(globalThis, { updateChecks: ++count })
      if (init?.credentials !== 'omit' || init.redirect !== 'error') throw Error('Unexpected request')
      return Response.json({
        workflow_runs: [
          {
            id: 88888888,
            run_number: 888888,
            head_sha: 'f'.repeat(40),
            head_branch: 'main',
            event: 'push',
            status: 'completed',
            conclusion: 'success',
            created_at: new Date().toISOString(),
          },
        ],
      })
    }
  }, desktopFeed)
  return () => d.app.evaluate(() => Reflect.get(globalThis, 'updateChecks'))
}
