// Some consent SDKs keep a scroll lock on the page even when the
// notice was hidden. Pair a *matched* selector from our bundled lists
// with that SDK's class. Do not remove classes, set consent or override
// a modal dialog. Removing the notice or stylesheet restores site CSS.
const locks = [
  ['#didomi-notice', 'didomi-popup-open', '#didomi-popup'],
  ['.didomi-notice-banner', 'didomi-popup-open', '#didomi-popup'],
  ['#didomi-host', 'didomi-popup-open', ''],
  ['#onetrust-banner-sdk', 'ot-overflow-hidden', '#onetrust-pc-sdk'],
  ['#onetrust-consent-sdk', 'ot-overflow-hidden', ''],
] as const

export function bannerScrollStyles(css: string) {
  if (!css.includes('didomi') && !css.includes('onetrust')) return css
  const lines = css.split('\n')
  for (const [selector, lock, preferences] of locks) {
    // Ghostery joins plain hiding selectors with comma + newline.
    // A descendant or site exception is not a match for the notice.
    if (
      !lines.some(
        (line) => line === selector + ',' || line === selector + ' { display: none !important; }',
      )
    )
      continue
    const skip = preferences
      ? `:not(:has(${preferences}:not([hidden],[aria-hidden=true],.ot-hide)))`
      : ''
    css += `\n:is(html,body).${lock}:has(${selector}):not(:has(:modal))${skip} { overflow-y: auto !important; }`
  }
  return css
}
