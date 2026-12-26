import { useEffect, useRef, useState } from 'react'
import type { Profile } from '../../shared/types'
import { useExtensions } from '../browser/Utility'
import { request, toast } from '../store'
import { SettingsDialog } from './SettingsDialog'

export function ResetProfileSettings({ profile, close }: { profile: Profile; close: () => void }) {
  const { items, busy, error } = useExtensions(profile.id)
  const [disabling, disable] = useState(true)
  const [siteData, clear] = useState(false)
  const [working, save] = useState(false)
  const [failure, message] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  async function reset() {
    if (working || (disabling && (busy || error))) return
    save(true)
    message('')
    try {
      await request('resetProfileSettings', {
        profileId: profile.id,
        disable: disabling ? items.map((item) => item.id) : undefined,
        siteData,
      })
      toast('Reset settings for ' + profile.name)
      // The user can leave this tab or change Profiles while a reset is
      // running. Do not send the next page back through its history.
      if (active.current) close()
    } catch {
      const detail = 'Reset incomplete. Check your settings and extensions before trying again.'
      if (active.current) message(detail)
      else toast(detail)
    } finally {
      if (active.current) save(false)
    }
  }
  return (
    <SettingsDialog
      className="ws-site-confirm ws-reset"
      title="Reset settings?"
      close={() => {
        if (!working) close()
      }}
    >
      <h2>Reset settings?</h2>
      <p>
        In <strong>{profile.name}</strong>, this restores Google as the default search engine and resets
        site permissions, link handlers, PDF behavior, zoom and language settings.
      </p>
      <p>
        Your Spaces, tabs, bookmarks, history, saved passwords and custom search shortcuts will stay.
      </p>
      <label>
        <input
          type="checkbox"
          checked={disabling && (busy || !!error || !!items.length)}
          disabled={working || (!busy && !error && !items.length)}
          onChange={(e) => disable(e.currentTarget.checked)}
        />
        <span>
          Disable extensions{!busy && !error && items.length ? ' (' + items.length + ')' : ''}
          <small>
            {error
              ? 'Unable to list extensions. Uncheck this option to leave them alone.'
              : busy
                ? 'Checking extensions…'
                : items.length
                  ? 'You can turn them back on in Extensions.'
                  : 'No extensions are enabled in this Profile.'}
          </small>
        </span>
      </label>
      <label>
        <input
          type="checkbox"
          checked={siteData}
          disabled={working}
          onChange={(e) => clear(e.currentTarget.checked)}
        />
        <span>
          Delete cookies, site data and cache
          <small>This signs you out of sites and may delete offline work.</small>
        </span>
      </label>
      {failure && <p role="alert">{failure}</p>}
      <div className="ws-actions">
        <button data-initial-focus className="ws-button" disabled={working} onClick={close}>
          Cancel
        </button>
        <button
          className="ws-button main"
          disabled={working || (disabling && (busy || !!error))}
          onClick={() => void reset()}
        >
          {working ? 'Resetting…' : 'Reset settings'}
        </button>
      </div>
    </SettingsDialog>
  )
}
