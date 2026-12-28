import type { Page } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desktop } from './browser'
import { focusNativeWindow } from './nativeMenu'

function control(d: Desktop, profileId: string, id: string) {
  return (op: 'options' | 'enable' | 'disable' | 'reload' | 'remove' | 'list') =>
    d.page.evaluate(
      ({ profileId, id, op }) => window.arc.request('extensions', { profileId, id, op, manager: true }),
      { profileId, id, op },
    )
}

async function options(d: Desktop, profileId: string, id: string) {
  const wait = d.app.waitForEvent('window')
  await control(d, profileId, id)('options')
  const page = await wait
  await expect(page.getByText('Intervals')).toBeVisible()
  await focusNativeWindow(d, d.page)
  return page
}

async function install(d: Desktop, profileId: string, permission = true) {
  const name = permission ? 'Timers' : 'Basic clock'
  const dir = join(d.profile, name)
  await mkdir(dir, { recursive: true })
  const version = (version: string) =>
    writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name,
        version,
        permissions: permission ? ['alarms', 'storage'] : ['storage'],
        options_ui: { page: 'options.html', open_in_tab: false },
        background: { service_worker: 'worker.js' },
      }),
    )
  await version('1.0')
  await writeFile(join(dir, 'options.html'), '<!DOCTYPE html><title>Timers</title><p>Intervals</p>')
  await writeFile(
    join(dir, 'worker.js'),
    [
      'const events=[]; const record=event=>{events.push(event);chrome.storage.local.set({[event]:true})}',
      'const removed=()=>events.push("removed");chrome.runtime.onInstalled.addListener(removed);chrome.runtime.onInstalled.removeListener(removed)',
      'chrome.runtime.onInstalled.addListener(info=>record(info.reason+(info.previousVersion?"-"+info.previousVersion:"")))',
      'chrome.runtime.onInstalled.addListener(info=>{if(info.reason==="install")chrome.storage.local.set({ready:true})})',
      'chrome.runtime.onStartup.addListener(()=>record("startup"))',
      'chrome.alarms?.onAlarm.addListener(({name})=>events.push(name))',
      'chrome.runtime.onMessage.addListener((message,_,reply)=>{',
      ' if(!chrome.alarms){reply({present:false,events});return}',
      ' Promise.all([chrome.alarms.getAll(),chrome.storage.local.get(null),chrome.storage.session.get("active")])',
      '  .then(([alarms,local,session])=>reply({alarms,events,local,session}));return true',
      '})',
    ].join('\n'),
  )
  await d.app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  }, dir)
  const id = await d.page.evaluate(
    async ({ profileId, name }) => {
      const installed = await window.arc.request('extensions', { profileId, op: 'add' })
      return installed.find((item) => item.name === name)!.id
    },
    { profileId, name },
  )
  return { id, change: control(d, profileId, id), version, page: await options(d, profileId, id) }
}

const worker = (page: Page, message: object) =>
  page.evaluate((m) => chrome.runtime.sendMessage(m), message)

test('a clock extension can schedule alarms in a worker and its options page', async ({
  desktop: d,
}) => {
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  const { page, id } = await install(d, profile.id)
  await expect
    .poll(() => worker(page, {}))
    .toMatchObject({
      events: ['install'],
      local: { ready: true, install: true },
      session: {},
      alarms: [],
    })
  await page.evaluate(async () => {
    await chrome.storage.local.set({ choice: 'blue' })
    await chrome.storage.session.set({ active: true })
    await chrome.alarms.create('study', { delayInMinutes: 10 })
    await chrome.alarms.create('day', {
      delayInMinutes: 10,
      persistAcrossSessions: false,
    } as chrome.alarms.AlarmCreateInfo)
    await chrome.alarms.create('soon', { when: Date.now() + 500 })
  })
  await expect.poll(async () => (await worker(page, {})).events).toContain('soon')
  const active = await worker(page, {})
  expect(active.events).toEqual(['install', 'soon'])
  expect(active.session).toEqual({ active: true })
  expect(active.alarms.map((a: chrome.alarms.Alarm) => a.name).sort()).toEqual(['day', 'study'])
  await d.restart()
  const restarted = await options(d, profile.id, id)
  await expect
    .poll(() => worker(restarted, {}))
    .toMatchObject({
      events: ['startup'],
      local: { startup: true, install: true, choice: 'blue' },
      session: {},
      alarms: [
        {
          name: 'study',
          scheduledTime: active.alarms.find((a: chrome.alarms.Alarm) => a.name === 'study')
            .scheduledTime,
        },
      ],
    })
  await restarted.evaluate(() => chrome.alarms.clearAll())
})

test('a disabled worker stays asleep and a developer reload gets one update with the previous version', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  const { page, id, version, change } = await install(d, profile.id, false)
  await expect.poll(() => worker(page, {})).toEqual({ present: false, events: ['install'] })
  await page.close()
  await change('disable')
  await d.restart()
  expect((await change('list')).find((e) => e.id === id)).toMatchObject({ disabled: true })
  await change('enable')
  const subscriptions = () =>
    d.app.evaluate(({ session }, id) => {
      const ext = session.fromPartition('persist:arc-' + id).extensions
      return {
        load: ext.listenerCount('extension-loaded'),
        unload: ext.listenerCount('extension-unloaded'),
      }
    }, profile.id)
  const initial = await subscriptions()
  const resumed = await options(d, profile.id, id)
  expect(await worker(resumed, {})).toEqual({ present: false, events: [] })
  await resumed.close()
  await version('2.0')
  await change('reload')
  const updated = await options(d, profile.id, id)
  await expect.poll(() => worker(updated, {})).toEqual({ present: false, events: ['update-1.0'] })
  await updated.close()
  await change('reload')
  const unchanged = await options(d, profile.id, id)
  await expect.poll(() => worker(unchanged, {})).toEqual({ present: false, events: ['update-2.0'] })
  await unchanged.close()
  await change('remove')
  expect(await change('list')).toHaveLength(0)
  await expect.poll(subscriptions).toEqual(initial)
  expect(initial.unload).toBeLessThanOrEqual(10)
  expect(initial.load).toBeLessThanOrEqual(10)
})

test('extension preferences and enabled scripts survive relaunch and a disabled launch', async ({
  desktop: d,
}) => {
  test.setTimeout(80000)
  await d.skip()
  const profile = (await d.snapshot()).profiles[0]
  const { page, id, change } = await install(d, profile.id)
  const data = { theme: 'light', scripts: { 'Dark reader': false, 'Word count': true } }
  await page.evaluate(async (data) => {
    await chrome.storage.local.set({ settings: data })
    await chrome.storage.sync.set({ settings: data })
    localStorage.setItem('appearance', data.theme)
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('profiles', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('choices')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('choices', 'readwrite')
        tx.objectStore('choices').put(data.scripts, 'scripts')
        tx.oncomplete = () => {
          open.result.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
      }
    })
  }, data)
  async function check(p: Page) {
    expect(
      await p.evaluate(async () => ({
        local: await chrome.storage.local.get('settings'),
        sync: await chrome.storage.sync.get('settings'),
        appearance: localStorage.getItem('appearance'),
        scripts: await new Promise((resolve, reject) => {
          const open = indexedDB.open('profiles', 1)
          open.onupgradeneeded = () => open.transaction?.abort()
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            const req = db.transaction('choices').objectStore('choices').get('scripts')
            req.onsuccess = () => {
              db.close()
              resolve(req.result)
            }
            req.onerror = () => reject(req.error)
          }
        }),
      })),
    ).toEqual({
      local: { settings: data },
      sync: { settings: data },
      appearance: data.theme,
      scripts: data.scripts,
    })
    await p.close()
  }
  await check(page)
  await d.restart()
  await check(await options(d, profile.id, id))
  await change('disable')
  await d.restart()
  await change('enable')
  await check(await options(d, profile.id, id))
})
