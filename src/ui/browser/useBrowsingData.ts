import { useEffect, useRef, useState } from 'react'
import { periodStart, timePeriod, type TimePeriod } from '../../shared/browsingData'
import type { ClearKind, Requests } from '../../shared/bridge'
import { runningDownload } from '../../shared/downloads'
import type { Profile } from '../../shared/types'
import { notifyError, patchWorkspace, request, toast } from '../store'
import { sizeText } from '../sidebar/Shelf'

type Counts = Requests['browsingCounts'][1]
function amount(n: number | undefined, singular: string, plural = singular + 's') {
  return n === undefined ? '' : n.toLocaleString() + ' ' + (n === 1 ? singular : plural) + '. '
}

// The Mac sheet and the in-tab Settings dialog share a selection model.
// Mount a new one when changing Profile, even if the sheet stays open.
export function useBrowsingData(profile: Profile, close: () => void) {
  const profileId = profile.id
  const [range, choose] = useState<TimePeriod>(timePeriod(profile.dataTimePeriod)?.id ?? 0)
  const [items, set] = useState<ClearKind[]>(['history'])
  const [busy, wait] = useState(false)
  const [counts, report] = useState<Counts>()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    let revision = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      const current = ++revision
      void request('browsingCounts', { profileId, since: periodStart(range) }).then(
        (value) => {
          if (revision === current) report(value)
        },
        () => {
          if (revision === current) report(undefined)
        },
      )
    }
    const change = (id: string = profileId) => {
      if (id !== profileId) return
      clearTimeout(timer)
      timer = setTimeout(refresh, 100)
    }
    report(undefined)
    refresh()
    const off = [
      window.arc.on('historyChanged', change),
      window.arc.on('visitRecorded', change),
      window.arc.on('download', (d) => {
        if (!runningDownload(d)) change(d.profileId)
      }),
      window.arc.on('removeDownload', () => change()),
    ]
    return () => {
      revision++
      clearTimeout(timer)
      for (const unsubscribe of off) unsubscribe()
    }
  }, [profileId, range])
  function toggle(key: ClearKind, on: boolean) {
    if (!busy) set((list) => (on ? [...list, key] : list.filter((item) => item !== key)))
  }
  async function remove() {
    if (busy || !items.length) return
    wait(true)
    try {
      await request('clear', { profileId, kinds: items, since: periodStart(range) })
      patchWorkspace((d) => {
        const target = d.profiles.find((p) => p.id === profileId)
        if (target) target.dataTimePeriod = range
      })
      if (mounted.current) close()
      toast('Browsing data cleared')
    } catch (error) {
      notifyError(error)
      if (mounted.current) wait(false)
    }
  }
  const choices: [ClearKind, string, string][] = [
    [
      'history',
      'Browsing history',
      amount(counts?.pages, 'page') + 'Keeps archived tabs and your Sidebar.',
    ],
    [
      'cookies',
      'Cookies and other site data',
      'All time. Signs you out of most sites and removes local data, including drafts.',
    ],
    [
      'cache',
      'Cached images and files',
      'All time' +
        (counts?.cache !== undefined ? ' (' + sizeText(counts.cache) + ')' : '') +
        '. Some sites may load more slowly.',
    ],
    [
      'downloads',
      'Download history',
      amount(counts?.downloads, 'entry', 'entries') +
        'Keeps files on your computer and downloads in progress.' +
        (counts?.hasResources ? ' Saved webpages will lose access to their resource folders.' : ''),
    ],
    [
      'permissions',
      'Site settings',
      'All time. Resets permissions, blocked sites, link handlers and device access.',
    ],
  ]
  return { range, choose, choices, items, toggle, busy, remove }
}
