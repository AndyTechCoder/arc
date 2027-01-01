import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { logDatabase } from './levelLog'

const formatterID = 'bcjindcccaagfpapjjmafapmmgkkhgoa'
export function addFormatter(
  root: string,
  directory: string,
  mode: unknown,
  row: Record<string, unknown> = {},
) {
  const profile = join(root, 'User Data', directory)
  mkdirSync(profile, { recursive: true })
  const extension = {
    from_webstore: true,
    location: 1,
    state: 1,
    manifest: { name: 'JSON Formatter', version: '0.9.4' },
    ...row,
  }
  writeFileSync(
    join(profile, 'Secure Preferences'),
    JSON.stringify({
      extensions: { settings: { [formatterID]: extension } },
    }),
  )
  const path = join(profile, 'Local Extension Settings', formatterID)
  const key = 'user_prefs_v3'
  logDatabase(path, [
    [key, Buffer.from(JSON.stringify({ themeOverride: 'force_light' }))],
    ['ignored', Buffer.from('unrelated formatter data')],
    [
      key,
      mode === undefined
        ? undefined
        : Buffer.from(JSON.stringify({ themeOverride: mode, other: 'only in the fixture' })),
    ],
  ])
  return path
}
