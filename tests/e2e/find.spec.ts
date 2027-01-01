import { test, expect, primary, mod, type Desktop } from './browser'

import { applicationAction as menu } from './nativeMenu'
const field = (d: Desktop) => d.page.getByRole('textbox', { name: 'Find in page' })
const count = (d: Desktop) => d.page.locator('.find [role=status]')

test('Find waits for committed input before revealing hidden text or replacing the last search', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.body.innerHTML='<p>Tokyo</p><p>東京</p><p>東京</p><div style="height:3000px"></div><section id="answer" hidden="until-found">とうきょう</section>';
    window.revealed=0;document.addEventListener('beforematch',()=>window.revealed++);void 0`)
  await d.guestKey('F', [primary])
  const input = field(d)
  await input.fill('Tokyo')
  await expect(count(d)).toHaveText('1/1')
  await input.selectText()
  const cdp = await d.page.context().newCDPSession(d.page)
  try {
    const compose = (text: string) =>
      cdp.send('Input.imeSetComposition', {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      })
    await compose('とうきょう')
    await expect(input).toHaveValue('とうきょう')
    // An unwanted search can reveal an element as well as move the viewport.
    await d.guest('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
    expect(await d.guest('[revealed,scrollY,document.getElementById("answer").hidden]')).toEqual([
      0,
      0,
      'until-found',
    ])
    await expect(count(d)).toHaveText('1/1')
    for (const key of ['Enter', 'Escape', 'ArrowDown', 'ArrowUp']) {
      const handledByIME = await input.evaluate(
        (el, key) =>
          el.dispatchEvent(
            new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }),
          ),
        key,
      )
      expect(handledByIME).toBe(true)
    }
    await expect(input).toBeFocused()
    await cdp.send('Input.insertText', { text: '東京' })
    await expect(input).toHaveValue('東京')
    await expect(count(d)).toHaveText('1/2')
    await input.press('Enter')
    await expect(count(d)).toHaveText('2/2')
    await compose('の')
    await expect(input).toHaveValue('東京の')
    await compose('')
    await expect(input).toHaveValue('東京')
    await expect(count(d)).toHaveText('2/2')
    await input.press('Escape')
    await d.guestKey('F', [primary])
    await expect(input).toHaveValue('東京')
    await input.fill('とうきょう')
    await expect(count(d)).toHaveText('1/1')
    await expect.poll(() => d.guest('revealed')).toBe(1)
    await expect.poll(() => d.guest('scrollY')).toBeGreaterThan(1000)
  } finally {
    await cdp.detach()
  }
})

test('Find positions itself over the page and navigation wraps in both directions without leaving the field', async ({
  desktop: d,
}, info) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("p").textContent="Rome, Rome, and Rome"')
  await d.guestKey('F', [primary])
  const input = field(d)
  await expect(input).toBeFocused()
  await expect(input).toHaveAttribute('placeholder', 'Find in page…')
  await d.snap(info.outputPath('find-empty.png'))
  if (process.env.ARC_TYPE_SAMPLES === '1') {
    const { sampleFindLabels } = await import('./findLabels')
    await sampleFindLabels(d.page, info)
  }
  await expect(input).toBeFocused()
  const where = await d.page.locator('.find').boundingBox()
  const page = await d.page.locator('.page-frame.active webview').boundingBox()
  expect(where).toMatchObject({
    x: page!.x + page!.width - 310,
    y: page!.y + 10,
    width: 300,
    height: 32,
  })
  await expect(d.page.getByRole('button', { name: 'Next Match' })).toHaveCount(0)
  await input.fill('Rome')
  await expect(count(d)).toHaveText('1/3')
  await input.press('Enter')
  await expect(count(d)).toHaveText('2/3')
  await expect(input).toHaveValue('Rome')
  expect(
    await d.page.locator('.find').evaluate((bar) => {
      const { x, y } = bar.getBoundingClientRect()
      return Array.from(bar.querySelectorAll('button'), (button) => {
        const item = button.getBoundingClientRect()
        return [item.x - x, item.y - y, item.width, item.height]
      })
    }),
  ).toEqual([
    [213, 3, 26, 26],
    [239, 3, 26, 26],
    [271, 3, 26, 26],
  ])
  await d.snap(info.outputPath('find-three.png'))
  // A match step must leave the range, including its active end, alone.
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(1, 3, 'backward'))
  for (const [key, index] of [
    ['ArrowDown', '3/3'],
    ['ArrowDown', '1/3'],
    ['ArrowUp', '3/3'],
    ['ArrowUp', '2/3'],
  ] as const) {
    await input.press(key)
    await expect(count(d)).toHaveText(index)
    await expect(input).toBeFocused()
    expect(
      await input.evaluate((el: HTMLInputElement) => [
        el.value,
        el.selectionStart,
        el.selectionEnd,
        el.selectionDirection,
      ]),
    ).toEqual(['Rome', 1, 3, 'backward'])
  }
  for (const modifier of ['shiftKey', 'metaKey', 'altKey', 'ctrlKey']) {
    const edited = await input.evaluate(
      (el, modifier) =>
        el.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'ArrowUp',
            bubbles: true,
            cancelable: true,
            [modifier]: true,
          }),
        ),
      modifier,
    )
    expect(edited).toBe(true)
  }
  await input.press(mod + '+g')
  await expect(count(d)).toHaveText('3/3')
  await d.page.getByRole('button', { name: 'Next Match' }).click()
  await expect(count(d)).toHaveText('1/3')
  await expect(input).toBeFocused()
  await input.press('Shift+Enter')
  await expect(count(d)).toHaveText('3/3')
  await input.press(mod + '+Shift+g')
  await expect(count(d)).toHaveText('2/3')
  await input.press(mod + '+f')
  await expect
    .poll(() => input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
    .toEqual([0, 4])
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  await d.guestKey('F', [primary])
  await expect(input).toHaveValue('Rome')
  await input.fill('Milan')
  await expect(count(d)).toHaveText('NOT FOUND')
  await expect(d.page.locator('.find button')).toHaveCount(1)
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(2, 2))
  await input.press('ArrowDown')
  expect(await input.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(2)
  await expect(count(d)).toHaveText('NOT FOUND')
  await d.snap(info.outputPath('find-none.png'))
  await input.fill('')
  await expect(count(d)).toHaveText('')
  await d.page.getByRole('button', { name: 'Close Find' }).click()
  await expect(input).toHaveCount(0)
  await expect.poll(() => d.guest('document.hasFocus()')).toBe(true)
})

test('Use Selection to Find and Jump to Selection work on the live selection without copying to the clipboard', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open(d.url + 'postcard')
  await d.ready('A postcard from Rome')
  await d.app.evaluate(({ clipboard }) => {
    clipboard.writeText = () => {
      throw new Error('Find wrote to the clipboard')
    }
    clipboard.write = () => {
      throw new Error('Find wrote to the clipboard')
    }
  })
  await d.guest(`const label=document.getElementById('long-quote')
    getSelection().selectAllChildren(label);scrollTo(0,0);true`)
  expect(await d.guest('scrollY')).toBe(0)
  await menu(d, 'jumpSelection')
  await expect.poll(() => d.guest('scrollY')).toBeGreaterThan(1000)
  await menu(d, 'findSelection')
  await expect(field(d)).toHaveValue('Postcard from Villa Borghese')
  await expect(count(d)).toHaveText('1/1')
  await field(d).press('Escape')
  expect(JSON.stringify(await d.snapshot())).not.toContain('Postcard from Villa Borghese')
})

test('a new search ignores late results, avoids the highlighted match, and stays on the active split or Peek', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guestClick('#link', ['alt'])
  await d.ready('Italian Gardens')
  await d.guest(
    `document.body.insertAdjacentHTML('beforeend','<div style="position:fixed;right:15px;top:13px">Top right</div>')`,
  )
  await d.guestKey('F', [primary])
  const active = d.page.locator('.page-frame.active.split .find')
  await expect(active).toBeVisible()
  const input = field(d)
  await input.fill('q')
  await input.fill('Top right')
  await expect(count(d)).toHaveText('1/1')
  await expect(active).toHaveClass(/left/)
  await input.fill('Rome')
  await expect(count(d)).toHaveText('1/1')
  await expect(active).not.toHaveClass(/left/)
  await d.guestClick('#new', ['shift'])
  await d.ready('Around Rome')
  await expect(field(d)).toHaveCount(0)
  await d.guestKey('F', [primary])
  await expect(d.page.locator('.page-frame.peek .find')).toBeVisible()
  await expect(field(d)).toHaveValue('Rome')
  await field(d).press('Escape')
  await expect(d.page.locator('.page-frame.peek')).toBeVisible()
})

test('refresh retains Find and searches the new document, while a link navigation dismisses it', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("p").textContent="Rome and Rome"')
  await d.guestKey('F', [primary])
  const input = field(d)
  await input.fill('Rome')
  await expect(count(d)).toHaveText('1/2')
  await input.press('Enter')
  await expect(count(d)).toHaveText('2/2')
  await input.press(mod + '+r')
  await expect(count(d)).toHaveText('1/1')
  await expect(input).toHaveValue('Rome')
  await d.guest('location.hash = "journal"')
  await expect.poll(() => d.guest('location.hash')).toBe('#journal')
  await expect(input).toHaveValue('Rome')
  await d.guest('document.querySelector("p").textContent="Florence"')
  await input.fill('Florence')
  await expect(count(d)).toHaveText('1/1')
  await menu(d, 'forceReload')
  await expect(count(d)).toHaveText('NOT FOUND')
  await expect(input).toHaveValue('Florence')
  await d.guestClick('#link')
  await d.ready('Italian Gardens')
  await expect(input).toHaveCount(0)
  await d.guestKey('F', [primary])
  await expect(input).toHaveValue('Florence')
})

test('Jump to Selection reveals a line inside both scrolling axes and leaves an already visible range alone', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest(`document.body.innerHTML='<main style="margin-top:1560px; width:342px; height:238px; overflow:auto; border:6px solid; scroll-behavior:smooth"><pre style="margin:724px 0 550px 24px; width:248px; height:134px; overflow:auto; font:16px/24px monospace; border:5px solid"></pre></main><footer style="height:1300px"></footer>'
   const box=document.querySelector('main'), code=box.querySelector('pre')
   const line='Cypress walk', before='first line\\n'.repeat(123)+' '.repeat(140)
   code.textContent=before+line+' '.repeat(80)+'\\nnext line'.repeat(160)
   getSelection().setBaseAndExtent(code.firstChild,before.length+line.length,code.firstChild,before.length)
   window.jumpState=()=>{
    const s=getSelection(), a=s.getRangeAt(0).getBoundingClientRect()
    const inside=(el)=>{const box=el.getBoundingClientRect(), left=box.x+el.clientLeft,top=box.y+el.clientTop
     return a.left>=left&&a.right<=left+el.clientWidth&&a.top>=top&&a.bottom<=top+el.clientHeight}
    return {visible:inside(code)&&inside(box)&&a.top>=0&&a.bottom<=innerHeight&&a.left>=0&&a.right<=innerWidth,
       label:s.toString(),backwards:s.focusOffset<s.anchorOffset,focus:document.activeElement.tagName,offsets:[scrollY,box.scrollTop,code.scrollTop,code.scrollLeft]}
   };true`)
  const read = () => d.guest('jumpState()')
  await expect.poll(read).toMatchObject({ visible: false, offsets: [0, 0, 0, 0] })
  await menu(d, 'jumpSelection')
  await expect
    .poll(read)
    .toMatchObject({ visible: true, label: 'Cypress walk', backwards: true, focus: 'BODY' })
  const position = await read()
  await menu(d, 'jumpSelection')
  expect(await read()).toEqual(position)
})

test('Jump and Find use a word double-clicked inside nested open web components', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  // An artificial setBaseAndExtent can leave Chromium caching the inner
  // range on document.getSelection(). Use actual pointer events here.
  const pt = await d.guest<{ x: number; y: number }>(`(() => {
    document.body.innerHTML='<main style="margin-top:1300px;height:176px;overflow:auto"></main><footer style="height:1200px"></footer>'
    const main=document.querySelector('main')
    const article=main.attachShadow({mode:'open'}).appendChild(document.createElement('article'))
    const root=article.attachShadow({mode:'open'})
    root.innerHTML='<div style="padding:940px 0 640px"><span>Cypress walk</span></div>'
    const label=root.querySelector('span')
    window.inView=()=>{const r=label.getBoundingClientRect(), box=main.getBoundingClientRect()
      return r.top>=Math.max(0,box.top) && r.bottom<=Math.min(innerHeight,box.bottom)}
    label.scrollIntoView({block:'center', behavior:'instant'})
    const r=label.getBoundingClientRect()
    return {x:Math.round(r.x+18), y:Math.round(r.y+r.height/2)}
  })()`)
  const id = await d.page
    .locator('.page-frame.active webview')
    .first()
    .evaluate((v: Electron.WebviewTag) => v.getWebContentsId())
  await d.app.evaluate(
    ({ webContents }, { id, pt }) => {
      const wc = webContents.fromId(id)!
      wc.sendInputEvent({ type: 'mouseMove', ...pt })
      for (const clickCount of [1, 2]) {
        wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount, ...pt })
        wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount, ...pt })
      }
    },
    { id, pt },
  )
  const word = () => d.guest('getSelection().toString().trim()')
  await expect.poll(word).toBe('Cypress')
  expect(await d.guest("document.querySelector('main').scrollTop=0; scrollTo(0,0);inView()")).toBe(false)
  await menu(d, 'jumpSelection')
  await expect.poll(() => d.guest('inView()')).toBe(true)
  expect(await word()).toBe('Cypress')
  await menu(d, 'findSelection')
  await expect(field(d)).toHaveValue('Cypress')
  await expect(count(d)).toHaveText('1/1')
})

test('Jump and Find follow the focused article through nested frames without borrowing a neighboring selection', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const before = await d.guest(`(() => {
    document.body.innerHTML='<header>Old note</header><iframe></iframe><main style="width:430px;height:316px;overflow:auto;margin-top:1400px"><iframe style="display:block;width:374px;height:972px;margin:705px 0 640px;border:6px solid"></iframe></main><footer style="height:1300px"></footer>'
    const [neighbor,article]=document.querySelectorAll('iframe')
    neighbor.contentDocument.body.innerHTML='<p style="margin-top:999px">Another note</p>'
    const box=document.querySelector('main')
    article.contentDocument.body.innerHTML='<iframe style="margin:774px 0 5px;width:280px;height:152px"></iframe>'
    const inset=article.contentDocument.querySelector('iframe')
    inset.contentDocument.body.innerHTML='<p style="margin-top:780px">Piazza Navona</p><p style="margin-top:630px">Roma</p>'
    for(const frame of [neighbor,article,inset]){
      frame.contentWindow.focus()
      const label=frame.contentDocument.querySelector('p')
      if(label)frame.contentWindow.getSelection().selectAllChildren(label)
    }
    const label=inset.contentDocument.querySelector('p')
    window.articlePosition=()=>{
      const r=label.getBoundingClientRect(), c=inset.getBoundingClientRect(), a=article.getBoundingClientRect(), b=box.getBoundingClientRect()
      const line=c.top+inset.clientTop+r.top, y=a.top+article.clientTop+line
      return {focused:document.activeElement===article && article.contentDocument.activeElement===inset,
        visible:r.top>=0&&r.bottom<=inset.clientHeight&&line>=0&&line+r.height<=article.clientHeight&&y>=Math.max(0,b.top)&&y+r.height<=Math.min(b.bottom,innerHeight),
        neighbor:neighbor.contentWindow.scrollY, selection:inset.contentWindow.getSelection().toString().trim()}
    }
    return articlePosition()
  })()`)
  expect(before).toMatchObject({
    focused: true,
    visible: false,
    neighbor: 0,
    selection: 'Piazza Navona',
  })
  const text = (op: 'selection' | 'findSelection') =>
    d.page
      .locator('.page-frame.active webview')
      .first()
      .evaluate(
        (v: Electron.WebviewTag, op) => window.arc.request('guest', { id: v.getWebContentsId(), op }),
        op,
      )
  // The quote link would belong to the outer page. Neither operation
  // should return a selection from an invisible article.
  expect(await text('selection')).toBe('')
  await d.guest("document.querySelector('main iframe').style.opacity='0'")
  expect(await text('findSelection')).toBe('')
  await d.guest("document.querySelector('main iframe').style.opacity='1'")
  await menu(d, 'jumpSelection')
  await expect
    .poll(() => d.guest('articlePosition()'))
    .toMatchObject({ focused: true, visible: true, neighbor: 0, selection: 'Piazza Navona' })
  await menu(d, 'findSelection')
  await expect(field(d)).toHaveValue('Piazza Navona')
  await expect(count(d)).toHaveText('1/1')
})

test('Find selects a restored query before the first edit and never reselects it on the next frame', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  await d.guest('document.querySelector("p").textContent="Rome, Rome, and Rome"')
  const input = field(d)
  await d.guestKey('F', [primary])
  await input.fill('Rome')
  await expect(count(d)).toHaveText(/\/3$/)
  await input.press('Escape')
  await expect(input).toHaveCount(0)
  // Place the caret as soon as the field is mounted. A deferred select()
  // can otherwise overwrite input received before the next paint.
  await d.page.evaluate(() => {
    const watch = new MutationObserver(() => {
      const el = document.querySelector<HTMLInputElement>('.find input')
      if (!el) return
      watch.disconnect()
      el.dataset.restored = JSON.stringify([el.value, el.selectionStart, el.selectionEnd])
      el.setSelectionRange(2, 2)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          el.dataset.painted = 'yes'
        }),
      )
    })
    watch.observe(document.body, { childList: true, subtree: true })
  })
  await d.guestKey('F', [primary])
  await expect(input).toHaveAttribute('data-painted', 'yes')
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([
    2, 2,
  ])
  await expect(input).toHaveAttribute('data-restored', '["Rome",0,4]')
  await input.press(mod + '+f')
  await expect
    .poll(() => input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]))
    .toEqual([0, 4])
})
