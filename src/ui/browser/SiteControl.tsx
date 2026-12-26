import { useAutomaticPicture } from './useAutomaticPicture'
import { changeAutomaticPicture } from '../../shared/picture'
import { visualBoost } from './boost'
import { defaultZoom } from '../../shared/pageZoom'
import { requestedZoom } from '../../shared/extensionZoom'
import { previewSource, previewApps } from '../../shared/appPreview'
import { recentService } from '../../shared/preview'
import { siteSettingsEntry } from '../../shared/browserSettings'
import { localFile } from '../../shared/localFile'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  Columns2,
  Ellipsis,
  LockKeyhole,
  LockKeyholeOpen,
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Minus,
  Plus,
  Rows2,
  Split,
  Share,
} from 'lucide-react'
import {
  patchWorkspace,
  current,
  dismiss,
  isMac,
  notifyError,
  request,
  toast,
  useUI,
  type Panel,
} from '../store'
import { IconButton, Keys, Popover } from '../common/Controls'
import { SiteBadge, SitePanel } from './SiteMaterial'
import { SystemSymbol } from '../common/SystemSymbol'
import { BoostBrushIcon, Favicon, PortionIcon } from '../common/Icons'
import { SitePermissions, siteEdit } from '../settings/Permissions'
import { setBoostEnabled } from '../../shared/boost'
import { hostOf, secureWebOrigin, webURL } from '../../shared/urls'
import { MAX_PANES } from '../../shared/workspace'
import { editBoost, execute, zoom } from './actions'
import { guestAction, peek, openURL } from './navigation'
import { useActionIcons } from './ExtensionIcon'
import { developer, orderedExtensions, pinExtension, runExtension, toggleDeveloper } from './site'
import { extensionMenu } from './extensionMenu'
import { useExtensions } from './Utility'

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// When Edit appears the last letters vanish immediately. Move the
// ellipsis independently and reveal whole letters again on the way out.
function BoostTitle({ title }: { title: string }) {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const row = ref.current!
    const label = row.firstElementChild!
    const text = label.firstChild
    if (!text || !row.offsetWidth) return
    const scale = row.getBoundingClientRect().width / row.offsetWidth
    if (!scale) return
    const dots = row.lastElementChild!.getBoundingClientRect().width / scale
    const full = label.getBoundingClientRect().width / scale
    const range = document.createRange()
    range.setStart(text, 0)
    const wide = row.offsetWidth
    const narrow = wide - 28
    let rest = 0,
      over = 0
    for (const { index, segment } of letters.segment(title)) {
      range.setEnd(text, index + segment.length)
      const width = range.getBoundingClientRect().width / scale
      if (width + dots > wide) break
      if (segment.trim()) {
        rest = width
        if (width + dots <= narrow) over = width
      }
    }
    row.style.setProperty('--whole', (full <= wide ? full : rest) + 'px')
    row.style.setProperty('--short', (full <= narrow ? full : over) + 'px')
    row.style.setProperty('--dots', full <= wide ? '0' : '1')
    row.style.setProperty('--edit-dots', full <= narrow ? '0' : '1')
  }, [title])
  return (
    <strong ref={ref} className="site-boost-title">
      <span>{title}</span>
      <em aria-hidden />
    </strong>
  )
}

function Setting({
  title,
  subtitle,
  enabled,
  onClick,
  children,
  boost,
  disabled,
  hint,
}: {
  title: string
  subtitle: string
  enabled: boolean
  onClick: () => void
  children: ReactNode
  boost?: boolean
  disabled?: boolean
  hint?: string
}) {
  return (
    <button
      className="site-setting"
      role="switch"
      aria-label={title}
      aria-checked={enabled}
      title={hint}
      aria-description={hint}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
      <span>
        {boost ? <BoostTitle title={title} /> : <strong className="truncate">{title}</strong>}
        <small>{subtitle}</small>
      </span>
    </button>
  )
}

function SiteZoom({ percent, disabled }: { percent: number; disabled?: boolean }) {
  return (
    <div className="site-zoom">
      Zoom
      <i className="spacer" />
      <IconButton label="Zoom Out" disabled={disabled} onClick={() => zoom(-1)}>
        <Minus size={15} />
      </IconButton>
      <button disabled={disabled} onClick={() => zoom(0)} title="Reset Zoom">
        {percent}%
      </button>
      <IconButton label="Zoom In" disabled={disabled} onClick={() => zoom(1)}>
        <Plus size={15} />
      </IconButton>
    </div>
  )
}

type SiteProps = { panel: Extract<Panel, { kind: 'site' }> }
export function SiteControl({ panel }: SiteProps) {
  const s = useUI()
  const { page, status } = current(s)
  const file = page && localFile(page.url)
  if (!page || !file) return <WebControls panel={panel} />
  return (
    <SitePanel height={176}>
      <div className="site-card-content site-detail">
        <header title={file.title}>
          <Favicon url={page.url} size={17} />
          <span className="truncate">{file.title}</span>
        </header>
        <div className="site-security">Local file</div>
        <SiteZoom percent={Math.round((page.zoom ?? 1) * 100)} />
        <button
          className="menu-line"
          disabled={!status?.fileURL}
          onClick={() => {
            dismiss()
            void request('revealDocument', page.url).catch(notifyError)
          }}
        >
          {isMac() ? 'Show in Finder' : 'Show in Folder'}
        </button>
      </div>
    </SitePanel>
  )
}
function WebControls({ panel }: SiteProps) {
  const s = useUI()
  const [details, show] = useState(!!panel.details)
  const { page, status, profile } = current(s)
  const { items, busy } = useExtensions(profile.id)
  const ext = orderedExtensions(profile, items)
  const icon = useActionIcons(profile.id, !!ext.length, status?.guestId)
  const chosen = panel.cycle !== undefined && ext.length ? ext[panel.cycle % ext.length] : undefined
  const handled = useRef(false)
  useEffect(() => {
    if (busy || !panel.released || handled.current) return
    handled.current = true
    if (chosen) runExtension(profile.id, chosen)
    else {
      dismiss()
      execute('extensions')
    }
  }, [panel.released, chosen, profile.id, busy])
  const url = page && webURL(page.url)
  const pictureStatus = useAutomaticPicture(url ? profile.sites[url.origin] : undefined)
  if (!url || !page) return null
  const prefs = s.data.settings
  const origin = url.origin
  const site = profile.sites[origin]
  const boosts = s.data.boosts.filter((b) => b.profileId === profile.id && b.host === hostOf(page.url))
  const dev = developer(page, s)
  const blocking = (prefs.blockAds || prefs.blockTrackers) && !profile.useExtensionBlocker
  const blocked = blocking && site?.blockAds !== false
  const preview =
    s.options.mode === 'browser'
      ? (previewSource(page.url)?.app ?? (recentService(page.url) ? 'recentPreview' : undefined))
      : undefined
  const pip = prefs.pictureInPicture && pictureStatus === 'allowed'
  const paused = prefs.pictureInPicture && pictureStatus === 'paused'
  const secure = url.protocol === 'https:' && !status?.error
  // A local HTTP page can be a trustworthy origin for web APIs without
  // having an encrypted connection. Keep a previous choice reversible.
  const showPip = secure || site?.pictureInPicture !== undefined || paused
  const incognito = s.options.mode === 'incognito'
  const percent = Math.round(
    100 * requestedZoom(status?.tabZoom, profile, page, visualBoost(s, profile.id, page)),
  )
  async function share(button: Element) {
    const r = button.getBoundingClientRect()
    if (isMac() && page) {
      await request('share', { url: page.url, point: { x: r.x, y: r.bottom } })
      dismiss()
      return
    }
    const action = await request('menu', {
      items: [
        { label: 'Copy URL', id: 'copy', key: 'Mod+Shift+C' },
        { label: 'Copy URL as Markdown', id: 'markdown' },
        { label: 'Copy URL as Quote', id: 'quote' },
      ],
    })
    if (action) execute(action)
  }
  function allSettings() {
    if (s.options.mode !== 'browser') {
      show(true)
      return
    }
    const entry = siteSettingsEntry(origin)
    // Keep an existing Peek, including unsent edits, in its parent tab.
    if (s.peek) openURL(entry.url)
    else peek(entry.url, entry.title)
  }
  async function more() {
    const result = await request('menu', {
      items: [
        { id: 'cache', label: 'Clear Cache' },
        { id: 'cookies', label: 'Clear Cookies' },
        {},
        { id: 'boosts', label: 'Manage Boosts…' },
        { id: 'boost', label: 'New Boost…', disabled: !prefs.boosts },
        {},
        { id: 'extensions', label: 'Manage Extensions…', disabled: incognito },
        { id: 'addExtension', label: 'Add Extension…', disabled: incognito },
        {},
        { id: 'siteSettings', label: 'All Site Settings…' },
      ],
    })
    if (result === 'siteSettings') return allSettings()
    if (result === 'cookies' || result === 'cache') {
      await request('clear', {
        profileId: profile.id,
        origin,
        kinds: [result === 'cookies' ? 'cookiesOnly' : 'cache'],
      })
      dismiss()
      toast(result === 'cookies' ? 'Cookies cleared' : 'Cache cleared')
      void guestAction('reload', page)
    } else if (result) execute(result)
  }
  return (
    <SitePanel height={340}>
      <div className="site-card-content">
        {details ? (
          <div className="site-detail">
            <header>
              <IconButton label="Back to Site Controls" onClick={() => show(false)}>
                <ArrowLeft size={16} />
              </IconButton>
              <span className="truncate">{url.host}</span>
            </header>
            <div className="site-security">
              {secure ? <LockKeyhole size={18} /> : <LockKeyholeOpen size={18} />}
              <span>
                {status?.error
                  ? 'Connection failed'
                  : url.protocol === 'https:'
                    ? 'Connection is secure'
                    : secureWebOrigin(page.url)
                      ? 'Local connection (HTTP)'
                      : 'Not secure'}
              </span>
            </div>
            <SitePermissions profile={profile} origin={origin} />
            <SiteZoom percent={percent} disabled={status?.tabZoom?.mode === 'disabled'} />
            <button
              className="menu-line"
              onClick={() => {
                siteEdit(profile.id, origin, (v) => {
                  delete v.permissions
                  delete v.handlers
                })
                void request('forgetDevices', { profileId: profile.id, origin }).catch(notifyError)
                toast('Permissions reset')
              }}
            >
              Reset Permissions
            </button>
          </div>
        ) : (
          <>
            <div className="site-tools">
              <IconButton label="Share" onClick={(e) => void share(e.currentTarget).catch(notifyError)}>
                <SystemSymbol name="siteShare">
                  <Share size={18} strokeWidth={1.65} />
                </SystemSymbol>
              </IconButton>
              <IconButton label="New Boost" disabled={!prefs.boosts} onClick={() => execute('boost')}>
                <BoostBrushIcon size={17} />
              </IconButton>
              <IconButton
                label="Capture a portion of this page"
                action="capture"
                onClick={() => execute('capture')}
              >
                <SystemSymbol name="sitePhoto">
                  <PortionIcon size={19} />
                </SystemSymbol>
              </IconButton>
              <IconButton
                label="Capture the full page"
                action="captureFull"
                onClick={() => execute('captureFull')}
              >
                <SystemSymbol name="siteScan">
                  <svg
                    width="14.5"
                    height="18"
                    viewBox="0 0 14.5 18"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path
                      d="M4 1H2.25Q1 1 1 2.25V4M10.5 1h1.75q1.25 0 1.25 1.25V4M1 14v1.75Q1 17 2.25 17H4M10.5 17h1.75q1.25 0 1.25-1.25V14"
                      strokeWidth="1.75"
                    />
                    <path d="M4.3 6.3h5.9M4.3 9h5.9M4.3 11.7h3.3" strokeWidth="1.05" />
                  </svg>
                </SystemSymbol>
              </IconButton>
            </div>
            {!incognito && (
              <div className="site-extensions">
                <h3>
                  Extensions<button onClick={() => execute('extensions')}>Manage</button>
                </h3>
                <div className="site-grid">
                  {ext.map((item) => {
                    const pinned = profile.pinnedExtensions?.includes(item.id)
                    return (
                      <div key={item.id} className={'site-ext' + (chosen === item ? ' chosen' : '')}>
                        <IconButton
                          label={item.name}
                          aria-disabled={icon.disabled(item)}
                          data-tip={icon.hint(item) ?? item.name}
                          onContextMenu={(e) => extensionMenu(e, profile.id, item, status?.guestId)}
                          onClick={(e) =>
                            !icon.disabled(item) && runExtension(profile.id, item, e.currentTarget)
                          }
                        >
                          {icon(item, 16)}
                        </IconButton>
                        <button
                          className="pin-ext"
                          data-tip={pinned ? 'Unpin' : 'Pin'}
                          aria-label={(pinned ? 'Unpin ' : 'Pin ') + item.name}
                          aria-pressed={!!pinned}
                          onClick={() => pinExtension(profile.id, item.id)}
                        >
                          <SiteBadge name="sitePin" />
                        </button>
                      </div>
                    )
                  })}
                  <IconButton label="Add Extension" onClick={() => execute('addExtension')}>
                    <Plus size={18} />
                  </IconButton>
                </div>
              </div>
            )}
            {prefs.boosts && !!boosts.length && (
              <div className="site-extensions">
                <h3>
                  Boosts<button onClick={() => execute('boosts')}>Manage</button>
                </h3>
                {boosts.map((item) => (
                  <div key={item.id} className="boost-site-row">
                    <Setting
                      boost
                      title={item.name}
                      enabled={item.enabled}
                      subtitle={item.enabled ? 'Enabled' : 'Disabled'}
                      onClick={() =>
                        patchWorkspace((data) => {
                          const b = data.boosts.find((v) => v.id === item.id)
                          if (b) setBoostEnabled(data, b.id, !b.enabled)
                        })
                      }
                    >
                      <SiteBadge name="siteBoost" />
                    </Setting>
                    <IconButton label={'Edit ' + item.name} onClick={() => editBoost(item.id)}>
                      <ChevronRight size={15} />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
            <div className="site-preferences">
              <h3>
                Settings
                <button aria-label="All Site Settings" onClick={allSettings}>
                  More
                </button>
              </h3>
              <div className="site-settings">
                <Setting
                  title="Developer Mode"
                  enabled={dev}
                  subtitle={dev ? 'On' : 'Off'}
                  onClick={() => toggleDeveloper(page)}
                >
                  <SiteBadge name="siteHammer" />
                </Setting>
                {blocking && (
                  <Setting
                    title="Block Ads & Trackers"
                    enabled={blocked}
                    subtitle={blocked ? 'On' : 'Off'}
                    onClick={() => {
                      siteEdit(profile.id, origin, (v) => {
                        v.blockAds = !blocked
                      })
                      void guestAction('reload', page)
                    }}
                  >
                    <SiteBadge name="siteShield" />
                  </Setting>
                )}
                {preview && (
                  <Setting
                    title="Previews"
                    hint={
                      preview === 'recentPreview'
                        ? 'Show recent pages for supported sites from this Profile’s History'
                        : preview === 'gmailPreview'
                          ? 'Check Gmail for unread messages when you hover over a pin'
                          : 'Show ' + previewApps[preview] + ' previews from open tabs'
                    }
                    enabled={prefs[preview]}
                    subtitle={prefs[preview] ? 'On' : 'Off'}
                    onClick={() =>
                      patchWorkspace((d) => {
                        d.settings[preview] = !d.settings[preview]
                      })
                    }
                  >
                    <SiteBadge name="sitePreview" />
                  </Setting>
                )}
                {showPip && (
                  <Setting
                    title="Automatic Picture-In-Picture"
                    enabled={pip}
                    subtitle={pip ? 'Allowed' : paused ? 'Off for Today' : 'Blocked'}
                    onClick={() => {
                      if (!prefs.pictureInPicture) {
                        toast('Turn on Picture in Picture in Advanced Settings.')
                        return
                      }
                      siteEdit(profile.id, origin, (v) => {
                        changeAutomaticPicture(v, pip ? 'blocked' : 'allowed')
                      })
                    }}
                  >
                    <SiteBadge name="siteGear" />
                  </Setting>
                )}
              </div>
            </div>
            <footer>
              <button className={secure ? 'site-lock' : 'site-insecure'} onClick={() => show(true)}>
                <SystemSymbol name={secure ? 'siteLock' : 'siteUnlocked'}>
                  {secure ? (
                    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden>
                      <path d="M1.5 6V4a3.5 3.5 0 0 1 7 0v2H7.2V4a2.2 2.2 0 0 0-4.4 0v2Z" />
                      <rect x=".25" y="5.75" width="9.5" height="8" rx="1.3" />
                    </svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden>
                      <path d="M3.3 2.8A3.8 3.8 0 0 1 11 4v2h.25c.72 0 1.25.59 1.25 1.25v4L7.25 6h2.3V4a2.45 2.45 0 0 0-4.9 0v.15Zm-1.6 3.6L9.1 14h-6C2.18 14 1.5 13.46 1.5 12.5V7.45q0-.65.2-1.05" />
                      <path
                        d="M.8 1.05 13 13.25"
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth="1.5"
                      />
                    </svg>
                  )}
                </SystemSymbol>
                {secure ? 'Secure' : 'Insecure'}
              </button>
              <i className="spacer" />
              {percent !== Math.round(100 * defaultZoom(profile)) && (
                <button aria-label="Reset Zoom" onClick={() => zoom(0)}>
                  {percent}%
                </button>
              )}
              <IconButton label="More" onClick={() => void more().catch(notifyError)}>
                <SystemSymbol name="siteMore">
                  <Ellipsis size={18} strokeWidth={1.75} />
                </SystemSymbol>
              </IconButton>
            </footer>
          </>
        )}
      </div>
    </SitePanel>
  )
}

export function SplitMenu() {
  const s = useUI()
  const { tab } = current(s)
  const split = tab && tab.pages.length > 1
  const vertical = tab?.axis === 'vertical'
  const position = tab?.pages.findIndex((p) => p.id === tab.activePage) ?? 0
  const full = tab && tab.pages.length >= MAX_PANES
  const a = s.anchor
  const row = (id: string, label: string, glyph: ReactNode, disabled = false) => (
    <button key={id} className="menu-line" onClick={() => execute(id)} disabled={disabled}>
      {glyph}
      {label}
      <Keys action={id} />
    </button>
  )
  return (
    <Popover
      className="split-menu"
      width={split ? 284 : 236}
      point={a ? { x: a.x + a.width - (split ? 284 : 236), y: a.y + a.height + 2 } : undefined}
    >
      {!split ? (
        <>
          {row('split', 'Add Horizontal Split', <Columns2 />, full)}
          {row('vertical', 'Add Vertical Split', <Rows2 />, full)}
        </>
      ) : (
        <>
          {row(
            'priorPane',
            vertical ? 'Move Up' : 'Move Left',
            vertical ? <ArrowUp /> : <ArrowLeft />,
            position === 0,
          )}
          {row(
            'nextPane',
            vertical ? 'Move Down' : 'Move Right',
            vertical ? <ArrowDown /> : <ArrowRight />,
            position === tab.pages.length - 1,
          )}
          <hr />
          {vertical ? (
            <>
              {row('splitBottom', 'Add Bottom Split', <Rows2 />, full)}
              {row('splitTop', 'Add Top Split', <Rows2 />, full)}
            </>
          ) : (
            <>
              {row('splitRight', 'Add Right Split', <Columns2 />, full)}
              {row('splitLeft', 'Add Left Split', <Columns2 />, full)}
            </>
          )}
          {row('separate', 'Separate Tab from Split', <ArrowUpRight />)}
          {row(
            'flip',
            vertical ? 'Convert to Horizontal Split View' : 'Convert to Vertical Split View',
            <Split />,
          )}
          <hr />
          {row('shareSplit', 'Share Split View…', <Share />)}
        </>
      )}
    </Popover>
  )
}
