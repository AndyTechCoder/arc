import { useState } from 'react'
import { createFolder } from './browser/actions'
import { readArchive } from '../shared/archivePatches'
import { DialogSheet } from './common/DialogSheet'
import { ChooseBlockers } from './common/Blockers'
import { CastDialog } from './browser/CastDialog'
import { PerformanceReview } from './browser/PerformanceReview'
import { ScreenPicker, SharingStatus } from './browser/ScreenPicker'
import { GitHubFolder } from './spaces/GitHubFolder'
import { NavigationMenu } from './browser/NavigationMenu'
import { SidebarMenu } from './browser/Toolbar'
import { ShareBoost } from './tools/BoostShare'
import { BoostEditor } from './tools/BoostEditor'
import { Capture } from './tools/Capture'
import { TranslateBubble } from './browser/Translation'
import { SelectionTranslation } from './browser/SelectionTranslation'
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
import { CreationMenu } from './sidebar/CreationMenu'
import { removeDocument } from '../shared/workspace'
import { current, dismiss, hidePanel, irreversible, organize, useUI, type Panel } from './store'
import { CommandBar } from './command/CommandBar'
import { closeTabs } from './browser/navigation'
import { ClearData } from './browser/Utility'
import { DeveloperExtensions } from './browser/DeveloperExtensions'

function NewFolder({ panel }: { panel: Extract<Panel, { kind: 'newFolder' }> }) {
  const [name, setName] = useState('')
  const title = name.trim()
  return (
    <DialogSheet
      variant="rename"
      title="New Folder…"
      action="Create"
      disabled={!title}
      onConfirm={() => createFolder(undefined, panel.ids, title)}
    >
      <input
        aria-label="Folder name"
        className="field"
        placeholder="What are you organizing?"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={300}
      />
    </DialogSheet>
  )
}

function Confirm({ panel: p }: { panel: Extract<Panel, { kind: 'confirm' }> }) {
  function accept() {
    if (p.action === 'folder' && p.target) {
      closeTabs([p.target], true)
      return
    }
    organize(
      p.action === 'archive'
        ? irreversible
        : p.action === 'document'
          ? 'Delete Document'
          : 'Delete Boost',
      (s) => {
        const profileId = current(s).profile.id
        if (p.action === 'archive' && p.target === profileId) {
          s.data.archive = readArchive(s.data).filter((a) => a.profileId !== profileId)
          if (s.data.archiveFolders)
            s.data.archiveFolders = s.data.archiveFolders.filter((f) => f.profileId !== profileId)
        }
        if (p.action === 'document' && p.target) removeDocument(s.data, p.target)
        if (p.action === 'boost' && p.target)
          s.data.boosts = s.data.boosts.filter((b) => b.id !== p.target)
        hidePanel(s)
      },
    )
  }
  return (
    <DialogSheet
      variant={p.action === 'archive' ? 'archive' : 'delete'}
      title={p.title}
      action={p.label}
      onConfirm={accept}
    >
      <p>{p.description}</p>
    </DialogSheet>
  )
}

function PanelContent({ panel: p, navigating }: { panel: Panel; navigating: boolean }) {
  const s = useUI()
  switch (p.kind) {
    case 'performanceReview':
      return <PerformanceReview notice={p.notice} />
    case 'cast':
      return <CastDialog key={p.id} panel={p} />
    case 'presentScreen':
      return <ScreenPicker key={p.question.id} question={p.question} />
    case 'switchArc':
      return <SwitchArc extension={p.extension} />
    case 'blockers':
      return <ChooseBlockers rows={[p.row]} close={dismiss} sidebar />
    case 'restoreData':
      return <RestoreData />
    case 'import':
      return <ImportStart setup={p.setup} />
    case 'importPreview':
      return <ImportPreview panel={p} key={p.file} />
    case 'github':
      return <GitHubFolder spaceId={p.spaceId} id={p.id} setupTeam={p.setupTeam} created={p.created} />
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
    case 'newFolder':
      return <NewFolder panel={p} />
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
      return <BoostEditor key={p.id} id={p.id} fresh={p.fresh} />
    case 'capture':
      return <Capture panel={p} />
    case 'developer':
      return <SplitMenu />
    case 'openIn':
      return <OpenIn />
    case 'translate':
      return <TranslateBubble id={p.id} />
    case 'translateSelection':
      return <SelectionTranslation key={p.document} panel={p} />
    case 'site':
      return <SiteControl panel={p} />
    case 'extensions':
      return <DeveloperExtensions />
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
    default:
      return null
  }
}

export function Overlays({ navigating }: { navigating: boolean }) {
  const s = useUI()
  return (
    <>
      <SharingStatus />
      {s.panel && <PanelContent panel={s.panel} navigating={navigating} />}
    </>
  )
}
