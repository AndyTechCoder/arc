import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test, expect, type Desktop } from './browser'

const title = 'A postcard from Rome'
const visit = async (d: Desktop, path: string, name: string) => {
  await d.guest('location.assign(' + JSON.stringify(path) + ')')
  await d.ready(name)
}
const step = async (d: Desktop, action: 'Back' | 'Forward', name: string) => {
  const button = d.page.getByRole('button', { name: action, exact: true }).first()
  await expect(button).toBeEnabled()
  await button.click()
  await d.ready(name)
}
const scroll = async (d: Desktop, top: number) => {
  await d.guest(`new Promise(resolve=>{
    document.querySelector('input').value='local edit'
    document.addEventListener('scrollend',()=>resolve(scrollY),{once:true})
    scrollTo(0,${top})
  })`)
}
async function at(d: Desktop, top: number) {
  await expect
    .poll(() => d.guest('[scrollY,document.querySelector("input").value]'))
    .toEqual([top, 'Testing'])
}

test('Back and Forward remember separate reading positions on repeat visits after relaunch', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready(title)
  await scroll(d, 321)
  await visit(d, '/next', 'Italian Gardens')
  await visit(d, '/postcard', title)
  await scroll(d, 1376)
  await step(d, 'Back', 'Italian Gardens')
  await d.restart()
  await d.ready('Italian Gardens')
  await step(d, 'Back', title)
  await at(d, 321)
  await step(d, 'Forward', 'Italian Gardens')
  await step(d, 'Forward', title)
  await at(d, 1376)
  await scroll(d, 811)
  await step(d, 'Back', 'Italian Gardens')
  await d.restart()
  await d.ready('Italian Gardens')
  await step(d, 'Forward', title)
  await at(d, 811)
  await step(d, 'Back', 'Italian Gardens')
  await step(d, 'Back', title)
  await at(d, 321)
})

test('a new link to the same address after Back starts at the top', async ({ desktop: d }) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await visit(d, '/postcard', title)
  await scroll(d, 654)
  await step(d, 'Back', 'Hotel de Russie')
  await d.restart()
  await d.ready('Hotel de Russie')
  await visit(d, '/postcard', title)
  await d.guest(
    'new Promise(r=>document.readyState==="complete" ? r(true) : addEventListener("load",()=>r(true),{once:true}))',
  )
  await visit(d, '/next', 'Italian Gardens')
  await d.restart()
  await d.ready('Italian Gardens')
  await step(d, 'Back', title)
  await at(d, 0)
})

const loadFeed = async (d: Desktop, path = 'feed') => {
  await d.skip()
  await d.open(d.url + path)
  await d.ready('Reading list')
  await d.guest('expandList()')
  await scroll(d, 910)
  await d.restart()
  await d.ready('Reading list')
  await afterLoad(d)
}
async function afterLoad(d: Desktop) {
  await d.guest(`new Promise(resolve => {
    const afterLoad = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
    if (document.readyState === 'complete') afterLoad()
    else addEventListener('load',afterLoad,{once:true})
  })`)
}
const expandList = (d: Desktop) =>
  d.guest(`new Promise(resolve => {
  expandList()
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
})`)

test('a restored page can reach the saved offset after its content grows', async ({ desktop: d }) => {
  await loadFeed(d)
  await at(d, 0)
  await expandList(d)
  await at(d, 910)
})

test('a click while a page is still short cancels deferred scroll restoration', async ({
  desktop: d,
}) => {
  await loadFeed(d)
  await d.guestClick('input')
  await expandList(d)
  await at(d, 0)
})

test("the site's manual scroll mode takes precedence over session restoration", async ({
  desktop: d,
}) => {
  await loadFeed(d, 'manual-feed')
  await expandList(d)
  await at(d, 0)
})

test('Back after relaunch restores a document that grows past a fixed-height shell', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'fixed-feed')
  await d.ready('Reading list')
  await expandList(d)
  await scroll(d, 1045)
  await visit(d, '/next', 'Italian Gardens')
  await d.restart()
  await d.ready('Italian Gardens')
  await step(d, 'Back', 'Reading list')
  await afterLoad(d)
  const boxes = () =>
    d.guest('[document.documentElement,document.body].map(e => [e.clientWidth,e.clientHeight])')
  const initial = await boxes()
  await at(d, 0)
  await expandList(d)
  expect(await boxes()).toEqual(initial)
  await at(d, 1045)
})

test('interacting with a restored feed before load finishes cancels the pending scroll', async ({
  desktop: d,
}) => {
  let wait = false
  let pressed = false
  let release!: () => void
  const gate = new Promise<void>((ready) => (release = ready))
  const server = createServer(async (req, res) => {
    if (req.url === '/pressed') {
      pressed = true
      res.writeHead(204).end()
      return
    }
    if (req.url === '/cover') {
      if (wait) await gate
      res.writeHead(204, { 'Cache-Control': 'no-store' }).end()
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    res.end(`<!doctype html><title>News</title><body style="height:3000px">
      <input value="Testing" autofocus><img src="/cover">
      <script>
      addEventListener('keydown', e => {
        if(e.isTrusted && document.readyState==='interactive') fetch('/pressed')
      })
      </script>`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await d.skip()
    await d.open('http://127.0.0.1:' + (server.address() as AddressInfo).port)
    await d.ready('News')
    await scroll(d, 1137)
    wait = true
    await d.restart()
    // Evaluating page JavaScript would wait for the pending image.
    await expect(d.page.locator('.side-row.current')).toContainText('News')
    await d.readyForPageInput()
    await d.guestKey('Right')
    await expect.poll(() => pressed).toBe(true)
    release()
    await d.ready('News')
    await expect.poll(() => d.guest('document.readyState')).toBe('complete')
    await afterLoad(d)
    await at(d, 0)
  } finally {
    release()
    server.close()
    server.closeAllConnections()
  }
})

for (const method of ['pushState', 'replaceState'] as const) {
  test(`relaunch keeps the reading position after ${method} changes the address without scrolling`, async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open(d.url + 'postcard')
    await d.ready(title)
    await scroll(d, 791)
    await d.guest(`history.${method}({}, '', '/section-two');true`)
    await expect.poll(() => d.guest('[location.pathname,scrollY]')).toEqual(['/section-two', 791])
    await expect
      .poll(async () =>
        Object.values((await d.snapshot()).items).some(
          (t) => t.kind === 'tab' && t.pages.some((p) => p.url === d.url + 'section-two'),
        ),
      )
      .toBe(true)
    await d.restart()
    await d.ready(title)
    await at(d, 791)
    if (method === 'pushState') {
      await step(d, 'Back', title)
      await expect.poll(() => d.guest('location.pathname')).toBe('/postcard')
      await at(d, 791)
    }
  })
}

test('a same-document branch at the old Forward address keeps the current paragraph after relaunch', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready(title)
  const section = async () => {
    await d.guest("history.pushState({}, '', '/section-two');true")
    await expect.poll(() => d.guest('location.pathname')).toBe('/section-two')
  }
  await scroll(d, 370)
  await section()
  await scroll(d, 1050)
  await step(d, 'Back', title)
  await expect.poll(() => d.guest('[location.pathname,scrollY]')).toEqual(['/postcard', 370])
  await section()
  await expect.poll(() => d.guest('scrollY')).toBe(370)
  await d.restart()
  await d.ready(title)
  await expect.poll(() => d.guest('location.pathname')).toBe('/section-two')
  await at(d, 370)
})

for (const full of [false, true]) {
  const size = full ? 'full' : 'two-entry'
  test(`Back after relaunch keeps the prior scroll when a ${size} stack contains the same URL`, async ({
    desktop: d,
  }) => {
    await d.skip()
    await d.open(d.url + 'postcard')
    await d.ready(title)
    if (full) {
      await d.guest("for (let i=0;i<52;i++) history.pushState({i}, '', location.href); true")
      await expect.poll(() => d.guest('history.length')).toBe(50)
    }
    await scroll(d, 544)
    await d.guest("history.pushState({}, '', location.href);true")
    await scroll(d, 987)
    await d.restart()
    await d.ready(title)
    await at(d, 987)
    await step(d, 'Back', title)
    await at(d, 544)
    await step(d, 'Forward', title)
    await at(d, 987)
  })
}

test('saving page state at the same address skips full history reads until the title or stack changes', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready(title)
  const view = d.page.locator('.page-frame.active webview')
  const id = await view.evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  await d.guest("for (let i=0;i<52;i++) history.pushState({i}, '', location.href); true")
  await expect.poll(() => d.guest('history.length')).toBe(50)
  await scroll(d, 544)
  const read = () =>
    d.app.evaluate(({ webContents }, id) => {
      const history = webContents.fromId(id)!.navigationHistory as Electron.NavigationHistory & {
        reads?: number
      }
      if (history.reads === undefined) {
        history.reads = 0
        const all = history.getAllEntries.bind(history)
        history.getAllEntries = () => {
          history.reads!++
          return all()
        }
      }
      return history.reads
    }, id)
  const save = async () => {
    await d.guest("for(let i=0;i<20;i++)history.replaceState({draft:i},'',location.href);true")
    expect(await d.guest('history.state.draft')).toBe(19)
  }
  await save()
  const before = await read()
  await save()
  expect(await read()).toBe(before)
  await d.guest("document.title='Later edition';history.replaceState({}, '',location.href);true")
  await expect.poll(read).toBeGreaterThan(before)
  const later = await read()
  await save()
  expect(await read()).toBe(later)
  await d.guest("history.pushState({}, '', location.href);true")
  await expect.poll(read).toBeGreaterThan(later)
  await scroll(d, 987)
  await d.restart()
  await d.ready(title)
  await at(d, 987)
  await step(d, 'Back', title)
  await at(d, 544)
  expect(await d.guest('history.state')).toBeNull()
})
