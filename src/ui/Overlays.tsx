import { readArchive } from '../shared/archivePatches'
import { DialogSheet } from './common/DialogSheet'
import { CastDialog } from './browser/CastDialog'
import { ScreenPicker, SharingStatus } from './browser/ScreenPicker'
import { GitHubFolder } from './spaces/GitHubFolder'
import { NavigationMenu } from './browser/NavigationMenu'
import { SidebarMenu } from './browser/Toolbar'
import { ShareBoost } from './tools/BoostShare'
import { BoostEditor } from './tools/BoostEditor'
import { Capture } from './tools/Capture'
import { TranslateBubble } from './browser/Translation'
import { SiteControl, SplitMenu } from './browser/SiteControl'
import { OpenIn } from './browser/LittleArc'
import { NewSpace } from './spaces/NewSpace'
import { SwitchArc } from './setup/SwitchArc'
import { RestoreData } from './setup/RestoreData'
import { ImportStart, ImportPreview } from './setup/Import'
import { SpaceDialog, ChooseIcon, ProfilePicker } from './spaces/Spaces'
import { GiftDialog, ShareDialog } from './sidebar/Share'
import { PinnedEditor, RenameFavorite } from './sidebar/PinnedEditor'
import { PullPreview } from './sidebar/PullPreview'
import { AppPreview } from './sidebar/AppPreview'
import { TabPreview } from './sidebar/TabPreview'
import { ThemePicker } from './spaces/ThemePicker'
import { Switcher } from './browser/Switcher'
import { Toast } from './common/Toast'
import { CreationMenu } from './sidebar/CreationMenu'
import { removeDocument } from '../shared/workspace'
import { current, dismiss, hidePanel, organize, useUI, type Panel } from './store'
import { Modal } from './common/Controls'
import { AppMark } from './common/Icons'
import { CommandBar } from './command/CommandBar'
import { closeTabs } from './browser/navigation'
import { ExtensionMenu, ClearData } from './browser/Utility'

function Confirm({ panel: p }: { panel: Extract<Panel, { kind: 'confirm' }> }) {
  function accept() {
    if (p.action === 'folder' && p.target) {
      closeTabs([p.target], true)
      return
    }
    organize(
      p.action === 'archive'
        ? 'Clear Archive'
        : p.action === 'document'
          ? 'Delete Document'
          : 'Delete Boost',
      (s) => {
        const profileId = current(s).profile.id
        if (p.action === 'archive')
          s.data.archive = readArchive(s.data).filter((a) => a.profileId !== profileId)
        if (p.action === 'document' && p.target) removeDocument(s.data, p.target)
        if (p.action === 'boost' && p.target)
          s.data.boosts = s.data.boosts.filter((b) => b.id !== p.target)
        hidePanel(s)
      },
    )
  }
  return (
    <DialogSheet variant="delete" title={p.title} action={p.label} onConfirm={accept}>
      <p>{p.description}</p>
    </DialogSheet>
  )
}

function PanelContent({ panel: p, navigating }: { panel: Panel; navigating: boolean }) {
  const s = useUI()
  switch (p.kind) {
    case 'cast':
      return <CastDialog key={p.id} panel={p} />
    case 'presentScreen':
      return <ScreenPicker key={p.question.id} question={p.question} />
    case 'switchArc':
      return <SwitchArc />
    case 'restoreData':
      return <RestoreData />
    case 'import':
      return <ImportStart setup={p.setup} />
    case 'importPreview':
      return <ImportPreview panel={p} key={p.file} />
    case 'github':
      return <GitHubFolder spaceId={p.spaceId} id={p.id} />
    case 'spaceDialog':
      return <SpaceDialog panel={p} />
    case 'gift':
      return <GiftDialog />
    case 'shareBoost':
      return <ShareBoost key={p.id} id={p.id} />
    case 'shareGroup':
      return <ShareDialog ids={p.ids} space={p.space} />
    case 'renameFavorite':
      return <RenameFavorite id={p.id} />
    case 'editPin':
      return <PinnedEditor id={p.id} />
    case 'newSpace':
      return <NewSpace move={p.move} convert={p.convert} swipe={p.swipe} />
    case 'theme':
      return <ThemePicker id={p.spaceId} navigating={navigating} />
    case 'icon':
      return <ChooseIcon id={p.id} space={p.space} />
    case 'profile':
      return <ProfilePicker id={p.spaceId} create={p.create} initial={p.profileId} />
    case 'pull':
      return <PullPreview key={p.id} id={p.id} />
    case 'appPreview':
      return <AppPreview key={p.id} panel={p} />
    case 'folder':
    case 'recentPages':
      return <TabPreview key={p.id} panel={p} />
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
    case 'translate':
      return <TranslateBubble id={p.id} />
    case 'site':
      return <SiteControl panel={p} />
    case 'extensions':
      return <ExtensionMenu />
    case 'confirm':
      return <Confirm panel={p} />
    case 'bar':
      return <CommandBar key={current(s).profile.id + ':' + (p.compose ? 'chat' : p.mode)} bar={p} />
    case 'plus':
      return <CreationMenu />
    case 'navigationMenu':
      return <NavigationMenu panel={p} />
    case 'sidebarMenu':
      return <SidebarMenu />
    case 'switcher':
      return <Switcher panel={p} />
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

export function Overlays({ navigating }: { navigating: boolean }) {
  const s = useUI()
  const note = s.toast
  return (
    <>
      <SharingStatus />
      {s.panel && <PanelContent panel={s.panel} navigating={navigating} />}
      {note && <Toast note={note} key={note.click ?? note.message} />}
    </>
  )
}
