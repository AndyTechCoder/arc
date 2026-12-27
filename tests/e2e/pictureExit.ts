import type { Page } from 'playwright'
import { expect } from '@playwright/test'

export async function exitVia(panel: Page, name: string) {
  // A native destroy may beat the click acknowledgement over CDP. Check
  // both the visible target before clicking and the resulting window close.
  const button = panel.getByLabel(name)
  await expect(button).toBeVisible()
  await button.click().catch((error) => {
    if (!String(error).includes('Target page, context or browser has been closed')) throw error
  })
  await expect.poll(() => panel.isClosed()).toBe(true)
}
