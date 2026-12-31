import { useEffect, useMemo, useState } from 'react'
import type { Profile, SiteSearch } from '../../shared/types'
import { unclaimedSearches } from '../../shared/search'
import { notifyError, request } from '../store'

// These rows are browsing data until the user chooses Activate. Read them
// only while a shortcut list is open, including changes in other windows.
export function useSearchOffers(profile: Profile, enabled = true) {
  const profileId = enabled ? profile.id : undefined
  const [last, setLast] = useState<{ profileId: string; sites: SiteSearch[] }>()
  useEffect(() => {
    if (!profileId) return
    let generation = 0
    function refresh(id: string) {
      if (!profileId || id !== profileId) return
      const mine = ++generation
      void request('searchOffers', { profileId })
        .then((sites) => {
          if (mine === generation) setLast({ profileId, sites })
        })
        .catch(notifyError)
    }
    const off = window.arc.on('searchOffersChanged', refresh)
    const clear = window.arc.on('historyChanged', refresh)
    refresh(profileId)
    return () => {
      generation++
      off()
      clear()
    }
  }, [profileId])
  const offers = useMemo(
    () => (last && last.profileId === profileId ? unclaimedSearches(profile.searches, last.sites) : []),
    [profileId, profile.searches, last],
  )
  function review(site: SiteSearch, op: 'activate' | 'dismiss') {
    return request('reviewSearchOffer', { profileId: profile.id, id: site.id, op }).catch(notifyError)
  }
  return { offers, review }
}
