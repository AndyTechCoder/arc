import { useEffect, useState } from 'react'
import type { ExtensionInfo } from '../../shared/bridge'
import type { Profile } from '../../shared/types'
import { setBlocking, type BlockingSwitch } from '../../shared/contentBlocking'
import { DialogSheet } from '../common/DialogSheet'
import { Toggle } from '../common/Controls'
import { request, patchWorkspace, useUI } from '../store'
import { Card, InfoButton, Row } from './Fields'
import { FilterLists } from './FilterLists'

const switches = ['blockAds', 'blockTrackers', 'blockCookieBanners'] as const

function useBlockers() {
  const profiles = useUI((s) => s.data.profiles.map((p) => p.id).join('|'))
  const [lists, update] = useState<Record<string, ExtensionInfo[]>>({})
  useEffect(() => {
    let stopped = false
    const revisions = new Map<string, number>()
    function read(profileId: string) {
      const revision = (revisions.get(profileId) ?? 0) + 1
      revisions.set(profileId, revision)
      void request('extensions', { profileId, op: 'activeBlockers' })
        .then((items) => {
          if (!stopped && revisions.get(profileId) === revision)
            update((prev) => ({ ...prev, [profileId]: items }))
        })
        .catch(() => {})
    }
    for (const id of profiles.split('|')) read(id)
    const off = window.arc.on('extensionsChanged', read)
    return () => {
      stopped = true
      off()
    }
  }, [profiles])
  return lists
}

type Affected = { profile: Profile; items: ExtensionInfo[] }
function ChooseBlockers({ rows, close }: { rows: Affected[]; close: () => void }) {
  const [choices, choose] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map(({ profile }) => [profile.id, profile.useExtensionBlocker ?? ''])),
  )
  const [busy, save] = useState(false)
  const [error, fail] = useState(false)
  async function apply() {
    if (busy) return
    save(true)
    fail(false)
    try {
      for (const { profile, items } of rows) {
        const profileId = profile.id
        const chosen = choices[profileId]
        const enabled = await request('extensions', { profileId, op: 'activeBlockers' })
        if (chosen && !enabled.some((item) => item.id === chosen))
          throw Error('The selected extension is no longer active.')
        // Only disable the blockers shown to the user in this dialog.
        for (const item of items)
          if (chosen !== item.id && enabled.some((ext) => ext.id === item.id))
            await request('extensions', { profileId, id: item.id, op: 'disable' })
        patchWorkspace((data) => {
          const target = data.profiles.find((p) => p.id === profileId)
          if (!target) return
          if (chosen) target.useExtensionBlocker = chosen
          else {
            delete target.useExtensionBlocker
            if (!data.settings.blockAds && !data.settings.blockTrackers) {
              setBlocking(data.settings, 'blockAds', true)
              setBlocking(data.settings, 'blockTrackers', true)
            }
          }
        })
      }
      close()
    } catch {
      fail(true)
      save(false)
    }
  }
  return (
    <DialogSheet
      variant="info"
      title="Speed up Arc by choosing one ad blocker"
      action="Confirm"
      disabled={busy}
      onConfirm={() => void apply()}
      onCancel={() => {
        if (!busy) close()
      }}
    >
      <p>
        Choose one blocker for each Profile. Arc Rebuilt will disable the other blockers shown here. You
        can turn extensions back on in Manage Extensions.
      </p>
      <div className="blocker-options">
        {rows.map(({ profile, items }) => (
          <fieldset key={profile.id}>
            <legend>{profile.name}</legend>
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
        ))}
      </div>
      {error && (
        <p role="alert">The active blockers changed. Check your extensions before trying again.</p>
      )}
      <button disabled={busy} className="preview-more" onClick={close}>
        Cancel
      </button>
    </DialogSheet>
  )
}

function FilterOption({
  name,
  label,
  help,
}: {
  name: BlockingSwitch
  label: string
  help?: () => void
}) {
  const checked = useUI((s) => s.data.settings[name])
  return (
    <div className="pref-field short">
      <span className="pref-name">
        {label}
        {help && <InfoButton label="About blocking cookie banners" action={help} />}
      </span>
      <Toggle
        checked={checked}
        label={label}
        onChange={(v) => patchWorkspace((d) => setBlocking(d.settings, name, v))}
      />
    </div>
  )
}

export function BlockerSettings() {
  const profiles = useUI((s) => s.data.profiles)
  const prefs = useUI((s) => s.data.settings)
  const [panel, show] = useState<'cookies' | 'lists'>()
  const [managing, manage] = useState<Affected[]>()
  const blockers = useBlockers()
  const affected = profiles
    .map((profile) => ({ profile, items: blockers[profile.id] ?? [] }))
    .filter(
      ({ items, profile }) =>
        items.length > 1 ||
        (items.length === 1 && (prefs.blockAds || prefs.blockTrackers || profile.useExtensionBlocker)),
    )
  const multiple = affected.some(
    ({ items, profile }) => items.length > 1 || !profile.useExtensionBlocker,
  )
  const any = switches.some((key) => prefs[key])
  const close = () => show(undefined)
  return (
    <>
      <Card className="blocker-card">
        <Row label="Arc’s Ad Blocker">
          <button
            className="pref-button"
            onClick={() =>
              patchWorkspace((d) => {
                for (const key of switches) setBlocking(d.settings, key, !any)
              })
            }
          >
            {any ? 'Turn Off All' : 'Turn On All'}
          </button>
        </Row>
        <FilterOption name="blockAds" label="Block Ads" />
        <FilterOption name="blockTrackers" label="Block Trackers" />
        <FilterOption
          name="blockCookieBanners"
          label="Block Cookie Banners"
          help={() => show('cookies')}
        />
        <Row label="Advanced Settings">
          <button className="pref-button" onClick={() => show('lists')}>
            Ad Block Settings…
          </button>
        </Row>
        {affected.length > 0 && (
          <Row
            label={
              multiple
                ? 'Using multiple ad block extensions makes your browser slow.'
                : 'An extension is handling ad blocking for this Profile.'
            }
          >
            <button className="pref-button" onClick={() => manage(affected)}>
              {multiple ? 'Speed up Arc' : 'Manage…'}
            </button>
          </Row>
        )}
      </Card>
      {panel === 'lists' && <FilterLists close={close} />}
      {panel === 'cookies' && (
        <DialogSheet
          variant="info"
          title="Block Cookie Banners"
          action="Done"
          onCancel={close}
          onConfirm={close}
        >
          <p>
            Blocking cookie banners may cause pages to load incorrectly. Hiding a banner won’t accept or
            reject cookies. Turn this off and reload the page if you need to make a choice.
          </p>
        </DialogSheet>
      )}
      {managing && <ChooseBlockers rows={managing} close={() => manage(undefined)} />}
    </>
  )
}
