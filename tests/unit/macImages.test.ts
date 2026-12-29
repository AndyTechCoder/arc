import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test(
  'Mac images retry a busy detach on just one architecture and propagate other failures',
  { skip: process.platform === 'win32' },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'mac images-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const stub = (name: string, code: string) =>
      writeFileSync(join(dir, name), '#!/bin/bash\n' + code + '\n', { mode: 0o700 })
    stub('sleep', 'echo waiting "$1"')
    stub(
      'electron-builder',
      String.raw`set -eu
test "$*" = "--publish never --mac dmg $5"
echo building "$5"
if [ "$5" = "--arm64" ]; then exit 0; fi
if [ "$MODE" = signing ] || [ "$MODE" = different -a -e "$TMPDIR/different" ]; then
  echo "codesign: Resource busy" >&2
  exit 7
fi
if [ "$MODE" = first ] && [ -f "$TMPDIR/first" ]; then exit 0; fi
touch "$TMPDIR/$MODE"
echo "dmgbuild.core.DMGError: Unable to detach device cleanly: hdiutil: couldn't eject \"disk4\" - Resource busy" >&2
exit 9`,
    )
    function run(mode: string, status: number, attempts: string[]) {
      const result = spawnSync('bash', ['scripts/mac-images.sh'], {
        env: { ...process.env, PATH: dir + ':' + process.env.PATH, TMPDIR: dir, MODE: mode },
        encoding: 'utf8',
      })
      assert.equal(result.status, status, result.stderr + result.stdout)
      assert.deepEqual(
        result.stdout
          .trim()
          .split('\n')
          .filter((line) => /^(building|waiting) /.test(line)),
        ['building --arm64', 'building --x64', ...attempts],
      )
    }
    run('first', 0, ['waiting 5', 'building --x64'])
    run('always', 9, ['waiting 5', 'building --x64', 'waiting 15', 'building --x64'])
    run('signing', 7, [])
    run('different', 7, ['waiting 5', 'building --x64'])
  },
)
