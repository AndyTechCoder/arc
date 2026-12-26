import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test(
  'Mac trackpad travel uses two-finger motion, natural scrolling and cumulative vertical cancellation',
  { skip: process.platform !== 'darwin' && process.platform !== 'linux' },
  (t) => {
    const temp = mkdtempSync(join(tmpdir(), 'arc-touch-'))
    t.after(() => rmSync(temp, { recursive: true, force: true }))
    const target = join(temp, 'measure')
    execFileSync('cc', ['-std=c11', '-Wall', '-Werror', 'tests/mac/historyTouch.c', '-o', target, '-lm'])
    execFileSync(target)
  },
)
