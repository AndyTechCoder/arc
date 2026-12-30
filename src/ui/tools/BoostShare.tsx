import { useEffect, useMemo, useState } from 'react'
import { Check, Heart, Image as Photo, Link as LinkIcon, X } from 'lucide-react'
import { activeBoost, boostFonts, extraFamily } from '../../shared/boost'
import {
  boostLink,
  exportRules,
  installBoost,
  previousInstall,
  readBoost,
  shareCard,
  type BoostCard,
  type Signature,
} from '../../shared/boostShare'
import { uid } from '../../shared/workspace'
import type { Boost } from '../../shared/types'
import { current, dismiss, get, liveViews, organize, toast, useUI } from '../store'
import { Modal, Toggle } from '../common/Controls'
import { BoostIcon } from '../common/Icons'
import { copyText, execute } from '../browser/actions'
import { closeCurrent, guestAction } from '../browser/navigation'
import { loadImage } from './easelDrawing'
import { BoostSample, CropPreview, Miniature, SignaturePad } from './BoostMedia'

function DesignDetails({ look: d }: { look: BoostCard['design'] }) {
  const font = boostFonts.find(([, value]) => value === d.font)?.[0] ?? extraFamily(d.font)
  return (
    <details className="boost-review">
      <summary>Review changes</summary>
      <div>
        <p>
          {font || 'Website font'} · {d.size}%{d.case !== 'none' ? ' · ' + d.case : ''}
          {d.invert ? ' · Inverted lightness' : ''}
        </p>
        {d.strength !== undefined && (
          <p>
            Hue {Math.round(d.hue)}° · Tint {Math.round(d.strength * 100)}% · Shadows{' '}
            {Math.round(d.darkOffset ?? 45)}°
          </p>
        )}
        <p>
          Brightness {Math.round(d.brightness / 2)}% · Contrast {Math.round(d.contrast / 2)}% · Original
          Saturation {Math.round(d.saturation / 2)}%
        </p>
        {!!d.hidden.length && (
          <>
            <strong>Hidden elements</strong>
            <pre>{d.hidden.join('\n')}</pre>
          </>
        )}
        {!!d.css && (
          <>
            <strong>CSS</strong>
            <pre>{d.css}</pre>
          </>
        )}
      </div>
    </details>
  )
}

function Alert({ message }: { message: string }) {
  return (
    <Modal label="Share Boost">
      <h2>Share Boost</h2>
      <p>{message}</p>
      <div className="actions">
        <button autoFocus className="primary" onClick={dismiss}>
          OK
        </button>
      </div>
    </Modal>
  )
}

export function ShareBoost({ id }: { id: string }) {
  const s = useUI()
  const { profile } = current(s)
  const b = s.data.boosts.find((b) => b.id === id && b.profileId === profile.id)
  if (s.options.mode !== 'browser' || !b || !s.data.settings.boosts)
    return <Alert message="This Boost is no longer available in the current Profile." />
  if (b.styleDraft)
    return <Alert message="Review or discard the imported CSS draft before sharing this Boost." />
  if (b.scriptDraft || b.js.trim())
    return <Alert message="For security reasons, Boosts with JavaScript can’t be shared." />
  return <Compose b={b} />
}

function Compose({ b }: { b: Boost }) {
  const s = useUI()
  const { page, profile, status } = current(s)
  const [name, setName] = useState(b.name)
  const [author, setAuthor] = useState('')
  const [signature, sign] = useState<Signature>([])
  const [include, includeImage] = useState(false)
  const [photo, setPhoto] = useState<HTMLImageElement>()
  const [crop, setCrop] = useState<Uint8Array>()
  const [error, setError] = useState('')
  const [state, setState] = useState<'edit' | 'copying' | 'done'>('edit')
  const rules = useMemo(() => exportRules(b), [b])
  const [sendRules, setRules] = useState(!!rules)
  const canCapture =
    !!page &&
    !s.library &&
    !s.peek &&
    !!status?.guestId &&
    !status.error &&
    activeBoost(s.data, profile.id, page.url)?.id === b.id &&
    liveViews.has(page.id)
  const withImage = include && canCapture
  const pageId = page?.id,
    url = page?.url
  useEffect(() => {
    let live = true
    setPhoto(undefined)
    setCrop(undefined)
    if (!withImage || !pageId || !url) {
      if (!canCapture) includeImage(false)
      return
    }
    async function capture() {
      const source = current().page
      const view = liveViews.get(pageId!)
      try {
        if (!source || source.id !== pageId || source.url !== url || !view || view.getURL() !== url)
          throw Error()
        const data = await guestAction('captureVisible', source)
        if (!live) return
        if (!data || typeof data !== 'string') throw Error()
        const image = await loadImage(data)
        if (!live) return
        const now = current()
        if (
          now.page?.id !== pageId ||
          now.page.url !== url ||
          now.profile.id !== b.profileId ||
          activeBoost(get().data, now.profile.id, url)?.id !== b.id ||
          view !== liveViews.get(pageId) ||
          view.getURL() !== url
        )
          throw Error()
        setPhoto(image)
      } catch {
        if (live) {
          setError('Couldn’t capture this page. Try again when the site finishes loading.')
          includeImage(false)
        }
      }
    }
    void capture()
    return () => {
      live = false
    }
  }, [withImage, pageId, url, b.id, b.profileId, canCapture])
  const card = useMemo(
    () => shareCard(b, name, author, signature, withImage ? crop : undefined, sendRules && !!rules),
    [b, name, author, signature, withImage, crop, sendRules, rules],
  )
  const link = useMemo(() => card && boostLink(card), [card])
  const waiting = withImage && !crop
  async function copy() {
    if (!link || waiting || state !== 'edit') return
    const stateNow = get()
    const now = current(stateNow)
    if (
      stateNow.options.mode !== 'browser' ||
      now.profile.id !== b.profileId ||
      !stateNow.data.boosts.includes(b) ||
      (withImage && (now.page?.id !== pageId || now.page?.url !== url))
    )
      return
    setState('copying')
    const success = await copyText(link, 'Copied Boost Link')
    setState(success ? 'done' : 'edit')
  }
  if (state === 'done')
    return (
      <Modal label="Boost Link Copied" className="boost-sheet">
        <div className="boost-sent">
          <div className="boost-heart" aria-hidden>
            <Heart />
            <Heart />
            <Heart />
            <Check />
          </div>
          <h2>Link Copied!</h2>
          <p>
            Paste the entire link into the Command Bar in Arc Rebuilt to install this version of{' '}
            <bdi>{name.trim()}</bdi>.
          </p>
          <button className="boost-submit" autoFocus onClick={dismiss}>
            Done
          </button>
        </div>
      </Modal>
    )
  return (
    <Modal label="Share Boost" className="boost-sheet">
      <button className="boost-cancel" aria-label="Close" onClick={dismiss}>
        <X size={15} />
      </button>
      <header>
        <BoostIcon size={30} />
        <h2>Share Boost</h2>
        <p>
          Edit and share your Boost for <bdi>{b.host}</bdi>
        </p>
      </header>
      <div className="boost-paper">
        <input
          aria-label="Boost name"
          className="boost-share-name"
          placeholder="Name your Boost"
          maxLength={72}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onFocus={(e) => e.currentTarget.select()}
          autoFocus
        />
        <label className="boost-author">
          by{' '}
          <input
            aria-label="Creator name"
            value={author}
            maxLength={64}
            onChange={(e) => setAuthor(e.currentTarget.value)}
            placeholder="Your name (optional)"
          />
        </label>
        <div className="boost-preview">
          {withImage ? (
            photo ? (
              <CropPreview source={photo} onCrop={setCrop} />
            ) : (
              <span role="status">Capturing page…</span>
            )
          ) : (
            <BoostSample look={b} />
          )}
        </div>
        {canCapture && (
          <div className="boost-include">
            <Photo size={14} />
            Include Screenshot{' '}
            <Toggle
              label="Include Screenshot"
              checked={withImage}
              onChange={(v) => {
                setError('')
                includeImage(v)
              }}
            />
          </div>
        )}
        {withImage && (
          <p className="boost-caution">
            Zoom and pan to edit your screenshot. Double-check for sensitive information.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <SignaturePad value={signature} change={sign} />
      </div>
      {(!rules || !!b.css || !!b.hidden.length) && (
        <div className="boost-include">
          {rules
            ? 'Include CSS and Zaps'
            : 'Some CSS or Zaps can’t be shared. Only colors and type will be included.'}
          {rules && <Toggle checked={sendRules} onChange={setRules} label="Include CSS and Zaps" />}
        </div>
      )}
      {card && <DesignDetails look={card.design} />}
      <p className="boost-notice">
        Anyone with the link can see and install this copy in Arc Rebuilt. Later edits and deletions only
        affect your version.
      </p>
      {name.trim() && !link && !waiting && (
        <p role="alert">This design won’t fit in a link. Try removing the screenshot or custom rules.</p>
      )}
      <footer>
        <button className="boost-back" onClick={dismiss}>
          Cancel
        </button>
        <button
          className="boost-submit"
          disabled={!link || waiting || state !== 'edit'}
          onClick={() => void copy()}
        >
          <LinkIcon size={14} />
          {state === 'copying' ? 'Generating Link…' : 'Copy Link'}
        </button>
      </footer>
    </Modal>
  )
}

export function SharedBoost({ url, pageId }: { url: string; pageId: string }) {
  const card = useMemo(() => readBoost(url), [url])
  const s = useUI()
  const { profile } = current(s)
  const message =
    s.options.mode === 'incognito'
      ? 'Open this link outside Incognito Mode to install this Boost.'
      : s.options.mode !== 'browser'
        ? 'Open this link in a regular Arc Rebuilt window.'
        : !card
          ? 'This link is invalid or incomplete. Try copying the entire link again.'
          : !s.data.settings.boosts
            ? 'Enable Boosts in Advanced Settings to install this Boost.'
            : ''
  if (message || !card)
    return (
      <div className="internal boost-inbox">
        <main className="boost-sheet">
          <header>
            <BoostIcon size={35} />
            <h2>Boost cannot be installed</h2>
            <p>{message}</p>
          </header>
          <footer>
            <button className="boost-submit" onClick={closeCurrent}>
              Close
            </button>
          </footer>
        </main>
      </div>
    )
  const d = card.design
  const previous = previousInstall(s.data, profile.id, card)
  const origin = 'https://' + d.host
  const active = activeBoost(s.data, profile.id, origin)
  const installed = previous?.enabled
  function add() {
    const now = current()
    if (
      !card ||
      get().options.mode !== 'browser' ||
      now.profile.id !== profile.id ||
      now.page?.id !== pageId ||
      now.page.url !== url ||
      !get().data.settings.boosts
    )
      return
    organize('Add Boost', (state) => {
      installBoost(state.data, profile.id, card, uid())
    })
    toast(previous ? 'Boost turned on' : 'Boost installed!', 'View Boosts', () => execute('boosts'))
  }
  return (
    <div className="internal boost-inbox">
      <main className="boost-sheet">
        <header>
          <BoostIcon size={30} />
          <h2>{installed ? 'Boost installed!' : 'Add this Boost to Arc?'}</h2>
          <p>
            For <bdi>{d.host}</bdi> in <bdi>{profile.name || 'Default'}</bdi>
          </p>
        </header>
        <div className="boost-paper">
          <h3>
            <bdi>{d.name}</bdi>
          </h3>
          {card.author && (
            <div className="boost-byline">
              by <bdi>{card.author}</bdi>
            </div>
          )}
          <div className="boost-preview">
            {card.preview ? <Miniature bytes={card.preview} /> : <BoostSample look={d} />}
          </div>
          {!!card.signature.length && <SignaturePad value={card.signature} />}
        </div>
        <DesignDetails look={d} />
        {!installed && (
          <p className="boost-notice">
            Creator names and screenshots are unverified. This Boost can change the appearance of{' '}
            <bdi>{d.host}</bdi> and hide elements. It contains no JavaScript.
          </p>
        )}
        {active && !installed && (
          <p className="boost-notice">
            You can switch back to <bdi>{active.name}</bdi> in the Library.
          </p>
        )}
        <footer>
          <button className="boost-back" onClick={closeCurrent}>
            {installed ? 'Done' : 'Cancel'}
          </button>
          {installed ? (
            <button className="boost-submit" onClick={() => execute('boosts')}>
              View Boosts
            </button>
          ) : (
            <button className="boost-submit" onClick={add}>
              {previous ? 'Turn On Boost' : 'Add Boost'}
            </button>
          )}
        </footer>
      </main>
    </div>
  )
}
