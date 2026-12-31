import type { Locator } from '@playwright/test'

// Use the page's actual action menu and focus routing in a split.
export async function searchAction(button: Locator, label: 'Make default' | 'Deactivate' | 'Delete') {
  await button.click()
  await button.page().getByRole('menu').getByRole('menuitem', { name: label, exact: true }).click()
}
