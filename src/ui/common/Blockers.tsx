import { useEffect, useState } from 'react'
import type { Profile } from '../../shared/types'
import { setBlocking } from '../../shared/contentBlocking'
import { DialogSheet } from './DialogSheet'
import { request, patchWorkspace, get } from '../store'

type Blocker = { id: string; name: string }
export type BlockerRow = {
  profile: Pick<Profile, 'id' | 'name' | 'useExtensionBlocker'>
  items: Blocker[]
}

export function useSuggestionBlocker(profileId: string) {
  return useControllers([profileId], 'suggestionBlockers')[profileId]?.[0]
}

export function useBlockers(profileIds: string[]) {
  return useControllers(profileIds, 'activeBlockers')
}

function useControllers(profileIds: string[], op: 'activeBlockers' | 'suggestionBlockers') {
  const profiles = profileIds.join('|')
  const [lists, update] = useState<Record<string, Blocker[]>>({})
  useEffect(() => {
    let stopped = false
    const revisions = new Map<string, number>()
    const visible = new Set(profiles.split('|').filter(Boolean))
    update({})
    function read(profileId: string) {
      if (!visible.has(profileId)) return
      const revision = (revisions.get(profileId) ?? 0) + 1
      revisions.set(profileId, revision)
      void request('extensions', { profileId, op })
        .then((items) => {
          if (!stopped && revisions.get(profileId) === revision)
            update((prev) => ({ ...prev, [profileId]: items.map(({ id, name }) => ({ id, name })) }))
        })
        .catch(() => {})
    }
    for (const id of visible) read(id)
    const off = window.arc.on('extensionsChanged', read)
    return () => {
      stopped = true
      off()
    }
  }, [profiles, op])
  return lists
}

export function ChooseBlockers({
  rows,
  close,
  sidebar,
}: {
  rows: BlockerRow[]
  close: () => void
  sidebar?: boolean
}) {
  const [choices, choose] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map(({ profile }) => [profile.id, profile.useExtensionBlocker ?? ''])),
  )
  const [index, go] = useState(0)
  const { profile, items } = rows[index]
  const last = index + 1 === rows.length
  const [busy, save] = useState(false)
  const [error, fail] = useState(false)
  async function apply() {
    if (busy) return
    if (!last) return go(index + 1)
    save(true)
    fail(false)
    try {
      // Check every Profile before disabling a single extension. The
      // manager can change in another window while this sheet is open.
      await Promise.all(
        rows.map(async ({ profile, items }) => {
          const enabled = await request('extensions', { profileId: profile.id, op: 'activeBlockers' })
          const latest = get().data.profiles.find((item) => item.id === profile.id)
          const chosen = choices[profile.id]
          if (
            !latest ||
            latest.useExtensionBlocker !== profile.useExtensionBlocker ||
            (chosen && !enabled.some((item) => item.id === chosen)) ||
            enabled.length !== items.length ||
            enabled.some((e) => !items.some((item) => item.id === e.id && item.name === e.name))
          )
            throw Error('The active blockers changed.')
        }),
      )
      for (const { profile, items } of rows) {
        const profileId = profile.id
        const chosen = choices[profileId]
        for (const item of items)
          if (chosen !== item.id) await request('extensions', { profileId, id: item.id, op: 'disable' })
      }
      patchWorkspace((data) => {
        for (const { profile } of rows) {
          const target = data.profiles.find((p) => p.id === profile.id)
          if (!target) continue
          delete target.dismissedBlockers
          const chosen = choices[profile.id]
          if (chosen) target.useExtensionBlocker = chosen
          else {
            delete target.useExtensionBlocker
            if (!data.settings.blockAds && !data.settings.blockTrackers) {
              setBlocking(data.settings, 'blockAds', true)
              setBlocking(data.settings, 'blockTrackers', true)
            }
          }
        }
      })
      close()
    } catch {
      fail(true)
      save(false)
    }
  }
  return (
    <DialogSheet
      variant="info"
      title={
        sidebar
          ? 'Speed up Arc by choosing one ad blocker for this profile'
          : 'Speed up Arc by choosing one ad blocker'
      }
      action={last ? 'Confirm' : 'Next'}
      disabled={busy}
      alternative={
        sidebar
          ? { label: 'Cancel', select: close, disabled: busy }
          : index
            ? { label: 'Back', select: () => go(index - 1), disabled: busy }
            : undefined
      }
      onConfirm={() => void apply()}
      onCancel={() => {
        if (!busy) close()
      }}
    >
      <p>
        {rows.length > 1
          ? 'Choose one blocker for each Profile. Nothing changes until you confirm.'
          : 'Arc Rebuilt will disable the other blockers shown here.'}{' '}
        You can turn extensions back on in Manage Extensions.
      </p>
      <div className="blocker-options" key={profile.id}>
        <fieldset>
          <legend>
            {profile.name}
            {rows.length > 1 && ' · ' + (index + 1) + ' of ' + rows.length}
          </legend>
          {[{ id: '', name: 'Arc’s Ad Blocker' }, ...items].map(({ id, name }) => (
            <label key={id}>
              <input
                type="radio"
                name={profile.id}
                disabled={busy}
                value={id}
                checked={choices[profile.id] === id}
                onChange={() => choose((prev) => ({ ...prev, [profile.id]: id }))}
              />
              {name}
            </label>
          ))}
        </fieldset>
      </div>
      {error && (
        <p role="alert">The active blockers changed. Check your extensions before trying again.</p>
      )}
      {!sidebar && (
        <button disabled={busy} className="preview-more" onClick={close}>
          Cancel
        </button>
      )}
    </DialogSheet>
  )
}
