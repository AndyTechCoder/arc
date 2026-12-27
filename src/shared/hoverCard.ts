import type { CardImage } from './linkMetadata'

export const hoverDelay = 1050
export interface HoverLink {
  watch: number
  url: string
  left: number
  top: number
  bottom: number
}

export function automaticPreview(hostname: string) {
  switch (hostname.replace(/^www\./i, '')) {
    case 'news.ycombinator.com':
      return '.title .titleline > a'
    case 'google.com':
      return 'g-section-with-header a [role="heading"], #search a, #tvcap a, #topstuff a, #botstuff a'
    case 'x.com':
    case 'twitter.com':
      return '[data-testid="tweetText"] a[role="link"][target="_blank"], [data-testid="card.wrapper"] a[role="link"], a[role="link"][rel="nofollow noreferrer"][target="_blank"]'
    default:
      return ''
  }
}

export interface PreviewDetail {
  icon: string
  label: string
  info: string
}
export type HoverAnswer =
  | { kind: 'answer'; title: string; details: PreviewDetail[]; image?: CardImage; favicon?: CardImage }
  | { kind: 'small'; title: string }
  | { kind: 'blocked' }

export function previewSymbol(icon: string) {
  if (/trophy|medal|award|crown/.test(icon)) return '🏆'
  if (/video|film|play|camera/.test(icon)) return '📹'
  if (/pencil|pencil.tip|pen|edit/.test(icon)) return '✏️'
  if (/paperplane|airplane|plane/.test(icon)) return '✈️'
  if (/tag|dollar|price|currency/.test(icon)) return '🏷️'
  if (/calendar|date/.test(icon)) return '📅'
  if (/time|clock|timer/.test(icon)) return '⏱️'
  if (/location|mappin|map|globe/.test(icon)) return '📍'
  if (/lightbulb/.test(icon)) return '💡'
  if (/book|text.book/.test(icon)) return '📖'
  if (/person|people/.test(icon)) return '👤'
  if (/chart|stat/.test(icon)) return '📊'
  if (/star|rating/.test(icon)) return '⭐'
  if (/message|bubble/.test(icon)) return '💬'
  if (/link/.test(icon)) return '🔗'
  if (/doc|list|note/.test(icon)) return '📄'
  return 'ℹ️'
}

export function previewText(answer: Extract<HoverAnswer, { kind: 'answer' }>, url: string) {
  return [
    answer.title,
    ...answer.details.map(({ icon, label, info }) => previewSymbol(icon) + ' ' + label + ' ' + info),
    'Summary by Arc Rebuilt',
    url,
  ].join('\n')
}
