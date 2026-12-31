import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { writeArcFolder } from '../arcSwitch'
import { test, expect, mod, type Desktop } from './browser'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

async function start(d: Desktop) {
  await d.shutdown()
  await d.launch('./tests/e2e/partitioned.cjs')
}

function cookieSite() {
  return createServer((req, res) => {
    res.setHeader('content-type', 'text/html;charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    const name = req.url?.split('?')[0]
    const received = req.headers.cookie?.split('; ').includes('bookmarks_demo=sample') ?? false
    if (name === '/frame') {
      res.end(`<!doctype html><title>Frame</title><p>Frame</p><script>
      document.cookie='bookmarks_frame=sample; Secure; SameSite=None; Path=/'
      document.cookie='bookmarks_partition=sample; Secure; SameSite=None; Partitioned; Path=/'
      parent.postMessage({partition:document.cookie.split('; ').includes('bookmarks_partition=sample'), header:${received}, script:document.cookie.split('; ').includes('bookmarks_demo=sample'),
        write:document.cookie.split('; ').includes('bookmarks_frame=sample')},'*')</script>`)
      return
    }
    res.end(
      '<!doctype html><title>' +
        (name === '/first' ? 'Cookie example' : 'Different site') +
        '</title><p>Cookie example</p>',
    )
  })
}
async function check(d: Desktop, port: number) {
  const first = 'http://localhost:' + port
  const other = 'http://127.0.0.1:' + port
  await d.open(first + '/first')
  await d.ready('Cookie example')
  expect(
    await d.guest(
      `document.cookie='bookmarks_demo=sample; Secure; SameSite=None; Path=/';document.cookie.split('; ').includes('bookmarks_demo=sample')`,
    ),
  ).toBe(true)
  await d.open(other + '/other')
  await expect.poll(() => d.guest('location.origin').catch(() => undefined)).toBe(other)
  await d.ready('Different site')
  return d.guest(`new Promise(resolve=>{
    const f=document.createElement('iframe')
    const timeout=setTimeout(()=>resolve('frame timed out'),8000)
    addEventListener('message',e=>{if(e.source===f.contentWindow && e.origin==='${first}'){clearTimeout(timeout);resolve(e.data)}})
    f.src='${first}/frame'
    document.body.appendChild(f)
  })`)
}
test('third-party cookies respect the pending setting, restart and reversal in the network and renderer', async ({
  desktop: d,
}, info) => {
  test.setTimeout(90000)
  const server = cookieSite()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await start(d)
    await d.skip()
    const port = (server.address() as AddressInfo).port
    const inspect = (blocked: boolean) =>
      expect
        .poll(() => d.page.evaluate(() => window.arc.request('cookieControls', undefined)))
        .toMatchObject({ active: blocked, blocked, managed: false })
    await inspect(false)
    expect(await check(d, port)).toEqual({ partition: true, header: true, script: true, write: true })
    await d.open('arc://settings/privacy')
    await d.page.getByRole('button', { name: 'Third-party cookies', exact: true }).click()
    const choice = (block: boolean) =>
      d.page.getByRole('radio', {
        name: block ? /^Block third-party cookies/ : /^Allow third-party cookies/,
      })
    await expect(choice(false)).toBeChecked()
    await choice(true).check()
    await expect(d.page.getByText('Quit and reopen', { exact: false })).toBeVisible()
    expect(await d.page.evaluate(() => window.arc.request('cookieControls', undefined))).toMatchObject({
      active: false,
      blocked: true,
    })
    await d.snap(info.outputPath('cookie-pending.png'))
    await start(d)
    await inspect(true)
    expect(await check(d, port)).toEqual({ partition: true, header: false, script: false, write: false })
    await d.open('chrome://settings/cookies')
    await expect(choice(true)).toBeChecked()
    await d.snap(info.outputPath('cookie-blocked.png'))
    await choice(false).check()
    await expect(d.page.getByText('Quit and reopen', { exact: false })).toBeVisible()
    await start(d)
    await inspect(false)
    expect(await check(d, port)).toEqual({ partition: true, header: true, script: true, write: true })
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('Switch carries a chosen cookie reminder by Profile and waits for separate browser-wide consent', async ({
  desktop: d,
}, info) => {
  test.setTimeout(90000)
  const root = join(d.profile, 'Arc Fixture')
  writeArcFolder(root)
  const path = join(root, 'User Data/Profile 2/Preferences')
  const data = JSON.parse(await readFile(path, 'utf8'))
  data.profile.cookie_controls_mode = 1
  data.profile.content_settings.exceptions.cookies = { 'https://private.example,*': { setting: 4 } }
  const raw = JSON.stringify(data)
  await writeFile(path, raw)
  await writeFile(
    join(root, 'User Data/Default/Preferences'),
    JSON.stringify({
      profile: { name: 'Home', cookie_controls_mode: 1 },
    }),
  )
  await start(d)
  await d.app.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
  }, root)
  const report = d.page.getByRole('dialog', { name: 'Switch from Arc' })
  const button = (name: string) => report.getByRole('button', { name, exact: true })
  const current = () => d.page.evaluate(() => window.arc.request('cookieControls', undefined))
  await d.beginSetup()
  await d.page.getByRole('button', { name: 'Switch from Arc…' }).click()
  await button('Choose Arc Folder…').click()
  await button('Continue').click()
  const studio = report.getByRole('checkbox', { name: /Review cookie settings for Studio/ })
  const home = report.getByRole('checkbox', { name: /Review cookie settings for Home/ })
  await expect(home).not.toBeChecked()
  await expect(studio).not.toBeChecked()
  await studio.click()
  await expect(studio).toBeChecked()
  await expect(report).not.toContainText('private.example')
  await d.snap(info.outputPath('switch-cookie-options.png'))
  await button('Start Switch').click()
  await expect(report.getByText('Your Spaces are ready')).toBeVisible()
  expect(await current()).toMatchObject({ active: false, blocked: false })
  const select = report.getByLabel('Destination Profile')
  const review = report.locator('summary').filter({ hasText: 'Review cookie settings' })
  await select.selectOption({ label: 'Home · Default' })
  await expect(review).toHaveCount(0)
  await select.selectOption({ label: 'Studio · Profile 2' })
  await review.click()
  await expect(report).toContainText('rules to clear data on exit')
  const apply = button('Block after restart')
  await expect(apply).toBeDisabled()
  await report.getByRole('checkbox', { name: 'Block for all Profiles and Incognito' }).click()
  expect(await current()).toMatchObject({ active: false, blocked: false })
  await d.snap(info.outputPath('switch-cookie-review.png'))
  await apply.click()
  await expect(report).toContainText('Quit and reopen Arc Rebuilt to start blocking')
  expect(await current()).toMatchObject({ active: false, blocked: true })
  await button('Done').click()
  await start(d)
  expect(await current()).toMatchObject({ active: true, blocked: true })
  const saved = await d.page.evaluate(() => window.arc.request('switchArc', { op: 'report' }))
  expect(saved.stage).toBe('done')
  if (saved.stage !== 'done') throw Error('Missing receipt')
  expect(JSON.stringify(saved.report)).not.toContain('private.example')
  expect(saved.report.profiles.find((p) => p.directory === 'Default')?.cookieReview).toBeUndefined()
  expect(saved.report.profiles.find((p) => p.directory === 'Profile 2')?.cookieReview).toBe('both')
  expect(await readFile(path, 'utf8')).toBe(raw)
})

test('other regular windows follow pending cookie choices and Incognito cannot change them', async ({
  desktop: d,
}) => {
  await start(d)
  await d.skip()
  const main = d.page
  await d.open('arc://settings/cookies')
  const allow = main.getByRole('radio', { name: /^Allow third-party cookies/ })
  const block = main.getByRole('radio', { name: /^Block third-party cookies/ })
  await expect(allow).toBeChecked()
  const wait = d.app.waitForEvent('window')
  await main.keyboard.press(mod + '+n')
  const other = await wait
  await expect(other.getByRole('dialog', { name: 'Command Bar' })).toBeVisible()
  await other.keyboard.press('Escape')
  const save = (value: boolean) =>
    other.evaluate((value) => window.arc.request('cookieControls', value), value)
  await save(true)
  await expect(block).toBeChecked()
  await expect(main.getByText('Quit and reopen', { exact: false })).toBeVisible()
  await save(false)
  await expect(allow).toBeChecked()
  await expect(main.getByText('Quit and reopen', { exact: false })).toHaveCount(0)
  const next = d.app.waitForEvent('window')
  await other.evaluate(() => window.arc.request('openWindow', { mode: 'incognito' }))
  const incognito = await next
  await expect(incognito.locator('.app')).toBeVisible()
  const accepted = await incognito.evaluate(() =>
    window.arc.request('cookieControls', true).then(
      () => true,
      () => false,
    ),
  )
  expect(accepted).toBe(false)
  await expect(allow).toBeChecked()
  expect(await readFile(join(d.profile, 'Third-party cookies'), 'utf8')).toBe('0')
})

test('a malformed local preference cannot silently turn blocking off', async ({ desktop: d }) => {
  await d.skip()
  await d.shutdown()
  const path = join(d.profile, 'Third-party cookies')
  await writeFile(path, 'invalid')
  await start(d)
  expect(await d.page.evaluate(() => window.arc.request('cookieControls', undefined))).toEqual({
    active: true,
    blocked: true,
    managed: false,
  })
  expect(await readFile(path, 'utf8')).toBe('invalid')
  await d.page.evaluate(() => window.arc.request('cookieControls', false))
  expect(await readFile(path, 'utf8')).toBe('0')
})

test('cookie explanations fold independently of saved choices and filtering stays in Settings', async ({
  desktop: d,
}, info) => {
  await start(d)
  await d.skip()
  const p = d.page
  await d.open('arc://settings/cookies')
  const container = p.locator('.web-settings')
  const radio = container.getByRole('radio', { name: 'Allow third-party cookies' })
  const arrows = container.locator('.ws-radio-chevron')
  const descriptions = container.locator('.ws-radio-explanation')
  const height = (i: number) => descriptions.nth(i).evaluate((el) => el.getBoundingClientRect().height)
  await expect(radio).toBeChecked()
  await expect(arrows.first()).toHaveAttribute('aria-expanded', 'true')
  await expect(arrows.last()).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => height(0)).toBeCloseTo(172, 0)
  await expect.poll(() => height(1)).toBe(0)
  await p.mouse.move(70, 50)
  await d.snap(info.outputPath('cookie-allow.png'))
  await arrows.last().click()
  await expect.poll(() => height(1)).toBeCloseTo(172, 0)
  await expect(radio).toBeChecked()
  await expect(arrows.first()).toHaveAttribute('aria-expanded', 'true')
  await arrows.first().click()
  await expect.poll(() => height(0)).toBe(0)
  await expect(radio).toBeChecked()
  expect(await p.evaluate(() => window.arc.request('cookieControls', undefined))).toMatchObject({
    active: false,
    blocked: false,
  })
  const filter = container.getByRole('searchbox', { name: 'Filter sites on page' })
  await filter.fill('nothing-here.example')
  await expect(container.getByText('No results found')).toBeVisible()
  await filter.press('Escape')
  await expect(filter).toHaveValue('')
  await expect(radio).toBeChecked()
  await container.getByRole('switch', { name: /Do Not Track/ }).click()
  const dialog = p.getByRole('dialog', { name: 'Do Not Track' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await container.getByRole('button', { name: 'See all site data and permissions' }).click()
  await expect(container).toHaveAttribute('data-route', 'content/all')
  await expect(container.getByRole('searchbox', { name: 'Filter sites on page' })).toBeVisible()
})

for (const cancel of [true, false]) {
  test(
    cancel
      ? 'cancelling a cookie relaunch never changes a later Quit'
      : 'a confirmed cookie relaunch forgets original startup arguments',
    async ({ desktop: d }, info) => {
      test.setTimeout(75000)
      await start(d)
      await d.skip()
      const marker = join(d.profile, 'requested-relaunch')
      // Capture Electron's launch request while still exercising the entire
      // real browser quit path. Never start a second unmanaged test process.
      await d.app.evaluate(({ app }, file) => {
        const fs = process.getBuiltinModule('node:fs')!
        app.relaunch = (options) => {
          const args = options?.args
          const clean = args?.length === 1 && args[0] === app.getAppPath()
          fs.appendFileSync(file, clean ? 'clean' : 'unexpected')
        }
      }, marker)
      const warned = async (value: boolean) => {
        await d.page.evaluate(async (value) => {
          const { revision } = await window.arc.request('bootstrap', undefined)
          window.arc.commit(revision, [{ op: 'replace', path: ['settings', 'warnBeforeQuit'], value }])
        }, value)
        await expect.poll(async () => (await d.snapshot()).settings.warnBeforeQuit).toBe(value)
      }
      const sheet = d.page.getByRole('dialog', { name: 'Relaunch Arc?' })
      try {
        await d.open('arc://settings/cookies')
        await d.page.getByRole('radio', { name: 'Block third-party cookies' }).click()
        await warned(true)
        await d.page.getByRole('button', { name: 'Relaunch', exact: true }).click()
        await expect(sheet).toBeVisible()
        await expect(sheet.getByText('Quit, and don’t ask again')).toHaveCount(0)
        await d.snap(info.outputPath('cookie-relaunch.png'))
        if (cancel) {
          await d.page.keyboard.press('Escape')
          await expect(sheet).toHaveCount(0)
          await warned(false)
          await d.shutdown()
          await expect(readFile(marker, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
        } else {
          const closed = d.app.waitForEvent('close')
          await sheet
            .getByRole('button', { name: 'Relaunch' })
            .click()
            .catch((error) => {
              if (!String(error).includes('closed')) throw error
            })
          await closed
          expect(await readFile(marker, 'utf8')).toBe('clean')
        }
        await start(d)
        if (!cancel) await warned(false)
        expect(
          await d.page.evaluate(() => window.arc.request('cookieControls', undefined)),
        ).toMatchObject({ active: true, blocked: true })
      } finally {
        if (d.running) {
          await d.page.keyboard.press('Escape').catch(() => undefined)
          await warned(false).catch(() => undefined)
        }
      }
    },
  )
}

test('a live draft can veto a relaunch and stays editable without scheduling a restart', async ({
  desktop: d,
}) => {
  await start(d)
  await d.skip()
  const marker = join(d.profile, 'requested-relaunch')
  await d.app.evaluate(({ app, dialog }, file) => {
    const fs = process.getBuiltinModule('node:fs')!
    app.relaunch = () => fs.appendFileSync(file, 'unexpected')
    let first = true
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxSyncOptions
      if (first && options.message === 'Leave site?') {
        first = false
        fs.appendFileSync(file, 'cancel')
        return 0
      }
      return 1
    }
  }, marker)
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('input')
  await d.guest(`document.querySelector('input').value='Keep draft'
   window.addEventListener('beforeunload',event=>{event.preventDefault();event.returnValue=true})
   true`)
  await d.open('arc://settings/cookies')
  await d.page.getByRole('radio', { name: 'Block third-party cookies' }).click()
  await d.page.getByRole('button', { name: 'Relaunch', exact: true }).click()
  await expect.poll(() => readFile(marker, 'utf8').catch(() => undefined)).toBe('cancel')
  await d.page.locator('.side-row.tab').filter({ hasText: 'Hotel de Russie' }).click()
  await d.ready('Hotel de Russie')
  expect(await d.guest("document.querySelector('input').value")).toBe('Keep draft')
  await d.guestClick('input')
  await d.guest("document.querySelector('input').setSelectionRange(10,10)")
  await d.guestKey('Backspace')
  await expect.poll(() => d.guest<string>("document.querySelector('input').value")).toBe('Keep draf')
  await d.shutdown()
  expect(await readFile(marker, 'utf8')).toBe('cancel')
})

test('an unsavable cookie preference restores the radio and shows a retry message', async ({
  desktop: d,
}) => {
  await start(d)
  await d.skip()
  await mkdir(join(d.profile, 'Third-party cookies'))
  await d.open('arc://settings/cookies')
  await d.page.getByRole('radio', { name: 'Block third-party cookies' }).click()
  await expect(d.page.getByText('Couldn’t save this setting. Try again.')).toBeVisible()
  await expect(d.page.getByRole('radio', { name: 'Allow third-party cookies' })).toBeChecked()
  await expect(d.page.getByRole('button', { name: 'Relaunch', exact: true })).toHaveCount(0)
})
