import { test, expect, mod } from './browser'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWorkspace, openTab } from '../../src/shared/workspace'

test('long addresses show the origin from the first frame when switching Command Bar entry points', async ({
  desktop: d,
}) => {
  const data = createWorkspace()
  data.onboarded = true
  data.settings.devLocalhost = false
  openTab(data, d.url + '?info=' + 'abcdef12345'.repeat(43), {
    spaceId: data.spaces[0].id,
    zone: 'today',
  })
  await d.shutdown()
  await writeFile(join(d.profile, 'Sidebar.json'), JSON.stringify(data))
  await d.launch()
  await d.ready('A postcard from Rome')
  const p = d.page
  await p.evaluate(() => document.fonts.ready.then(() => {}))
  const address = p.locator('.sidebar .address')
  const field = p.locator('.command-input input')
  for (const entry of ['address', 't', 'address', 'l', 't']) {
    await p.evaluate(() => {
      const samples: number[][] = []
      const take = () => {
        const box = document.querySelector<HTMLElement>('.command')
        if (!box) return
        const input = box.querySelector<HTMLInputElement>('input')!
        const measure = (el: Element) => {
          const { x, y, width, height } = el.getBoundingClientRect()
          return [x, y, width, ...(el === box ? [] : [height])]
        }
        samples.push([
          ...measure(box),
          ...measure(input),
          input.selectionStart!,
          input.selectionEnd!,
          input.scrollLeft,
          document.activeElement === input ? 1 : 0,
        ])
        if (samples.length < 10) requestAnimationFrame(take)
      }
      const observer = new MutationObserver(() => {
        if (!document.querySelector('.command')) return
        observer.disconnect()
        take()
      })
      observer.observe(document.body, { childList: true, subtree: true })
      Object.assign(window, { openSamples: samples })
    })
    if (entry === 'address') await address.click()
    else await p.keyboard.press(mod + '+' + entry)
    await expect(field).toBeFocused()
    await p.waitForFunction(() => Reflect.get(window, 'openSamples').length >= 10)
    const samples = await p.evaluate(() => Reflect.get(window, 'openSamples') as number[][])
    // Result count and panel height can change as the Library answers.
    // The field and selected address must stay still.
    const length = entry === 't' ? 0 : (await field.inputValue()).length
    for (const sample of samples) {
      expect(sample, entry).toEqual(samples[0])
      expect(sample.slice(-4), entry).toEqual([0, length, 0, 1])
    }
    if (entry !== 't') {
      expect(length).toBeGreaterThan(450)
      await field.press('ArrowRight')
      await expect
        .poll(() => field.evaluate((el: HTMLInputElement) => el.scrollLeft))
        .toBeGreaterThan(100)
      expect(
        await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd]),
      ).toEqual([length, length])
    }
    await p.keyboard.press('Escape')
    await expect(field).toHaveCount(0)
  }
})
