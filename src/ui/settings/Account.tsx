import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Check, ChevronRight, Copy, Download, Gift, Share } from 'lucide-react'
import { localDay, membership } from '../../shared/membership'
import { settings } from '../browser/actions'
import { AppMark } from '../common/Icons'
import { SidebarSync } from './SidebarSync'
import { isMac, notifyError, patchWorkspace, present, request, toast, useUI } from '../store'
import { cardShape, cardShapes, validCardDate } from '../../shared/cardDesign'
import { cutoutColors, patterns } from './cardPatterns'
import { Card, Row, Sheet, Choice } from './Fields'
import { artShape, editions, renderCard } from './membershipArt'

function DisplayName({ close }: { close: () => void }) {
  const {
    accountName,
    memberArt = 0,
    memberNickname,
    memberDesign,
    memberSince,
  } = useUI((s) => s.data.settings)
  const [since, setSince] = useState(memberSince ?? '')
  const [shape, setShape] = useState(cardShape(memberDesign?.shape))
  const [palette, setPalette] = useState((memberDesign?.palette ?? 1) - 1)
  const [name, setName] = useState(accountName === 'Account' ? '' : accountName)
  const [nickname, setNickname] = useState(memberNickname ?? '')
  const [art, setArt] = useState(memberArt)
  return (
    <Sheet title="Change your Display Name" close={close} width={360}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          patchWorkspace((d) => {
            d.settings.accountName = name.trim() || 'Account'
            d.settings.memberNickname = nickname.trim()
            d.settings.memberArt = art
            if (shape) d.settings.memberDesign = { shape, palette: palette + 1 }
            else delete d.settings.memberDesign
            if (validCardDate(since, localDay())) d.settings.memberSince = since
            else delete d.settings.memberSince
          })
          close()
        }}
      >
        <label>
          Display Name
          <input
            className="field"
            autoFocus
            maxLength={36}
            autoComplete="off"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Nickname
          <input
            className="field"
            maxLength={60}
            autoComplete="off"
            placeholder="Space Traveler"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
          />
        </label>
        <div className="member-choice">
          <span>Design</span>
          <Choice
            label="Card design"
            value={shape ?? ''}
            onChange={(value) => setShape(cardShape(value))}
          >
            <option value="">Landscape</option>
            {cardShapes.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Choice>
        </div>
        <div className="member-editions" role="group" aria-label="Card colors">
          {(shape ? cutoutColors : editions).map(([title, base, left, top, right], index) => (
            <button
              type="button"
              key={title}
              title={title}
              aria-label={title}
              aria-pressed={(shape ? palette : art) === index}
              style={{
                background:
                  'radial-gradient(circle at 15% 20%, ' +
                  top +
                  ', transparent 55%),linear-gradient(40deg,' +
                  left +
                  ', ' +
                  base +
                  ' 50%, ' +
                  right +
                  ')',
              }}
              onClick={() => (shape ? setPalette(index) : setArt(index))}
            >
              {(shape ? palette : art) === index && <Check size={15} strokeWidth={3} />}
            </button>
          ))}
        </div>
        <label>
          Date joined (optional)
          <input
            className="field"
            type="date"
            max={localDay()}
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
        </label>
        <small>
          Enter the date on your Arc card or leave it blank to use the date you started here. Sharing the
          card shows both names and the printed date.
        </small>
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Sheet>
  )
}

// Keep the hit area flat. Sampling the transformed face feeds its own motion
// back into the angles, most noticeably at the edge of the card.
function tilt(e: PointerEvent<HTMLDivElement>) {
  const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
  const x = (e.clientX - left) / width
  const y = (e.clientY - top) / height
  const style = e.currentTarget.style
  style.setProperty('--pitch', y * 4 - 2 + 'deg')
  style.setProperty('--yaw', 2 - x * 4 + 'deg')
  style.setProperty('--light-x', x * 100 + '%')
  style.setProperty('--light-y', y * 100 + '%')
}

function MembershipCard() {
  const {
    accountName,
    memberNickname,
    memberArt = 0,
    memberDesign,
    memberSince,
  } = useUI((s) => s.data.settings)
  const firstDay = useUI((s) => s.firstDay)
  const day = memberSince && validCardDate(memberSince, localDay()) ? memberSince : firstDay
  const cutout = memberDesign && patterns[memberDesign.shape]
  const name = accountName === 'Account' ? 'Arc Member' : accountName
  const nickname = memberNickname || 'Space Traveler'
  const canvas = useRef<HTMLCanvasElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const [today, tick] = useState(() => localDay())
  useEffect(() => {
    const clock = window.setInterval(() => tick(localDay()), 60_000)
    return () => clearInterval(clock)
  }, [])
  useLayoutEffect(() => {
    const paper = canvas.current!
    const proof = preview.current!
    const draw = () => {
      renderCard(paper, day, name, nickname, memberArt, memberDesign)
      // Chromium samples a transformed canvas bilinearly. Prefilter the 3x
      // print to a 2x texture to preserve the fine lines on non-Retina screens.
      const c = proof.getContext('2d')!
      c.clearRect(0, 0, proof.width, proof.height)
      c.imageSmoothingQuality = 'high'
      c.drawImage(paper, 0, 0, proof.width, proof.height)
    }
    draw()
    if (document.fonts.check('640 24px "Inter Tight"')) return
    let current = true
    void document.fonts.load('640 24px "Inter Tight"').then(() => {
      if (current) draw()
    })
    return () => {
      current = false
    }
  }, [day, today, name, nickname, memberArt, memberDesign])

  async function send(button: HTMLButtonElement, action: 'share' | 'save' | 'copy') {
    const title = 'Arc Membership Card'
    const image = canvas.current!.toDataURL('image/png')
    if (action === 'share') {
      const { left, width, bottom } = button.getBoundingClientRect()
      await request('shareCapture', { image, point: { x: left + width / 2, y: bottom } })
    } else if (action === 'copy') {
      await request('capture', { name: title, image, store: false, copy: true })
      toast('Membership Card Copied')
    } else {
      const data = Uint8Array.from(atob(image.split(',')[1]), (c) => c.charCodeAt(0))
      if (await request('saveFile', { name: title + '.png', data })) toast('Membership Card Saved')
    }
  }

  const { joined } = membership(day)
  return (
    <div>
      <div className="membership-card" onPointerEnter={tilt} onPointerMove={tilt}>
        <canvas hidden ref={canvas} width={720} height={1080} />
        <div className="member-print">
          <canvas
            ref={preview}
            width={480}
            height={720}
            role="img"
            aria-label={'Membership Card, ' + name + ', ' + nickname + ', joined ' + joined}
          />
          <div
            className={'member-light' + (cutout ? ' cutout' : '')}
            style={{ clipPath: 'path("' + (cutout || artShape) + '")' }}
          />
        </div>
      </div>
      <div className="member-actions" role="group" aria-label="Membership Card">
        {isMac() && (
          <button
            className="pref-button"
            onClick={(e) => void send(e.currentTarget, 'share').catch(notifyError)}
          >
            <Share size={13} /> Share
          </button>
        )}
        <button
          className="pref-button"
          onClick={(e) => void send(e.currentTarget, 'save').catch(notifyError)}
        >
          <Download size={13} /> Save
        </button>
        <button
          className="pref-button"
          onClick={(e) => void send(e.currentTarget, 'copy').catch(notifyError)}
        >
          <Copy size={13} /> Copy
        </button>
      </div>
    </div>
  )
}

export function Account() {
  const s = useUI()
  const name = s.data.settings.accountName
  const [editing, edit] = useState(false)
  const [isDefault, setDefault] = useState(s.defaultBrowser)
  useEffect(() => {
    if (s.focused) void request('defaultBrowser', undefined).then(setDefault)
  }, [s.focused])
  return (
    <>
      {!isDefault && (
        <Card className="default-banner">
          <AppMark size={20} /> Arc works best as your default browser
          <button className="pref-button" onClick={() => void request('window', 'defaultBrowser')}>
            Make Default
          </button>
        </Card>
      )}
      <div className="member-pane">
        <MembershipCard />
        <div>
          <h3>Account</h3>
          <Card>
            <Row label={name === 'Account' ? 'Local account' : name} help="On this device">
              <button className="pref-button" onClick={() => edit(true)}>
                Edit Name…
              </button>
            </Row>
            <Row
              label="Profiles"
              help={
                s.data.profiles.length +
                ' ' +
                (s.data.profiles.length === 1 ? 'Profile' : 'Profiles') +
                ' · ' +
                s.data.spaces.length +
                ' ' +
                (s.data.spaces.length === 1 ? 'Space' : 'Spaces')
              }
            >
              <button className="pref-button" onClick={() => settings('Profiles')}>
                Manage Profiles…
              </button>
            </Row>
          </Card>
          <SidebarSync />
          <Card className="gift-row">
            <button className="pref-action" onClick={() => present({ kind: 'gift' })}>
              <Gift size={17} />
              <span>Gift Arc to a Friend</span>
              <ChevronRight size={14} />
            </button>
          </Card>
        </div>
      </div>
      {editing && <DisplayName close={() => edit(false)} />}
    </>
  )
}
