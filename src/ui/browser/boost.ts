import type { ID, Page } from '../../shared/types'
import { activeBoost } from '../../shared/boost'
import { hostOf } from '../../shared/urls'
import { current, type BrowserState } from '../store'

// A disabled design may temporarily supply the appearance of the edited
// document. Only activeBoost is authorized to supply a script.
export function visualBoost(s: BrowserState, profileId: ID | undefined, page: Page) {
  const panel = s.panel
  if (s.data.settings.boosts && panel?.kind === 'boost' && current(s).page?.id === page.id) {
    const preview = s.data.boosts.find((b) => b.id === panel.id)
    if (preview && preview.profileId === profileId && preview.host === hostOf(page.url)) return preview
  }
  return activeBoost(s.data, profileId, page.url)
}
