// Diagnostic captures for a fresh macOS CI login only. The ID is selected by
// the PID check in window-check.swift and must never default to the desktop.
import { spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdirSync } from 'node:fs'

const [id, kind, phase] = process.argv.slice(2)
const follow = phase === 'continue'
if (
  process.platform !== 'darwin' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  !/^[1-9]\d*$/.test(id) ||
  !['reference', 'packaged'].includes(kind)
)
  throw Error('Missing CI window')
const directory = 'test-results/' + kind + '-timing'
mkdirSync(directory, { recursive: true })
const start = performance.now()
const samples = follow
  ? // A cold reference launch can take several seconds to initialize
    // the gallery. Keep the settled PNG outside the transition.
    [0, 145, 290, 435, 580, 725, 890, 1100, 1400, 1800, 2250, 2700, 3400, 4200, 5400, 7000, 9000]
  : [
      ...Array.from({ length: 53 }, (_, i) => i * 160),
      9000,
      9500,
      10000,
      11000,
      12000,
      13500,
      15000,
      17500,
      20000,
      22400,
      25000,
    ]
for (const target of samples) {
  const wait = target - (performance.now() - start)
  if (wait > 0) await delay(wait)
  if (wait < -150) continue
  const elapsed = Math.round(performance.now() - start)
  const name = directory + (follow ? '/continue-' : '/') + String(elapsed).padStart(5, '0') + '.jpg'
  const { status } = spawnSync('screencapture', ['-x', '-o', '-l', id, '-t', 'jpg', name], {
    stdio: 'inherit',
  })
  if (status !== 0 || performance.now() - start > 26000) break
}
