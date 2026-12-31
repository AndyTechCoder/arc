import { expect, type Desktop } from './browser'

export async function mockForms(d: Desktop, profileId?: string) {
  const id = profileId ?? (await d.snapshot()).profiles[0].id
  await d.app.evaluate(({ session }, id) => {
    const isolated = session.fromPartition('persist:arc-' + id)
    isolated.protocol.handle(
      'https',
      () =>
        new Response(
          `<!doctype html><meta charset="utf-8"><title>Test form</title>
    <style>input{display:block;width:300px;height:42px;margin:18px;}</style>
    <form onsubmit="event.preventDefault();document.body.dataset.submitted='yes'">
      <input id="user" autocomplete="username">
      <input id="secret" type="password" autocomplete="current-password">
      <input id="payment" type="text" autocomplete="cc-number">
      <input id="postcode" autocomplete="shipping postal-code">
      <input id="street" autocomplete="shipping street-address">
      <button>Submit test</button>
    </form>`,
          { headers: { 'content-type': 'text/html' } },
        ),
    )
  }, id)
}

export async function fieldLabels(d: Desktop, id: string) {
  await d.app.evaluate(({ Menu }) => {
    const type = Menu as typeof Menu & { fieldLabels?: string[] }
    delete type.fieldLabels
    const popup = Menu.prototype.popup
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = popup
      type.fieldLabels = this.items.map((row) => row.label)
      options?.callback?.()
    }
  })
  await d.guestClick('#' + id, [], undefined, 'right')
  const result = () =>
    d.app.evaluate(({ Menu }) => (Menu as typeof Menu & { fieldLabels?: string[] }).fieldLabels)
  await expect.poll(result).toBeDefined()
  return result()
}
