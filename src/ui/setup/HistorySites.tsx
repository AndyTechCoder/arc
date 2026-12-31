import { useState } from 'react'
import { Pin, Star } from 'lucide-react'
import { addSuggestedTabs, type suggestedTabs, type SuggestedZone } from '../../shared/suggestedTabs'
import { Modal } from '../common/Controls'
import { Favicon } from '../common/Icons'
import { dismiss, get, organize, toast } from '../store'
import { reviewNames } from '../../shared/reviewNames'

type Plan = NonNullable<ReturnType<typeof suggestedTabs>>

export function HistorySites({ plan, sites, back }: { plan: Plan; sites: string[]; back: () => void }) {
  const { spaces, profile, offered } = plan
  const [spaceId, target] = useState(
    () => spaces.find((s) => s.id === get().spaceId)?.id ?? spaces[0].id,
  )
  const [choices, choose] = useState(new Map<string, SuggestedZone>())
  const [error, warn] = useState('')
  const remaining = plan.slots - [...choices.values()].filter((zone) => zone === 'favorites').length
  const valid = spaces.some((s) => s.id === spaceId)
  const stale = [...choices.keys()].some((url) => !offered.some((row) => row.url === url))

  function toggle(url: string, zone: SuggestedZone) {
    const next = new Map(choices)
    if (choices.get(url) === zone) next.delete(url)
    else next.set(url, zone)
    choose(next)
    warn('')
  }

  function add() {
    let saved = false
    organize('Add Favorites and Pinned Tabs', (d) => {
      saved = addSuggestedTabs(d.data, profile.id, spaceId, sites, choices)
    })
    if (!saved) {
      warn('The sidebar changed. Review your selection and try again.')
      choose(new Map())
      return
    }
    dismiss()
    toast(
      choices.size === 1
        ? 'Added 1 tab to the sidebar'
        : 'Added ' + choices.size + ' tabs to the sidebar',
    )
  }

  return (
    <Modal label="Choose Favorites and Pinned Tabs" className="import history-import history-sites">
      <h2>Choose Favorites and Pinned Tabs</h2>
      <p>
        These sites came up often in your imported history. Favorites appear in every Space that uses the{' '}
        {profile.name} Profile.
      </p>
      <label className="profile-row row">
        Pin tabs to
        <i className="spacer" />
        <select aria-label="Destination Space" value={spaceId} onChange={(e) => target(e.target.value)}>
          {!valid && (
            <option value={spaceId} disabled>
              Choose a Space
            </option>
          )}
          {reviewNames(spaces).map(({ entry: s, label }) => (
            <option key={s.id} value={s.id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="history-site-list">
        {offered.map(({ name, host, url }) => {
          const zone = choices.get(url)
          return (
            <div className="row" role="group" key={url} aria-label={host}>
              <Favicon size={22} url={url} />
              <div className="history-site-name" title={url}>
                <strong>{name}</strong>
                {name !== host && <span>{host}</span>}
              </div>
              <button
                type="button"
                aria-pressed={zone === 'favorites'}
                disabled={zone !== 'favorites' && remaining <= 0}
                onClick={() => toggle(url, 'favorites')}
              >
                <Star size={13} />
                Favorite
              </button>
              <button
                type="button"
                aria-pressed={zone === 'pinned'}
                onClick={() => toggle(url, 'pinned')}
              >
                <Pin size={13} />
                Pin
              </button>
            </div>
          )
        })}
      </div>
      {stale ? (
        <p className="import-tip" role="status">
          Your sidebar changed. <button onClick={() => choose(new Map())}>Reset choices</button>
        </p>
      ) : (
        <p className="import-tip" role="status">
          {remaining < 0
            ? 'Choose fewer Favorites.'
            : !remaining
              ? 'All 12 Favorite slots are full. You can still pin tabs.'
              : 'Sites open only when you visit them.'}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="secondary" onClick={back}>
          Back
        </button>
        <button
          className="primary"
          disabled={!valid || remaining < 0 || !choices.size || stale}
          onClick={add}
        >
          {choices.size
            ? 'Add ' + choices.size + (choices.size === 1 ? ' Tab' : ' Tabs')
            : 'Add to Sidebar'}
        </button>
      </div>
    </Modal>
  )
}
