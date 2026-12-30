import { useState } from 'react'
import { type BlockerRow, ChooseBlockers, useBlockers } from '../common/Blockers'
import { setBlocking, type BlockingSwitch } from '../../shared/contentBlocking'
import { DialogSheet } from '../common/DialogSheet'
import { Toggle } from '../common/Controls'
import { patchWorkspace, useUI } from '../store'
import { Card, InfoButton, Row, useSheetClose } from './Fields'
import { FilterLists } from './FilterLists'

const switches = ['blockAds', 'blockTrackers', 'blockCookieBanners'] as const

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
  const [managing, manage] = useState<BlockerRow[]>()
  const blockers = useBlockers(profiles.map((profile) => profile.id))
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
  const closeManager = useSheetClose(() => manage(undefined))
  const close = useSheetClose(() => show(undefined))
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
      {managing && <ChooseBlockers rows={managing} close={closeManager} />}
    </>
  )
}
