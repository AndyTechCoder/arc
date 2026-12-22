import { test, expect, fixtureArgs } from './browser'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('Chromium detects a blocked tab and releases the unresponsive sheet on recovery', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  const executable = d.app.process().spawnfile
  await d.shutdown()
  let waiting: ServerResponse | undefined
  const server = createServer((request, response) => {
    if (request.url === '/hold') {
      waiting = response
      // Even if Chromium fails to report the stall, release this document.
      const watch = setTimeout(() => response.end('Timed out'), 41000)
      response.once('close', () => clearTimeout(watch))
    } else {
      response.setHeader('content-type', 'text/html')
      response.end('<title>Waiting for response</title><input id="field" value="keep me">')
    }
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/'
    const data = createWorkspace()
    data.onboarded = true
    data.settings.devLocalhost = false
    openTab(data, url, { spaceId: data.lastSpaceId, zone: 'today' })
    await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
    const run = promisify(execFile)(executable, fixtureArgs('tests/e2e/stalledBrowser.cjs'), {
      env: { ...process.env, ARC_TEST_PROFILE: d.profile, ARC_FIXTURE_URL: url },
      killSignal: 'SIGKILL',
      timeout: 65000,
    })
    let output = ''
    run.child.stdout?.on('data', (chunk) => {
      output += chunk
      if (output.includes('ARC-RESUME') && waiting && !waiting.writableEnded) waiting.end('Done')
    })
    const { stdout } = await run
    const result = JSON.parse(stdout.split('ARC-RECOVERED ').at(-1)!.split('\n')[0])
    expect(waiting?.writableEnded).toBe(true)
    expect(result).toMatchObject({
      title: 'Page Unresponsive',
      events: ['stalled', 'recovered'],
      value: 'keep me',
    })
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
