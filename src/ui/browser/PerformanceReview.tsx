import { useState } from 'react'
import type { PerformanceNotice } from '../../shared/backgroundCPU'
import { pageLabel } from '../../shared/tabTitles'
import { DialogSheet } from '../common/DialogSheet'
import { Favicon } from '../common/Icons'
import {
  current,
  dismiss,
  get,
  notifyError,
  pageById,
  present,
  request,
  showToast,
  toast,
  useUI,
} from '../store'

// Don't interrupt typing in a browser dialog or reveal tabs in another
// Profile. The initial alert contains no page titles or addresses.
export function offerPerformanceReview(notice: PerformanceNotice) {
  function available() {
    const s = get()
    return (
      s.options.mode === 'browser' &&
      s.data.settings.performanceAlerts &&
      s.focused &&
      current(s).profile.id === notice.profileId &&
      !s.intro &&
      !s.sheet &&
      !s.panel &&
      !s.sharing.length &&
      !s.mediaFullscreen &&
      !s.toast &&
      !s.library
    )
  }
  if (!available()) return
  showToast({
    performanceProfile: notice.profileId,
    message: notice.paused ? 'Paused a busy background tab' : 'Performance Issue Alert',
    label: notice.paused ? 'Task Manager' : 'Review',
    action: notice.paused
      ? 'taskManager'
      : () => {
          if (available()) present({ kind: 'performanceReview', notice })
        },
  })
}

export function PerformanceReview({ notice }: { notice: PerformanceNotice }) {
  const s = useUI()
  const [omitted, exclude] = useState<number[]>([])
  const tabs = notice.tabs.flatMap(({ pageId, guestId }) => {
    const live = s.awake[pageId]
    if (
      live?.guestId !== guestId ||
      live.profileId !== notice.profileId ||
      live.elsewhere ||
      live.loading ||
      live.audible ||
      current(s).tab?.pages.some((page) => page.id === pageId)
    )
      return []
    const page = pageById(s, pageId)
    return page ? [{ page, guestId }] : []
  })
  const guests = tabs.filter(({ guestId }) => !omitted.includes(guestId)).map((t) => t.guestId)
  function pause() {
    dismiss()
    void request('pauseBusyTabs', { at: notice.at, guests })
      .then((count) => {
        if (current().profile.id !== notice.profileId) return
        if (!count) toast('No tabs still need pausing')
        else toast(count === 1 ? 'Paused a background tab' : `Paused ${count} background tabs`)
      })
      .catch(notifyError)
  }
  return (
    <DialogSheet
      variant="performance"
      title={
        tabs.length > 1 ? 'Pause the Tabs Slowing Your Browser' : 'Pause the Tab Slowing Your Browser'
      }
      action={guests.length > 1 ? 'Pause These Tabs' : 'Pause This Tab'}
      disabled={!guests.length}
      onConfirm={pause}
    >
      <p>
        {tabs.length
          ? 'Pausing reduces CPU use. Return to a tab to resume it where you left off.'
          : 'No busy background tabs remain.'}
      </p>
      {tabs.map(({ guestId, page }) => (
        <label key={guestId} className="busy-tab">
          <input
            type="checkbox"
            checked={!omitted.includes(guestId)}
            onChange={(event) => {
              exclude(
                event.target.checked ? omitted.filter((id) => id !== guestId) : [...omitted, guestId],
              )
            }}
          />
          <Favicon {...page} placeholder />
          <span className="truncate" dir="auto">
            {pageLabel(page)}
          </span>
        </label>
      ))}
    </DialogSheet>
  )
}
