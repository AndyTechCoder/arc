import { chooseEngine, defaultChoice } from '../../shared/search'
import type { Profile } from '../../shared/types'
import { notifyError, patchWorkspace, request } from '../store'

// Settings, the Chromium-style picker and the Site Search menu must all
// respect an approved override. The native confirmation owns the switch.
export function setProfileEngine(profile: Profile, value: string, template?: string) {
  if (value === defaultChoice(profile)) return
  const { id, extensionSearch } = profile
  if (extensionSearch) {
    void request('extensions', {
      profileId: id,
      id: extensionSearch.id,
      op: 'replaceSearch',
      replacement: { value, template, expectedProvider: extensionSearch.template },
    }).catch(notifyError)
    return
  }
  patchWorkspace((data) => {
    const current = data.profiles.find((p) => p.id === id)
    if (current && defaultChoice(current) === defaultChoice(profile))
      chooseEngine(current, value, template)
  })
}
