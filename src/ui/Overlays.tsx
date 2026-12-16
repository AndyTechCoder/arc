import { SidebarMenu } from './browser/Toolbar'
import { BoostEditor } from './tools/BoostEditor'
import { Capture } from './tools/Capture'
import { OpenIn, SiteControl, SplitMenu } from './browser/SiteControl'
import { NewSpace } from './spaces/NewSpace'
import { ImportStart, ImportPreview } from './setup/Import'
import { SpaceMenu, ChooseIcon, ProfilePicker, FolderPreview } from './spaces/Spaces'
import { ThemePicker } from './spaces/ThemePicker'
import { useEffect, useState } from 'react'
import { Check, FileText, PanelTop, PlusSquare } from 'lucide-react'
import { activePage, removeSpace, removeDocument, tabById, titleOf } from '../shared/workspace'
import { webURL } from '../shared/urls'
import { current, dismiss, request, update, hidePanel, organize, useUI, type Panel } from './store'
import { Keys, Modal } from './common/Controls'
import { AddSpaceIcon, AppMark, BoostIcon, EaselIcon, Favicon, FolderIcon } from './common/Icons'
import { CommandBar } from './command/CommandBar'
import { closePanel, execute } from './browser/actions'
import { focusTab, closeTabs } from './browser/navigation'
import { ExtensionMenu, ClearData } from './browser/Utility'
import { Shortcuts } from './browser/InternalPage'

const plusItems = [
  ['newSpace', 'New Space', AddSpaceIcon],
  ['newFolder', 'New Folder', FolderIcon],
  null,
  ['newEasel', 'New Easel', EaselIcon],
  ['newNote', 'New Note', FileText],
  ['boost', 'New Boost', BoostIcon],
  null,
  ['split', 'New Split View', PanelTop],
  ['newTab', 'New Tab', PlusSquare],
] as const

function PlusMenu() {
  const s = useUI()
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div
        className="floating-panel plus-menu"
        role="menu"
        aria-label="Create"
        style={{
          left: (s.anchor?.x ?? 188) + (s.anchor?.width ?? 32) / 2 - 188,
          bottom: s.anchor ? innerHeight - s.anchor.y + 13 : 56,
        }}
      >
        {plusItems.map((item, i) => {
          if (!item) return <hr key={i} />
          const [id, title, Icon] = item
          if (id === 'split' && !current(s).tab) return null
          return (
            <button
              key={id}
              className="menu-line"
              role="menuitem"
              onClick={() => {
                dismiss()
                execute(id)
              }}
            >
              <Icon size={20} />
              {title}
              {!['newFolder', 'newSpace', 'split'].includes(id) && <Keys action={id} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Switcher({ panel }: { panel: Extract<Panel, { kind: 'switcher' }> }) {
  const s = useUI()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 120)
    return () => clearTimeout(t)
  }, [])
  if (!visible) return null
  return (
    <div
      className="shade switcher-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePanel()
      }}
    >
      <div className="switcher floating-panel">
        {panel.ids.map((id, i) => {
          const tab = tabById(s.data, id)
          if (!tab) return null
          return (
            <button key={id} className={i === panel.index ? 'picked' : ''} onClick={() => focusTab(id)}>
              <div>
                <Favicon {...activePage(tab)} icon={tab.icon} size={38} />
              </div>
              <span>{titleOf(tab)}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Permissions() {
  const s = useUI()
  const permission = s.permission
  if (!permission) return null
  const matching = Object.entries(s.awake).find(([, runtime]) => runtime.guestId === permission.guestId)
  if (!matching || matching[0] !== current(s).page?.id) return null
  const { origin, label, id, permission: key } = permission
  function answer(allow: boolean, save: boolean) {
    if (save)
      update((d) => {
        const { profile } = current(d)
        profile.sites[origin] ??= {}
        profile.sites[origin].permissions ??= {}
        profile.sites[origin].permissions![key] = allow ? 'allow' : 'deny'
      })
    update((d) => {
      d.permission = undefined
    })
    void request('permission', { id, allow })
  }
  return (
    <div className="permission floating-panel">
      <h3>{webURL(origin)?.host}</h3>
      <p>This site wants to {label}.</p>
      <div className="row">
        <button className="secondary" onClick={() => answer(false, true)}>
          Block
        </button>
        <button className="secondary" onClick={() => answer(true, false)}>
          Allow Once
        </button>
        <button className="primary" onClick={() => answer(true, true)}>
          Allow
        </button>
      </div>
    </div>
  )
}

function Confirm({ panel: p }: { panel: Extract<Panel, { kind: 'confirm' }> }) {
  function accept() {
    if (p.action === 'folder' && p.target) {
      closeTabs([p.target], true)
      return
    }
    organize((s) => {
      const profileId = current(s).profile.id
      if (p.action === 'archive')
        s.data.archive = s.data.archive.filter((a) => a.profileId !== profileId)
      if (p.action === 'document' && p.target) removeDocument(s.data, p.target)
      if (p.action === 'space' && p.target) removeSpace(s.data, p.target)
      if (p.action === 'boost' && p.target)
        s.data.boosts = s.data.boosts.filter((b) => b.id !== p.target)
      hidePanel(s)
    })
  }
  return (
    <Modal label={p.title}>
      <h2>{p.title}</h2>
      <p>{p.description}</p>
      <div className="actions">
        <button className="secondary" autoFocus onClick={dismiss}>
          Cancel <kbd>ESC</kbd>
        </button>
        <button className="danger" onClick={accept}>
          {p.label}
        </button>
      </div>
    </Modal>
  )
}

function PanelContent({ panel: p }: { panel: Panel }) {
  const s = useUI()
  switch (p.kind) {
    case 'import':
      return <ImportStart setup={p.setup} />
    case 'importPreview':
      return <ImportPreview panel={p} key={p.file} />
    case 'spaceMenu':
      return <SpaceMenu id={p.id} />
    case 'newSpace':
      return <NewSpace />
    case 'theme':
      return <ThemePicker id={p.spaceId} />
    case 'icon':
      return <ChooseIcon id={p.id} space={p.space} />
    case 'profile':
      return <ProfilePicker id={p.spaceId} create={p.create} />
    case 'folder':
      return <FolderPreview id={p.id} />
    case 'clearData':
      return <ClearData id={p.profileId} />
    case 'boost':
      return <BoostEditor key={p.id} id={p.id} />
    case 'capture':
      return <Capture panel={p} />
    case 'developer':
      return <SplitMenu />
    case 'openIn':
      return <OpenIn />
    case 'site':
      return <SiteControl panel={p} />
    case 'extensions':
      return <ExtensionMenu />
    case 'confirm':
      return <Confirm panel={p} />
    case 'bar':
      return <CommandBar key={p.mode} bar={p} />
    case 'plus':
      return <PlusMenu />
    case 'sidebarMenu':
      return <SidebarMenu />
    case 'switcher':
      return <Switcher panel={p} />
    case 'shortcuts':
      return (
        <Modal label="Essential Keyboard Shortcuts" className="shortcut-modal">
          <Shortcuts />
        </Modal>
      )
    case 'about':
      return (
        <Modal label="About Arc Rebuilt" className="about">
          <AppMark size={64} />
          <h2>Arc Rebuilt</h2>
          <p>
            Version {s.version}
            <br />
            Chromium {s.chromium}
          </p>
          <p>Independent recreation. Not affiliated with The Browser Company.</p>
          <button className="secondary" onClick={dismiss}>
            Done
          </button>
        </Modal>
      )
    default:
      return null
  }
}

export function Overlays() {
  const s = useUI()
  const note = s.toast
  return (
    <>
      {s.panel && <PanelContent panel={s.panel} />}
      {note && (
        <div className="toast" role="status">
          <Check size={15} strokeWidth={2.6} />
          <span>{note.message}</span>
          {note.action && (
            <button
              onClick={() => {
                update((s) => {
                  s.toast = undefined
                })
                execute(note.action!)
              }}
            >
              {note.label}
            </button>
          )}
        </div>
      )}
      <Permissions />
    </>
  )
}
