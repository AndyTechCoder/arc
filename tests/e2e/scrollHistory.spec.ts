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
