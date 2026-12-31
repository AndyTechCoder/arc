import { test, expect } from './browser'
test('measure the Mac sidebar search hint on a cream background', async ({ desktop: d }, info) => {
  await d.skip()
  const p = d.page
  await p.getByRole('button', { name: 'Switch to Work', exact: true }).click()
  const field = p.locator('button.address-body > span')
  await expect(field).toHaveText('Search or Enter URL...')
  for (let i = 0; i < 8; i++) {
    await field.evaluate((label, index) => {
      const frame =
        document.getElementById('sample') ?? document.body.appendChild(document.createElement('div'))
      frame.id = 'sample'
      frame.replaceChildren()
      frame.style.cssText =
        'position:fixed;inset:0;z-index:10000;pointer-events:none;background:#f0e0b8;color:#000;display:grid;grid-template-columns:repeat(5,174px);grid-auto-rows:24px;align-content:start;text-align:left'
      for (let row = 0; row < 25; row++) {
        for (let col = 0; col < 5; col++) {
          const hint = document.createElement('span')
          hint.textContent = label.textContent
          hint.style.cssText =
            'line-height:16px;padding:4px 0 4px 10px;color:rgba(0,0,0,0.30);font-size:13px;font-weight:' +
            (380 + row * 10) +
            ';letter-spacing:' +
            (-26 + ((index % 4) * 5 + col) * 2) / 100 +
            'px;-webkit-font-smoothing:' +
            (index < 4 ? 'antialiased' : 'auto')
          frame.appendChild(hint)
        }
      }
    }, i)
    await d.snap(info.outputPath('address-ink-' + i + '.png'))
  }
})
