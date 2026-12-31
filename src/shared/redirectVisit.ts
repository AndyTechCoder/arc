import type { VisitAttribution, VisitKind } from './historyImport'
import { webURL } from './webURL'

// The address the user chose is already in the trusted UI. Only send
// attribution to the history writer, never an intermediate redirect URL.
export function redirectVisit(
  initial: string,
  committed: string,
  kind: VisitKind,
  redirects = 0,
): VisitAttribution | undefined {
  if (kind !== 'typed' && kind !== 'auto_bookmark') return
  if (!redirects && initial === committed) return
  const from = webURL(initial)
  const to = webURL(committed)
  if (!from || !to || (!redirects && from.href === to.href)) return
  // Only the first redirect can transfer typed credit. The committed page
  // must be the immediate HTTP → HTTPS upgrade with the
  // same address, ignoring ports and trivial host prefixes. It still
  // attaches the Top Sites segment to the start of the chain.
  if (
    kind === 'typed' &&
    !(
      redirects < 2 &&
      from.protocol === 'http:' &&
      to.protocol === 'https:' &&
      from.hostname.replace(/^(?:www|m)\./, '') === to.hostname.replace(/^(?:www|m)\./, '') &&
      from.pathname + from.search + from.hash === to.pathname + to.search + to.hash
    )
  )
    return { indirect: true, typedCredit: false }
  return { indirect: true }
}
