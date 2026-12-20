import { siteSettingsEntry } from '../../shared/browserSettings'
import { localFile } from '../../shared/localFile'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  CodeXml,
  Columns2,
  Ellipsis,
  LockKeyhole,
  LockKeyholeOpen,
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Minus,
  ScanText,
  PictureInPicture2,
  Pin,
  Plus,
  Rows2,
  ShieldCheck,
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
import { BoostIcon, BoostBrushIcon, Favicon, PortionIcon } from '../common/Icons'
import { SitePermissions, siteEdit } from '../settings/Permissions'
import { hostOf, webURL } from '../../shared/urls'
import { MAX_PANES } from '../../shared/workspace'
import { editBoost, execute, zoom } from './actions'
import { guestAction, peek, openURL } from './navigation'
import { useActionIcons } from './ExtensionIcon'
import { developer, orderedExtensions, pinExtension, runExtension, toggleDeveloper } from './site'
import { extensionMenu } from './extensionMenu'
import { useExtensions } from './Utility'

function Setting({
  title,
  subtitle,
  enabled,
  onClick,
  children,
  disabled,
}: {
  title: string
  subtitle: string
  enabled: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      className="site-setting"
      role="switch"
      aria-label={title}
      aria-checked={enabled}
      onClick={onClick}
      disabled={disabled}
    >
      <i>{children}</i>
      <span>
        {title}
        <small>{subtitle}</small>
      </span>
    </button>
  )
}

function SiteZoom({ percent }: { percent: number }) {
  return (
    <div className="site-zoom">
      Zoom
      <i className="spacer" />
      <IconButton label="Zoom Out" onClick={() => zoom(-1)}>
        <Minus size={15} />
      </IconButton>
      <button onClick={() => zoom(0)} title="Reset Zoom">
        {percent}%
      </button>
      <IconButton label="Zoom In" onClick={() => zoom(1)}>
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
  const a = s.anchor
  const point = a ? { x: a.x + a.width / 2 - 131, y: a.y + a.height + 10 } : undefined
  return (
    <Popover className="site-card" width={262} height={182} point={point} arrow>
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
    </Popover>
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
  if (!url || !page) return null
  const prefs = s.data.settings
  const origin = url.origin
  const site = profile.sites[origin]
  const boosts = s.data.boosts.filter((b) => b.profileId === profile.id && b.host === hostOf(page.url))
  const dev = developer(page, s)
  const blocking = (prefs.blockAds || prefs.blockTrackers) && !profile.useExtensionBlocker
  const blocked = blocking && site?.blockAds !== false
  const pip = prefs.pictureInPicture && site?.pictureInPicture !== false
  const secure = url.protocol === 'https:' && !status?.error
  const incognito = s.options.mode === 'incognito'
  const a = s.anchor
  const point = a ? { x: a.x + a.width / 2 - 131, y: a.y + a.height + 10 } : undefined
  const percent = Math.round(100 * (site?.zoom ?? page.zoom ?? 1))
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
    <Popover className="site-card" width={262} height={346} point={point} arrow>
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
                {secure ? 'Connection is secure' : status?.error ? 'Connection failed' : 'Not secure'}
              </span>
            </div>
            <SitePermissions profile={profile} origin={origin} />
            <SiteZoom percent={percent} />
            <button
              className="menu-line"
              onClick={() => {
                siteEdit(profile.id, origin, (v) => {
                  delete v.permissions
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
                <Share size={17} strokeWidth={1.55} />
              </IconButton>
              <IconButton label="New Boost" disabled={!prefs.boosts} onClick={() => execute('boost')}>
                <BoostBrushIcon size={17} />
              </IconButton>
              <IconButton
                label="Capture a portion of this page"
                action="capture"
                onClick={() => execute('capture')}
              >
                <PortionIcon size={20} />
              </IconButton>
              <IconButton
                label="Capture the full page"
                action="captureFull"
                onClick={() => execute('captureFull')}
              >
                <ScanText size={18} strokeWidth={1.6} />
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
                          onContextMenu={(e) => extensionMenu(e, profile.id, item, status?.guestId)}
                          onClick={(e) => runExtension(profile.id, item, e.currentTarget)}
                        >
                          {icon(item, 18)}
                        </IconButton>
                        <button
                          className="pin-ext"
                          aria-label={(pinned ? 'Unpin ' : 'Pin ') + item.name}
                          aria-pressed={!!pinned}
                          onClick={() => pinExtension(profile.id, item.id)}
                        >
                          <Pin size={10} fill="currentColor" />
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
                      title={item.name}
                      enabled={item.enabled}
                      subtitle={item.enabled ? 'Enabled' : 'Disabled'}
                      onClick={() =>
                        patchWorkspace((data) => {
                          const b = data.boosts.find((v) => v.id === item.id)
                          if (b) b.enabled = !b.enabled
                        })
                      }
                    >
                      <BoostIcon size={17} />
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
                  <CodeXml size={19} />
                </Setting>
                <Setting
                  title="Block Ads & Trackers"
                  enabled={blocked}
                  subtitle={blocked ? 'On' : 'Off'}
                  onClick={() => {
                    if (!blocking) {
                      toast('The built-in ad blocker is off. You can change this in Settings.')
                      return
                    }
                    siteEdit(profile.id, origin, (v) => {
                      v.blockAds = !blocked
                    })
                    void guestAction('reload', page)
                  }}
                >
                  <ShieldCheck size={19} />
                </Setting>
                <Setting
                  title="Automatic Picture-In-Picture"
                  enabled={pip}
                  subtitle={pip ? 'Allowed' : 'Blocked'}
                  onClick={() => {
                    if (!prefs.pictureInPicture) {
                      toast('Turn on Picture in Picture in Advanced Settings.')
                      return
                    }
                    siteEdit(profile.id, origin, (v) => {
                      v.pictureInPicture = !pip
                    })
                  }}
                >
                  <PictureInPicture2 size={18} />
                </Setting>
              </div>
            </div>
            <footer>
              <button onClick={() => show(true)}>
                {secure ? <LockKeyhole size={14} /> : <LockKeyholeOpen size={14} />}
                {secure ? 'Secure' : 'Not Secure'}
              </button>
              <i className="spacer" />
              {percent !== 100 && (
                <button aria-label="Reset Zoom" onClick={() => zoom(0)}>
                  {percent}%
                </button>
              )}
              <IconButton label="More" onClick={() => void more().catch(notifyError)}>
                <Ellipsis size={18} />
              </IconButton>
            </footer>
          </>
        )}
      </div>
    </Popover>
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
