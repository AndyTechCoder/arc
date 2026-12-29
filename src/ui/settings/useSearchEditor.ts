import { useState, type FormEvent } from 'react'
import type { Profile, SiteSearch } from '../../shared/types'
import { upsertSearch, validateSearch } from '../../shared/search'
import { uid } from '../../shared/workspace'
import { get, patchWorkspace } from '../store'

type Draft = { profileId: string; original?: SiteSearch; value: SiteSearch }

export function sameSearch(a: SiteSearch, b?: SiteSearch) {
  return (
    a.id === b?.id &&
    a.name === b.name &&
    a.keyword === b.keyword &&
    a.template === b.template &&
    !!a.inactive === !!b.inactive
  )
}

function conflict(profile: Profile | undefined, draft: Draft) {
  if (profile?.id !== draft.profileId) return 'This Profile is no longer available.'
  const site = profile.searches.find((s) => s.id === draft.value.id)
  if (draft.original && !site)
    return 'This Site Search was removed. Copy any edits you want to keep before closing.'
  if (site && (!draft.original || !sameSearch(site, draft.original)))
    return 'This Site Search changed. Copy your edits and reopen it to see the latest version.'
  return undefined
}

// Both settings windows can edit one shortcut. Keep the original values
// with the user's draft, even if another window removes the entire row.
export function useSearchEditor(profile: Profile) {
  const [entry, setEntry] = useState<Draft>()
  const [error, fail] = useState('')
  const stale = entry && conflict(profile, entry)
  function edit(original?: SiteSearch) {
    setEntry({
      profileId: profile.id,
      original,
      value: original ?? { id: uid(), name: '', keyword: '', template: '' },
    })
    fail('')
  }
  function change(patch: Partial<SiteSearch>) {
    if (entry) setEntry({ ...entry, value: { ...entry.value, ...patch } })
    fail('')
  }
  function cancel() {
    setEntry(undefined)
    fail('')
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (!entry || stale) return false
    const next = validateSearch(profile, entry.value)
    if (typeof next === 'string') {
      fail(next)
      return false
    }
    // A competing commit may re-run this edit against a newer workspace.
    // Re-check the actual record on every attempt, including an Add.
    patchWorkspace((data) => {
      const current = data.profiles.find((p) => p.id === entry.profileId)
      if (current && !conflict(current, entry)) upsertSearch(current, next)
    })
    const saved = get().data.profiles.find((p) => p.id === entry.profileId)
    if (
      !sameSearch(
        next,
        saved?.searches.find((s) => s.id === next.id),
      )
    ) {
      fail('Couldn’t save this Site Search. Check the shortcut and try again.')
      return false
    }
    cancel()
    return true
  }
  return {
    draft: entry?.value,
    isNew: !entry?.original,
    stale,
    error: stale || error,
    edit,
    change,
    cancel,
    save,
  }
}
