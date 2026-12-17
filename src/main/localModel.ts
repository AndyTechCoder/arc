import { execFile } from 'node:child_process'
import { arch, platform } from 'node:process'
import { join } from 'node:path'
import type { WindowContext } from './windows'
import { locate, tabById } from '../shared/workspace'
import { pinInput, pinNames } from '../shared/tidy'

import { assignments, looseToday, tidyMinimum } from '../shared/todayGroups'

type Task = 'pin' | 'topics' | 'filename' | 'preview' | 'searches'
type Output = Record<string, unknown>
let queue = Promise.resolve()
let pending = 0
let retryAt = 0

// The signed helper takes a JSON object via stdin, which keeps page
// information out of process arguments. Never connect to an AI endpoint.
function runTask(task: Task, input: string) {
  return new Promise<Output | undefined>((resolve) => {
    if (Date.now() < retryAt) return resolve(undefined)
    const file = join(__dirname, 'local-model').replace('/app.asar/', '/app.asar.unpacked/')
    const process = execFile(
      file,
      [],
      { timeout: 12000, maxBuffer: 32_768, encoding: 'utf8' },
      (error, out) => {
        if (!error) {
          try {
            const obj: unknown = JSON.parse(out)
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              const value = obj as Output
              if (value.available === false) retryAt = Date.now() + 60_000
              return resolve(value)
            }
          } catch {
            /* Leave the untrusted response out of logs. */
          }
        } else retryAt = Date.now() + 60_000
        resolve(undefined)
      },
    )
    process.stdin?.on('error', () => {}).end(JSON.stringify({ task, input }))
  })
}

export function onDevice(task: Task, info: unknown, current = () => true): Promise<Output | undefined> {
  if (
    platform !== 'darwin' ||
    arch !== 'arm64' ||
    process.env.ARC_TEST_PROFILE ||
    Date.now() < retryAt ||
    pending > 6
  )
    return Promise.resolve(undefined)
  const input = JSON.stringify(info)
  if (!input || Buffer.byteLength(input) > 24_000) return Promise.resolve(undefined)
  const started = Date.now()
  pending++
  const request = queue
    .then(() => (current() && Date.now() - started < 12_000 ? runTask(task, input) : undefined))
    .catch(() => undefined)
  queue = request.then(() => {
    pending--
  })
  return request
}

export async function suggestPin(ctx: WindowContext, id: string) {
  const valid = () =>
    ctx.options.mode === 'browser' &&
    ctx.store.data.settings.tidyTitles &&
    !ctx.window.isDestroyed() &&
    locate(ctx.store.data, id)?.zone === 'pinned'
  if (!valid()) return
  const tab = tabById(ctx.store.data, id)
  if (!tab || tab.name || tab.pull || tab.pages.length !== 1 || !tab.pages[0].home) return
  const input = pinInput(tab.pages[0].home)
  if (!input) return
  return pinNames(input, await onDevice('pin', input, valid))
}

export async function suggestTopics(ctx: WindowContext, spaceId: string) {
  const valid = () =>
    ctx.options.mode === 'browser' && ctx.store.data.settings.tidyTabs && !ctx.window.isDestroyed()
  const data = ctx.store.data
  const space = data.spaces.find((s) => s.id === spaceId)
  if (!valid() || !space || space.today.length < tidyMinimum) return []
  const rows = looseToday(data, space)
  const model =
    rows.length && rows.length <= 40
      ? await onDevice(
          'topics',
          rows.map(({ title, host }) => ({ title: title.slice(0, 112), host })),
          valid,
        )
      : undefined
  return assignments(rows, model?.titles)
}
