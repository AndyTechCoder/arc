import type { Page } from '@playwright/test'
import { expect } from './browser'

export async function resizeSidebar(p: Page, target: number) {
  const grip = p.getByRole('separator', { name: 'Resize Sidebar' })
  const width = Number(await grip.getAttribute('aria-valuenow'))
  if (width !== target) {
    const start = (await grip.boundingBox())!
    const x = start.x + start.width / 2
    await p.mouse.move(x, 180)
    await p.mouse.down()
    await p.mouse.move(x + target - width, 180, { steps: 4 })
    await p.mouse.up()
  }
  await expect(p.locator('.sidebar')).toHaveCSS('width', target + 'px')
}
