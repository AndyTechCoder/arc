import { useState, type FormEvent } from 'react'
import type { Profile, SiteSearch } from '../../shared/types'
import {
  editEngine,
  engineRow,
  sameEngineRow,
  validateEngineEdit,
  type EngineRow,
} from '../../shared/engines'
import { upsertSearch, validateSearch } from '../../shared/search'
import { uid } from '../../shared/workspace'
import { get, patchWorkspace } from '../store'

type Draft = { profileId: string; original?: SiteSearch; builtin?: EngineRow; value: SiteSearch }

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
  if (draft.builtin)
    return sameEngineRow(profile, draft.builtin)
      ? undefined
      : 'This search engine changed. Copy your edits and reopen it to see the latest version.'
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
  function editBuiltin(builtin: EngineRow) {
    setEntry({ profileId: profile.id, builtin, original: builtin, value: builtin })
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
    const { builtin, value } = entry
    function validate() {
      if (!builtin) return validateSearch(profile, value)
      const values = validateEngineEdit(profile, builtin, value)
      return typeof values === 'string' ? values : { ...builtin, ...values }
    }
    const next = validate()
    if (typeof next === 'string') {
      fail(next)
      return false
    }
    // A competing commit may re-run this edit against a newer workspace.
    // Re-check the actual record on every attempt, including an Add.
    patchWorkspace((data) => {
      const current = data.profiles.find((p) => p.id === entry.profileId)
      if (!current || conflict(current, entry)) return
      if (builtin) editEngine(current, builtin, next)
      else upsertSearch(current, next)
    })
    const saved = get().data.profiles.find((p) => p.id === entry.profileId)
    if (
      !sameSearch(
        next,
        builtin && saved
          ? engineRow(saved, builtin.engine)
          : saved?.searches.find((s) => s.id === next.id),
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
    editBuiltin,
    builtin: !!entry?.builtin,
    change,
    cancel,
    save,
  }
}
