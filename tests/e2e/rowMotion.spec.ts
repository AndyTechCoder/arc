import { test, expect, primary } from './browser'

test('eight rapid close presses in one spot archive eight rows while the departing labels fade', async ({
  desktop: d,
}, info) => {
  test.slow()
  await d.skip()
  const p = d.page
  for (let i = 1; i <= 9; i++) {
    await d.open(d.url + 'tab-' + i)
    await d.ready('A postcard from Rome')
    await d.guest('document.title="Page ' + i + '"')
    await expect(p.locator('.side-row.current .row-title')).toContainText('Page ' + i)
  }
  const before = (await d.snapshot()).spaces[0].today
  const rows = p.locator('.today .side-row.tab')
  await rows.first().hover()
  const close = rows.first().locator('.row-close')
  await expect(close).toBeVisible()
  const b = (await close.boundingBox())!
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await p.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.leaving-labels')!
    const observation = {
      targets: [] as string[],
      labels: [] as string[],
      clicks: [] as number[],
      durations: [] as number[],
      firstFrame: [] as string[],
    }
    Object.assign(globalThis, { observation })
    document.addEventListener(
      'pointerdown',
      (e) => {
        const node = e.target as Element
        const row = node.closest('.side-row')
        observation.targets.push(
          [
            node.tagName,
            node.getAttribute('class'),
            row?.getAttribute('aria-label'),
            Math.round(performance.now()),
            e.clientX,
            e.clientY,
            row?.getBoundingClientRect().y,
          ].join('/'),
        )
        if (node?.closest('.row-close')) observation.clicks.push(performance.now())
      },
      true,
    )
    new MutationObserver((records) => {
      for (const record of records)
        for (const el of record.addedNodes) {
          if (!(el instanceof HTMLElement)) continue
          observation.labels.push(el.dataset.label || '')
          const [x, y] = observation.targets[0].split('/').slice(-3, -1).map(Number)
          const stack = document.querySelector('.today .side-row.tab')
          const moving =
            stack?.getAnimations({ subtree: true }).filter((anim) => anim.id === 'sidebar-row-motion') ??
            []
          // Force the most demanding frame, when the incoming row is still
          // one full pitch below the pointer. Inspect before painting.
          for (const anim of moving) anim.currentTime = 0
          const hit = document.elementFromPoint(x, y)?.closest('.row-close')?.closest('.side-row')
          observation.firstFrame.push(hit?.getAttribute('aria-label') || 'miss')
          for (const a of el.getAnimations())
            observation.durations.push(Number(a.effect?.getTiming().duration))
        }
    }).observe(root, { childList: true })
  })
  for (let i = 0; i < 8; i++) {
    await p.mouse.down({ clickCount: i + 1 })
    await p.mouse.up({ clickCount: i + 1 })
    if (i < 7) await p.waitForTimeout(167)
  }
  const observed = await p.evaluate(
    () =>
      Reflect.get(globalThis, 'observation') as {
        targets: string[]
        clicks: number[]
        labels: string[]
        durations: number[]
        firstFrame: string[]
      },
  )
  await info.attach('archive-times', { body: JSON.stringify(observed), contentType: 'application/json' })
  expect(observed.clicks, observed.targets.join('\n')).toHaveLength(8)
  await expect(rows).toHaveCount(1)
  await expect(p.getByLabel('Tab name', { exact: true })).toHaveCount(0)
  expect((await d.snapshot()).archive.map((a) => a.tab.id)).toEqual(before.slice(0, 8).reverse())
  expect(observed.durations).toContain(220)
  expect(observed.labels[0]).toBe('Page 9')
  expect(observed.firstFrame).toEqual(Array.from({ length: 8 }, (_, i) => 'Page ' + (8 - i)))
  await expect(p.locator('.leaving-labels span')).toHaveCount(0)
})

test('pinning a tab moves it from its current position in 120 ms without an extra arrival fade', async ({
  desktop: d,
}) => {
  await d.skip()
  await d.open()
  await d.ready('Hotel de Russie')
  const p = d.page
  const label = p.locator('.today .side-row.current')
  await label.evaluate(async (row) => {
    await Promise.allSettled(row.getAnimations().map((a) => a.finished))
    const id = (row as HTMLElement).dataset.item
    const start = row.getBoundingClientRect().top
    const observer = new MutationObserver(() => {
      const into = document.querySelector<HTMLElement>('.pinned [data-item="' + id + '"]')
      if (!into) return
      observer.disconnect()
      const move = into.getAnimations().find((a) => a.id === 'sidebar-row-motion')
      if (move) {
        move.pause()
        move.currentTime = 0
        const offset = into.getBoundingClientRect().top - start
        into.dataset.delta = String(offset)
        into.dataset.duration = String(move.effect?.getTiming().duration)
        into.dataset.opacity = getComputedStyle(into).opacity
        move.play()
      }
    })
    observer.observe(document.querySelector('.pinned')!, { childList: true, subtree: true })
  })
  await d.guestKey('D', [primary])
  const row = p.locator('.pinned .side-row.current')
  await expect(row).toHaveAttribute('data-duration', '120')
  expect(Number(await row.getAttribute('data-delta'))).toBeCloseTo(0, 1)
  await expect(row).toHaveAttribute('data-opacity', '1')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await d.guestKey('D', [primary])
  await expect(label).toBeVisible()
  expect(
    await label.evaluate((node) => node.getAnimations().some((a) => a.id === 'sidebar-row-motion')),
  ).toBe(false)
})
