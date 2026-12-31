import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test(
  'the CI transport fallback refuses other mirrors and never caches an incomplete Electron archive',
  {
    skip: process.platform !== 'darwin' && process.platform !== 'linux',
  },
  (t) => {
    const root = mkdtempSync(join(tmpdir(), 'arc-electron-check-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    // Keep the entire check offline, even if a future change accepts the mirror.
    writeFileSync(
      join(root, 'curl'),
      `#!/bin/sh
set -eu
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--output" ]; then
    printf "Incomplete test archive" > "$2"
    exit 0
  fi
  shift
done
exit 1
`,
      { mode: 0o700 },
    )
    const run = (mirror?: string) =>
      spawnSync(process.execPath, ['scripts/cache-electron.mjs'], {
        env: {
          PATH: root,
          TMPDIR: root,
          HOME: root,
          electron_config_cache: join(root, 'cache'),
          ELECTRON_MIRROR: mirror,
        },
        timeout: 20000,
        encoding: 'utf8',
      })
    const other = run('https://example.invalid/')
    assert.equal(other.status, 1, other.stderr)
    assert.match(other.stderr, /Expected the official Electron release URL/)
    const incomplete = run()
    assert.equal(incomplete.status, 1, incomplete.stderr)
    assert.match(incomplete.stderr, /ChecksumMismatchError/)
    assert.equal(
      readdirSync(root, { recursive: true }).some((name) => String(name).endsWith('.zip')),
      false,
    )
  },
)
