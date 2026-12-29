import { expect, type Desktop } from './browser'

export async function pressControlTab(d: Desktop) {
  await d.page.keyboard.down('Control')
  await d.guestKey('Tab', ['control'])
  await expect(d.page.getByRole('listbox', { name: 'Recent Tabs' })).toBeVisible()
}

export async function waitForPreview(d: Desktop) {
  await expect
    .poll(() =>
      d.page.evaluate(async () => {
        const id = document.querySelector<HTMLElement>('.page-frame.active.visible')?.dataset.page
        if (!id) return false
        const images = await window.arc.request('previews', { ids: [id] })
        return images[id]?.startsWith('data:image/jpeg') ?? false
      }),
    )
    .toBe(true)
}
