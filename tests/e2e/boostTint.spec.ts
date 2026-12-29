import { writeFile } from 'node:fs/promises'
import { expect, test, mod, primary, type Desktop } from './browser'

async function openEditor(d: Desktop, fixture: string) {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('(()=>{' + fixture + '})()')
  const p = d.page
  await p.locator('.dev-toolbar').getByLabel('Site Settings').click()
  await p.getByRole('button', { name: 'New Boost' }).click()
  const panel = p.getByRole('dialog', { name: 'Boost Editor' })
  await expect(panel).toBeVisible()
  return panel
}

async function refreshDuringTransition(d: Desktop) {
  await d.guest(`new Promise(done=>{
    let count=0
    const step=()=>{window.dispatchEvent(new Event('resize'))
      if(++count<4)requestAnimationFrame(step)
      else done(true)}
    step()
  })`)
  await d.guest('new Promise(done=>setTimeout(()=>done(true),200))')
}

test('Boost tints wide-gamut colors, gradient stops, shadows and open web components without changing images', async ({
  desktop: d,
}, info) => {
  const panel = await openEditor(
    d,
    `
  document.body.innerHTML='<main id="swatches"><section id="modern">CSS Color 4</section><aside id="legacy">sRGB</aside><div id="target"></div><img id="photo" width="80" height="80"></main>'
  const style=document.createElement('style')
  style.textContent=[
    '#swatches { width: 380px; padding: 24px; background: white; }',
    '#modern,#legacy { width: 260px; padding: 12px; margin-bottom:16px; border:2px solid red; }',
    '#legacy { color: black; background:white; }',
    '#modern { color:oklab(0 0 0);background-color:oklch(100% 0 0);',
    'border-color:color(display-p3 1 0 0);',
    'box-shadow:0 4px 8px color(srgb 0 0 0 / 0.5);',
    'background-image:linear-gradient(180deg, oklch(100% 0 0), rgb(255,0,0)); }',
    '#modern::after { content:" ✳";color:lab(0% 0 0); }',
    '#modern:focus { background-color:black; color:white; }'
  ].join(' ')
  document.head.append(style)
  document.querySelector('#modern').tabIndex=0
  const shadow=document.querySelector('#target').attachShadow({mode:'open'})
  const own=new CSSStyleSheet()
  own.replaceSync('p { background-color: white; color:black; }')
  shadow.adoptedStyleSheets=[own]
  shadow.innerHTML='<p>Open shadow tree</p>'
  const img=document.querySelector('#photo')
  img.src='data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="red"/></svg>'
  img.style.backgroundImage='url("'+img.src.replaceAll('"','%22')+'")'
  `,
  )
  const state = () =>
    d.guest<{
      plain: string
      dark: string
      red: string
      bg: string
      text: string
      border: string
      gradient: string
      after: string
      shadow: string
      component: string
      styles: number
      image: string
      filter: string
      tags: number
    }>(`(()=>{
    const el=document.querySelector('#modern')
    const a=getComputedStyle(el)
    const b=getComputedStyle(document.querySelector('#legacy'))
    const root=document.querySelector('#target').shadowRoot
    const image=getComputedStyle(document.querySelector('#photo'))
    return {
      plain:b.backgroundColor, dark:b.color, red:b.borderTopColor, bg:a.backgroundColor, text:a.color, border:a.borderTopColor, gradient:a.backgroundImage, after:getComputedStyle(el,'::after').color, shadow:a.boxShadow,
      component:getComputedStyle(root.querySelector('p')).backgroundColor,styles:root.adoptedStyleSheets.length,
      image:image.backgroundImage,filter:image.filter,tags:[...document.querySelectorAll('*')].filter(x=>x.getAttributeNames().some(n=>n.startsWith('data-arc-color-'))).length
    }
  })()`)
  const before = await state()
  expect(before.styles).toBe(1)
  expect(before.image).toMatch(/^url\(/)
  expect(before.bg).toContain('oklch')
  const highlight = panel.getByLabel('Highlight color')
  await highlight.press('ArrowUp')
  await expect.poll(async () => (await state()).plain).not.toBe(before.plain)
  const after = await state()
  expect(after.bg).toBe(after.plain)
  expect(after.text).toBe(after.dark)
  expect(after.border).toBe(after.red)
  expect(after.after).toBe(after.dark)
  expect(after.component).toBe(after.plain)
  expect(after.gradient).toContain(after.plain)
  expect(after.gradient).toContain(after.red)
  expect(after.shadow).toContain(after.dark.replace('rgb(', 'rgba(').replace(')', ', 0.5)'))
  expect(after.image).toBe(before.image)
  expect(after.filter).toBe('none')
  await d.snap(info.outputPath('boost-color.png'))
  await d.guest("document.querySelector('#modern').focus()")
  await expect.poll(async () => (await state()).bg).toBe(after.dark)
  await d.guest("document.querySelector('#modern').blur()")
  await expect.poll(async () => (await state()).bg).toBe(after.plain)
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(state).toEqual(before)
})

test('Boost keeps inline SVG diagrams legible without recoloring masks, gradients or image pixels', async ({
  desktop: d,
}, info) => {
  const panel = await openEditor(
    d,
    `
  document.body.innerHTML=\`<article id="figure" style="position:fixed;inset:0;background:white;color:black">
    <svg width="280" height="160" style="display:block">
      <defs>
        <mask id="cut"><rect id="paper" x="140" width="40" height="80" fill="white"/>
          <rect id="hole" x="160" width="20" height="80" fill="black"/></mask>
        <linearGradient id="wash"><stop id="start" stop-color="black"/><stop offset="1" stop-color="white"/></linearGradient>
        <symbol id="icon"><circle cx="10" cy="10" r="10"/></symbol>
      </defs>
      <g fill="#000">
        <path id="shape" d="M0 0H80V80H0Z" style="transition: fill 80ms linear"/>
        <line id="axis" x1="108" x2="108" y1="0" y2="80" fill="none" stroke="oklab(0 0 0)" stroke-width="16"/>
        <rect x="140" width="40" height="80" mask="url(#cut)"/>
        <rect id="ramp" x="200" width="80" height="80" fill="url(#wash) black"/>
        <text id="title" x="20" y="126" font-size="24">Figure <tspan id="label" fill="currentColor">1</tspan></text>
        <use id="key" href="#icon" x="160" y="110"/>
      </g>
    </svg>
    <img id="image" width="80" height="80" style="position:absolute;left:300px;top:0">
  </article>\`
  const image=document.getElementById('image')
  image.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="black"/></svg>')
  return image.decode()
  `,
  )
  const state = () =>
    d.guest<Record<string, string>>(`(()=>{
    const css=id=>getComputedStyle(document.getElementById(id))
    return {ink:css('figure').color, background:css('figure').backgroundColor,
      shape:css('shape').fill, axis:css('axis').stroke, lineFill:css('axis').fill,
      paper:css('paper').fill, hole:css('hole').fill, ramp:css('ramp').fill,
      stop:css('start').stopColor, title:css('title').fill, label:css('label').fill,
      key:css('key').fill, image:css('image').filter}
  })()`)
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  const row = () =>
    d.app.evaluate(async ({ webContents }, id) => {
      const image = await webContents.fromId(id)!.capturePage({ x: 0, y: 0, width: 400, height: 80 })
      const pixels = image.toBitmap()
      const { width, height } = image.getSize()
      return [40, 108, 150, 170, 220, 260, 340].map(
        (x) => pixels[4 * (Math.floor(height / 2) * width + Math.floor((x * width) / 400)) + 1],
      )
    }, id)
  const before = await state()
  await expect.poll(async () => (await row()).slice(0, 4)).toEqual([0, 0, 0, 255])
  const original = await row()
  expect(original.at(-1)).toBe(0)
  await panel.getByRole('button', { name: 'Invert lightness' }).click()
  const white = 'rgb(255, 255, 255)'
  const inverted = {
    ...before,
    ink: white,
    background: 'rgb(0, 0, 0)',
    shape: white,
    axis: white,
    title: white,
    label: white,
    key: white,
  }
  await expect.poll(state).toEqual(inverted)
  await refreshDuringTransition(d)
  expect(await state()).toEqual(inverted)
  await expect.poll(row).toEqual([255, 255, 255, 0, ...original.slice(4)])
  await d.snap(info.outputPath('boost-diagram.png'))
  await d.guest("document.getElementById('shape').setAttribute('fill', '#202122')")
  await expect.poll(async () => (await state()).shape).toBe('rgb(221, 222, 223)')
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(state).toEqual({ ...before, shape: 'rgb(32, 33, 34)' })
  await expect.poll(row).toEqual([33, ...original.slice(1)])
})

test('Boost keeps carets, placeholders and selected text visible while editing', async ({
  desktop: d,
}, info) => {
  const panel = await openEditor(
    d,
    `
  document.body.innerHTML=\`<section id="fields">
    <input id="name" type="text" placeholder="Add a title">
    <textarea id="notes" placeholder="Write a description"></textarea>
    <div id="body" contenteditable="true">Edit this paragraph</div>
    <input id="check" type="checkbox" checked>
    <input id="silent" type="text" value="Custom cursor">
    <input id="plain" type="text" value="Standard selection">
  </section>\`
  const style=document.createElement('style')
  style.textContent=\`
    #fields {position:fixed;inset:0;background:white;color:black;padding:24px}
    #fields > * {display:block; font-size:20px; margin-bottom:16px; background:white;
      border:1px solid black; color:black; padding:8px; width:270px; caret-color:#121212}
    #fields #check {accent-color:#222; width:20px; height:20px}
    #fields #silent {caret-color: transparent}
    #fields #notes:focus {caret-color:#222}
    #fields #name::placeholder,#fields #notes::placeholder {color:#212121;opacity:.7}
    #fields #body::selection,#fields #notes::selection {color:white; background:#333}
  \`
  document.head.append(style)
  `,
  )
  const state = () =>
    d.guest<Record<string, string>>(`(()=>{
    const css=(id,pseudo=null)=>getComputedStyle(document.getElementById(id),pseudo)
    return {paper:css('fields').backgroundColor, ink:css('body').color,
      name:css('name').caretColor,notes:css('notes').caretColor,body:css('body').caretColor,
      silent:css('silent').caretColor, accent:css('check').accentColor,
      nameHint:css('name','::placeholder').color,noteHint:css('notes','::placeholder').color,
      hintAlpha:css('name','::placeholder').opacity, standard:css('plain','::selection').backgroundColor,
      selection:css('body','::selection').color,highlight:css('body','::selection').backgroundColor,
      noteSelection:css('notes','::selection').color,noteHighlight:css('notes','::selection').backgroundColor}
  })()`)
  const before = await state()
  const rgb = (value: number) => 'rgb(' + [value, value, value].join(', ') + ')'
  expect(before).toMatchObject({
    name: rgb(18),
    noteHint: rgb(33),
    highlight: rgb(51),
    selection: rgb(255),
  })
  await panel.getByRole('button', { name: 'Invert lightness' }).click()
  const after = {
    ...before,
    ink: rgb(255),
    paper: rgb(0),
    name: rgb(237),
    notes: rgb(237),
    body: rgb(237),
    accent: rgb(221),
    nameHint: rgb(222),
    noteHint: rgb(222),
    selection: rgb(0),
    highlight: rgb(204),
    noteSelection: rgb(0),
    noteHighlight: rgb(204),
  }
  await expect.poll(state).toEqual(after)
  await d.guest("document.getElementById('notes').focus()")
  await expect.poll(state).toEqual({ ...after, notes: rgb(221) })
  await d.guest(`(()=>{
    const body=document.getElementById("body")
    body.focus()
    window.getSelection().selectAllChildren(body)
  })()`)
  await expect.poll(state).toEqual(after)
  await d.snap(info.outputPath('boost-fields.png'))
  expect(await d.guest('window.getSelection().toString()')).toBe('Edit this paragraph')
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(state).toEqual(before)
})

test('Little Arc paints and moves the insertion point in a boosted field after a long feed', async ({
  desktop: d,
}) => {
  const panel = await openEditor(d, "document.body.style.backgroundColor='white'")
  await panel.getByRole('button', { name: 'Invert lightness' }).click()
  await panel.getByLabel('Done', { exact: true }).click()
  await expect(panel).toBeHidden()
  const next = d.app.waitForEvent('window')
  await d.page.keyboard.press(mod + '+Alt+n')
  d.page = await next
  const address = d.page.getByRole('combobox', { name: /Search or Enter URL/ })
  await address.fill(d.url + 'next')
  await address.press('Enter')
  await d.ready('Italian Gardens')
  await d.guest(`(()=>{
    document.body.innerHTML='<section></section>'.repeat(2200)+'<input id="card" type="text">'
    const style=document.createElement('style')
    style.textContent='section { height: 36px } #card { position:fixed; left:20px; top:20px; background:white; color:black; caret-color:#121212; outline:0; border:0; padding:0 12px; font:24px/44px monospace; width:220px; height:44px; }'
    document.head.append(style)
  })()`)
  await expect
    .poll(() => d.guest("getComputedStyle(document.getElementById('card')).backgroundColor"))
    .toBe('rgb(0, 0, 0)')
  await d.guestClick('#card')
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((el) => (el as Electron.WebviewTag).getWebContentsId())
  // No letters or borders in this strip. Only the focused field's blinking
  // cursor can make a bright vertical line. Sample across a full blink.
  const cursor = () =>
    d.app.evaluate(async ({ webContents }, id) => {
      const image = await webContents.fromId(id)!.capturePage({ x: 22, y: 22, width: 110, height: 40 })
      const pixels = image.toBitmap()
      const { width, height } = image.getSize()
      const columns: number[] = []
      for (let x = 0; x < width; x++) {
        let ink = 0
        for (let y = 0; y < height; y++) if (pixels[4 * (y * width + x) + 1] > 120) ink++
        if (ink > height / 3) columns.push(x)
      }
      return columns.length && columns.length <= width / 12 ? (columns[0] * 110) / width : -1
    }, id)
  const advance = await d.guest<number>(`(()=>{
    const ctx=document.createElement('canvas').getContext('2d')
    ctx.font=getComputedStyle(document.getElementById('card')).font
    return ctx.measureText(' ').width
  })()`)
  expect(advance).toBeGreaterThan(10)
  const at = (offset: number) =>
    expect
      .poll(async () => Math.abs((await cursor()) - (10 + offset * advance)), {
        message: 'painted cursor at offset ' + offset,
        timeout: 5000,
        intervals: [50, 90, 120, 125],
      })
      .toBeLessThanOrEqual(2)
  await at(0)
  await d.app.evaluate(({ webContents }, id) => webContents.fromId(id)!.insertText('  '), id)
  await at(2)
  await d.guestKey('Left')
  await expect.poll(() => d.guest('document.activeElement.selectionStart')).toBe(1)
  await at(1)
})

test('Boost follows a long feed past 16,000 elements and scrubs the palette without rewriting each card', async ({
  desktop: d,
}) => {
  const panel = await openEditor(
    d,
    `
    const feed=document.createElement('main')
    feed.style.cssText='display:block;width:325px;height:220px;overflow:auto'
    const list=document.createDocumentFragment()
    for(let i=0;i<16600;i++){
      const card=document.createElement('div')
      card.style.cssText='height:24px;background-color:white;color:black'
      card.textContent='Card '+i
      list.append(card)
    }
    feed.id='longfeed'
    feed.append(list)
    document.body.replaceChildren(feed)
  `,
  )
  const read = (edge: string) =>
    d.guest<string>(
      "getComputedStyle(document.querySelector('#longfeed')." + edge + 'ElementChild).backgroundColor',
    )
  const handle = panel.getByLabel('Highlight color')
  await handle.press('ArrowUp')
  await expect.poll(() => read('first')).not.toBe('rgb(255, 255, 255)')
  const tinted = await read('first')
  await d.guest("document.querySelector('#longfeed').lastElementChild.scrollIntoView({block:'center'})")
  await expect.poll(() => read('last')).toBe(tinted)
  await d.guest(`(()=>{
    window.tagWrites=0
    const feed=document.querySelector('#longfeed')
    const observer=new MutationObserver(rs=>{window.tagWrites+=rs.filter(r=>r.attributeName?.startsWith('data-arc-color-')).length})
    observer.observe(feed,{subtree:true,attributes:true})
  })()`)
  await handle.press('ArrowRight')
  await expect.poll(() => read('last')).not.toBe(tinted)
  expect(await d.guest('window.tagWrites')).toBe(0)
  await d.guest(`(()=>{
    const feed=document.querySelector('#longfeed')
    const item=feed.lastElementChild.cloneNode(true)
    item.style.backgroundColor='black'
    feed.append(item)
    item.scrollIntoView()
  })()`)
  await expect
    .poll(() => read('last'))
    .toBe(await d.guest("getComputedStyle(document.querySelector('#longfeed').firstElementChild).color"))
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(() => read('last')).toBe('rgb(0, 0, 0)')
  await expect.poll(() => read('first')).toBe('rgb(255, 255, 255)')
})

test('transitions and focus do not retint an existing Boost and new Code CSS is picked up without pointer motion', async ({
  desktop: d,
}) => {
  const panel = await openEditor(
    d,
    `
    const style=document.createElement('style')
    style.textContent=[
      '#source,#motion,#editor { background-color: white; color:black; }',
      '#motion { transition: background-color 85ms ease, color 90ms linear; }',
      '#motion:focus { background-color: black; color:white; }'
    ].join(' ')
    document.head.append(style)
    document.body.innerHTML='<section id="source">Plain</section><section id="motion" tabindex="0">Dynamic</section><section id="editor">Code</section>'
  `,
  )
  const colors = (id: string) =>
    d.guest<string[]>(`(()=>{
    const style=getComputedStyle(document.querySelector('#${id}'))
    return [style.backgroundColor,style.color]
  })()`)
  await panel.getByLabel('Highlight color').press('ArrowUp')
  await expect.poll(() => colors('source')).not.toEqual(['rgb(255, 255, 255)', 'rgb(0, 0, 0)'])
  const expected = await colors('source')
  await expect.poll(() => colors('motion')).toEqual(expected)
  // The startup transition has finished. Each style refresh must sample
  // the underlying page, even when reading it would itself start a fade.
  await refreshDuringTransition(d)
  expect(await colors('motion')).toEqual(expected)
  await d.guest("document.querySelector('#motion').focus()")
  await expect.poll(() => colors('motion')).toEqual([...expected].reverse())
  await d.guest("document.querySelector('#motion').blur()")
  await expect.poll(() => colors('motion')).toEqual(expected)
  await panel.getByRole('button', { name: 'Code', exact: true }).click()
  const css = panel.getByLabel('Boost CSS')
  await css.fill('body #editor { background-color:black; color:white;letter-spacing:7px; }')
  await expect
    .poll(() => d.guest("getComputedStyle(document.querySelector('#editor')).letterSpacing"))
    .toBe('7px')
  await expect.poll(() => colors('editor')).toEqual([...expected].reverse())
  // Monaco mirrors only the current selection in its hidden textarea.
  // Delete in the editor itself, even when that textarea is already empty.
  await css.press(mod + '+a')
  await css.press('Backspace')
  await expect
    .poll(() => d.guest("getComputedStyle(document.querySelector('#editor')).letterSpacing"))
    .toBe('normal')
  await expect.poll(() => colors('editor')).toEqual(expected)
})

test('a transparent page tints the canvas chosen by the site and gives it back on Reset', async ({
  desktop: d,
}) => {
  const panel = await openEditor(
    d,
    `
    const html=document.documentElement
    html.style.cssText='color-scheme:dark;background:transparent;'
    document.body.style.cssText='background:transparent;'
    document.body.innerHTML='<div id="black" style="background:#121212">Dark canvas</div><div id="white" style="background:#fff">Light canvas</div>'
  `,
  )
  const bg = (key: string) =>
    d.guest<string>("getComputedStyle(document.querySelector('" + key + "')).backgroundColor")
  expect(await bg('html')).toBe('rgba(0, 0, 0, 0)')
  await panel.getByLabel('Highlight color').press('ArrowUp')
  await expect.poll(() => bg('#black')).not.toBe('rgb(18, 18, 18)')
  await expect.poll(() => bg('html')).toBe(await bg('#black'))
  await d.guest("document.documentElement.style.colorScheme='light'")
  await expect.poll(() => bg('html')).toBe(await bg('#white'))
  await d.guest("document.body.style.backgroundColor='white'")
  await expect.poll(() => bg('html')).toBe('rgba(0, 0, 0, 0)')
  expect(await bg('body')).toBe(await bg('#white'))
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(() => bg('body')).toBe('rgb(255, 255, 255)')
  expect(await bg('html')).toBe('rgba(0, 0, 0, 0)')
})

test('Boost Size cycles the whole viewport without rewriting fonts or image CSS and Case cycles in place', async ({
  desktop: d,
}, info) => {
  const panel = await openEditor(
    d,
    `
    const rules = document.createElement('style')
    rules.textContent = 'html{font-size:20px}body{font-size:18px}#px{font-size:25px}#px::after{content:"!";font-size:16px}#em{font-size:1.2em}#rem{font-size:1rem}img{width:4rem;height:3rem}'
    document.head.append(rules)
    document.body.innerHTML = '<div id="px">pixel<span id="em">relative</span></div><span id="rem">root</span><span id="live"></span><div id="host"></div><img>'
    document.querySelector('#host').attachShadow({mode:'open'}).innerHTML='<b style="font-size:15px">shadow</b>'
  `,
  )
  const sizes = () =>
    d.guest<number[]>(`(()=>{
    const font = (el,pseudo) => parseFloat(getComputedStyle(el,pseudo).fontSize)
    const get = s => document.querySelector(s)
    return [font(document.body), font(get('#px')), font(get('#px'),'::after'),
      font(get('#em')), font(get('#rem')), font(get('#host').shadowRoot.firstChild),
      get('img').width, get('img').height]
  })()`)
  const original = [18, 25, 16, 30, 20, 15, 80, 60]
  expect(await sizes()).toEqual(original)
  const ratio = await d.guest<number>('devicePixelRatio')
  const width = await d.guest<number>('innerWidth')
  const size = panel.locator('[data-size]')
  const letterCase = panel.locator('[data-case]')
  await expect(size).toHaveText('Size')
  await expect(letterCase).toHaveText('Case')
  const grow = async (percent: number) => {
    await size.click()
    await expect(size).toHaveText(percent === 100 ? 'Size' : percent + '%')
    await expect(d.page.locator('.toast')).toHaveText(percent + '%')
    await expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo((ratio * percent) / 100, 3)
    expect(Math.abs((await d.guest<number>('innerWidth')) - (width * 100) / percent)).toBeLessThan(1.5)
    expect((await sizes()).map((v) => Math.round(v * 10) / 10)).toEqual(original)
  }
  await grow(110)
  await grow(125)
  await grow(150)
  await d.snap(info.outputPath('boost-size.png'))
  await d.guest(
    `document.querySelector('#live').innerHTML='<strong style="font-size:10px">added</strong>'`,
  )
  const liveSize = () =>
    d.guest<string>("getComputedStyle(document.querySelector('#live strong')).fontSize")
  await expect.poll(liveSize).toBe('10px')
  await d.guest("document.querySelector('#live strong').style.fontSize='15px'")
  await expect.poll(liveSize).toBe('15px')
  for (const [label, expected] of [
    ['AA', 'uppercase'],
    ['aa', 'lowercase'],
    ['Aa', 'capitalize'],
    ['Case', 'none'],
  ]) {
    await letterCase.click()
    await expect(letterCase).toHaveText(label)
    await expect
      .poll(() => d.guest("getComputedStyle(document.querySelector('#px')).textTransform"))
      .toBe(expected)
  }
  await panel.locator('.boost-wheel').click({ position: { x: 50, y: 45 } })
  await grow(90)
  await grow(100)
  await expect.poll(sizes).toEqual(original)
  await expect.poll(liveSize).toBe('15px')
})

test('Boost zoom follows the site, honors a later manual choice and previews when off', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'next')
  await d.ready('Italian Gardens')
  const ratio = await d.guest<number>('devicePixelRatio')
  const zoom = (level: number) =>
    expect.poll(() => d.guest<number>('devicePixelRatio')).toBeCloseTo(level * ratio, 3)
  await d.guestKey('=', [primary])
  await zoom(1.1)
  await d.open()
  await d.ready('Hotel de Russie')
  const site = () => d.page.locator('.page-frame.active .dev-toolbar').getByLabel('Site Settings')
  const editor = () => d.page.getByRole('dialog', { name: 'Boost Editor' })
  const size = () => editor().locator('[data-size]')
  const toggle = () => d.page.getByRole('switch', { name: 'My Boost' })
  const edit = () => d.page.getByLabel('Edit My Boost')
  const done = () => editor().getByLabel('Done', { exact: true }).click()
  await site().click()
  await d.page.getByRole('button', { name: 'New Boost' }).click()
  for (let i = 0; i < 3; i++) await size().click()
  await zoom(1.5)
  await done()
  await d.page.locator('.today .tab').filter({ hasText: 'Italian Gardens' }).click()
  await d.ready('Italian Gardens')
  await zoom(1.5)
  await site().click()
  await expect(d.page.getByLabel('Reset Zoom')).toHaveText('150%')
  await toggle().click()
  await zoom(1.1)
  await edit().click()
  await zoom(1.5)
  expect((await d.snapshot()).boosts[0].enabled).toBe(false)
  await done()
  await zoom(1.1)
  await site().click()
  await toggle().click()
  await zoom(1.5)
  await d.page.keyboard.press('Escape')
  await d.guestKey('=', [primary])
  await zoom(1.75)
  await d.guestKey('r', [primary])
  await d.ready('Italian Gardens')
  await zoom(1.75)
  await d.restart()
  await d.ready('Italian Gardens')
  await zoom(1.75)
  await site().click()
  await edit().click()
  await expect(size()).toHaveText('150%')
  await size().click()
  await zoom(0.9)
  await editor().getByLabel('Undo').click()
  await zoom(1.75)
  await size().click()
  await zoom(0.9)
  await done()
  await site().click()
  await toggle().click()
  await zoom(1.75)
})

test('Boost lettering and fill crossfade together while the action changes immediately', async ({
  desktop: d,
}, info) => {
  const panel = await openEditor(d, '')
  const p = d.page
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const size = panel.locator('[data-size]')
  await panel.evaluate(async (el) => {
    await Promise.allSettled(el.getAnimations().map((anim) => anim.finished))
  })
  await size.hover()
  const initial = await size.boundingBox()
  expect(initial).toMatchObject({ width: 69.5, height: 38 })
  await size.evaluate((button) => {
    button.addEventListener(
      'transitionrun',
      () => {
        for (const effect of button.getAnimations({ subtree: true })) {
          effect.pause()
          effect.currentTime = 100
        }
      },
      { once: true },
    )
  })
  await size.click()
  await expect(size).toHaveAccessibleName('110%')
  await expect(size).toHaveText('110%')
  const layers = () =>
    size.evaluate((button) =>
      Array.from(button.children).map((layer) => Number(getComputedStyle(layer).opacity)),
    )
  await expect.poll(async () => (await layers()).filter((v) => v > 0 && v < 1).length).toBe(2)
  const [leaving, entering] = await layers()
  expect(entering).toBeCloseTo(0.685, 2)
  expect(leaving + entering).toBeCloseTo(1, 4)
  expect(await size.boundingBox()).toEqual(initial)
  expect(await size.locator('[aria-hidden="false"]').boundingBox()).toEqual(initial)
  await d.snap(info.outputPath('boost-half-cycle.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1' && process.env.ARC_DETAIL_SAMPLES === '1') {
    // Keep the fill and both captions paused at the same instant.
    const session = await p.context().newCDPSession(p)
    try {
      await session.send('Emulation.setDeviceMetricsOverride', {
        width: 1024,
        height: 640,
        mobile: false,
        deviceScaleFactor: 2,
      })
      await p.waitForFunction(() => devicePixelRatio === 2)
      const { data } = await session.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      const image = Buffer.from(data, 'base64')
      expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([2048, 1280])
      await writeFile(info.outputPath('boost-half-cycle-2x.png'), image)
    } finally {
      await session.send('Emulation.clearDeviceMetricsOverride')
      await session.detach()
    }
  }
  // Retarget the running animation. A rapid third press should not
  // flash the initial label or wait for the previous value to settle.
  await size.evaluate((button) => {
    for (const animation of button.getAnimations({ subtree: true })) animation.play()
  })
  await size.click()
  await size.click()
  await expect(size).toHaveAccessibleName('150%')
  await expect.poll(layers).toEqual([0, 0, 0, 1, 0])
  const file = info.outputPath('boost-red-cycle.png')
  // CSS can finish before the last composited frame is visible, in
  // particular when several animations retarget under load at 2x.
  await expect(async () => {
    await d.snap(file)
    const ramp = await d.app.evaluate(
      ({ nativeImage }, { file, rect, width }) => {
        const image = nativeImage.createFromPath(file)
        const stride = image.getSize().width
        const scale = stride / width
        const pixels = image.toBitmap()
        const sample = (y: number) => {
          const x = Math.floor((rect.x + 10) * scale)
          const row = Math.floor((rect.y + y) * scale)
          const i = 4 * (stride * row + x)
          return [pixels[i + 2], pixels[i + 1], pixels[i]]
        }
        return [sample(5), sample(32)]
      },
      { file, rect: initial!, width: await p.evaluate(() => innerWidth) },
    )
    for (const [red, green, blue] of ramp) {
      expect(red).toBeGreaterThan(180)
      expect(red).toBeLessThan(214)
      expect(green).toBeLessThan(47)
      expect(blue).toBeLessThan(50)
    }
    expect(ramp[0][1] - ramp[1][1]).toBeGreaterThan(8)
    expect(ramp[0][2] - ramp[1][2]).toBeGreaterThan(8)
  }).toPass({ timeout: 6000 })
  const invert = panel.getByRole('button', { name: 'Invert lightness' })
  await expect(invert).toHaveAttribute('aria-pressed', 'false')
  await invert.click()
  await expect(invert).toHaveAttribute('aria-pressed', 'true')
  await expect(invert).toHaveCSS('transition-duration', '0.2s, 0.2s')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const letterCase = panel.locator('[data-case]')
  await letterCase.click()
  await expect(letterCase).toHaveAccessibleName('Case: uppercase')
  await expect(letterCase).toHaveText('AA')
  expect(await letterCase.evaluate((button) => button.getAnimations({ subtree: true }).length)).toBe(0)
  await size.click()
  expect(await layers()).toEqual([0, 0, 0, 0, 1])
  await expect(size).toHaveAccessibleName('90%')
})

test('Boost follows nested same-origin articles and document changes while respecting opaque frames', async ({
  desktop: d,
}) => {
  const panel = await openEditor(
    d,
    `
    return (async()=>{
      document.body.innerHTML='<div style="background:white;color:black" id="guide">Guide</div>'
      window.loadArticle=async (frame)=>{
        await new Promise(resolve=>{
          frame.onload=()=>resolve()
          frame.srcdoc='<body><section tabindex="0">Article</section></body>'
        })
        const doc=frame.contentDocument
        const local=new frame.contentWindow.CSSStyleSheet()
        local.replaceSync('section{background:white;color:black} section:focus{background:black;color:white}')
        doc.adoptedStyleSheets=[local]
        window.article=doc.querySelector('section')
      }
      window.outer=document.body.appendChild(document.createElement('iframe'))
      await new Promise(resolve=>{
        outer.onload=()=>resolve()
        outer.srcdoc='<body></body>'
      })
      const owner=outer.contentDocument
      window.inner=owner.body.appendChild(owner.createElement('iframe'))
      await loadArticle(inner)
      const opaque=document.createElement('iframe')
      opaque.setAttribute('sandbox','allow-scripts')
      opaque.srcdoc='<body style="background:white"><script>onmessage=()=>parent.postMessage(getComputedStyle(document.body).backgroundColor,"*")</script>'
      await new Promise(resolve=>{
        opaque.onload=()=>resolve()
        document.body.append(opaque)
      })
      window.sampleOpaque=()=>new Promise(resolve=>{
        const reply=e=>{
          if(e.source!==opaque.contentWindow)return
          window.removeEventListener('message',reply)
          resolve(e.data)
        }
        window.addEventListener('message',reply)
        opaque.contentWindow.postMessage(true,'*')
      })
      return true
    })()
  `,
  )
  const sample = () =>
    d.guest<{
      base: string
      dark: string
      color: string
      text: string
      canvas: string
      sheets: number
      markers: number
    }>(`(()=>{
    const doc=article.ownerDocument
    const site=getComputedStyle(document.querySelector('#guide')), style=getComputedStyle(article)
    return {
      base:site.backgroundColor,dark:site.color,color:style.backgroundColor,text:style.color,
      canvas:getComputedStyle(doc.documentElement).backgroundColor,sheets:doc.adoptedStyleSheets.length,
      markers:article.getAttributeNames().filter(key=>key.startsWith('data-arc-color-')).length,
    }
  })()`)
  const original = await sample()
  expect(original).toMatchObject({
    base: 'rgb(255, 255, 255)',
    color: 'rgb(255, 255, 255)',
    canvas: 'rgba(0, 0, 0, 0)',
    sheets: 1,
    markers: 0,
  })
  const handle = panel.getByLabel('Highlight color')
  await handle.press('ArrowUp')
  await expect.poll(async () => (await sample()).base).not.toBe(original.base)
  const { base, dark } = await sample()
  await expect
    .poll(sample, { timeout: 3500 })
    .toMatchObject({ color: base, text: dark, canvas: original.canvas, sheets: 2, markers: 1 })
  await d.guest('article.focus()')
  await expect.poll(sample).toMatchObject({ color: dark, text: base })
  await d.guest('loadArticle(inner)')
  await expect.poll(sample).toMatchObject({ color: base, text: dark, sheets: 2, markers: 1 })
  await handle.press('ArrowLeft')
  await expect.poll(async () => (await sample()).base).not.toBe(base)
  const next = await sample()
  await expect.poll(sample).toMatchObject({ color: next.base, text: next.dark, sheets: 2, markers: 1 })
  expect(await d.guest('sampleOpaque()')).toBe(original.base)
  await panel.getByLabel('Reset to original colors').click()
  await expect.poll(sample).toEqual(original)
})
