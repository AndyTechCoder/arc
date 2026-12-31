import { useMemo, useState } from 'react'
import { reviewNames } from '../../shared/reviewNames'
import { ArrowRight, FileText, FolderInput, FolderOpen, History, ChevronRight } from 'lucide-react'
import {
  counts,
  exportBookmarks,
  exportMarkdown,
  importPlan,
  locationWarning,
  parseImport,
  type Plan,
} from '../../shared/transfer'
import {
  current,
  dismiss,
  get,
  hidePanel,
  notifyError,
  organize,
  present,
  request,
  selectInWindow,
  toast,
  useUI,
  type Panel,
} from '../store'
import { CheckBox, Modal } from '../common/Controls'
import { SpaceSwatch } from '../spaces/SpaceSwatch'
import { themeList } from '../../shared/themes'
import type { ImportSpace } from '../../shared/transfer'
import { ArchiveImport } from './ArchiveImport'
import { ChoiceImport } from './ChoiceImport'
import { HistoryImport } from './HistoryImport'
import { SettingsImport } from './SettingsImport'
import type { RoutePlan } from '../../shared/arcRoutes'
import { RouteImport } from './RouteImport'

export async function exportFile(kind: 'markdown' | 'html') {
  const markdown = kind === 'markdown'
  try {
    const saved = await request('saveFile', {
      name: markdown ? 'Arc Data Export.md' : 'Bookmarks.html',
      data: markdown ? exportMarkdown(get().data) : exportBookmarks(get().data),
    })
    if (saved) toast(markdown ? 'Spaces and tabs exported' : 'Bookmarks exported')
  } catch (e) {
    notifyError(e)
  }
}

export async function chooseImport(setup?: boolean) {
  try {
    const selected = await request('import', undefined)
    if (selected)
      present({
        kind: 'importPreview',
        file: selected.name,
        text: selected.text,
        preferences: selected.preferences,
        choices: selected.choices,
        archive: selected.archive,
        setup,
      })
  } catch (e) {
    notifyError(e)
  }
}

export function ImportStart({ setup }: { setup?: boolean }) {
  const [history, showHistory] = useState(false)
  const regular = useUI((s) => s.options.mode === 'browser')
  if (regular && history) return <HistoryImport back={() => showHistory(false)} />
  return (
    <Modal label="Import" className="import">
      <FolderInput size={34} />
      <h2>Bring your tabs to Arc</h2>
      <p>Choose an Arc export or a bookmarks file. You’ll get a preview before importing.</p>
      {regular && (
        <button className="switch-arc-choice" onClick={() => present({ kind: 'switchArc' })}>
          <FolderInput size={20} />
          <span>
            Switch from Arc…<small>Bring over Profiles, Spaces, history and more</small>
          </span>
          <i className="spacer" />
          <ChevronRight size={14} />
        </button>
      )}
      <div className="import-help">
        <h4>Coming from Arc on Mac?</h4>
        <p>In the file picker, press ⇧⌘G and enter</p>
        <code>~/Library/Application Support/Arc/</code>
        <dl className="arc-import-files">
          <dt>Spaces and tabs</dt>
          <dd>StorableSidebar.json</dd>
          {regular && (
            <>
              <dt>Archive</dt>
              <dd>StorableArchiveItems.json</dd>
              <dt>Air Traffic Control</dt>
              <dd>StorableLinkRouting.json</dd>
              <dt>Command Bar</dt>
              <dd>StorableCommandBarAdditionalRanking.json</dd>
            </>
          )}
        </dl>
        {regular && (
          <>
            <p className="preferences-hint">For Peek, Little Arc and Max settings, choose</p>
            <code>~/Library/Preferences/company.thebrowser.Browser.plist</code>
          </>
        )}
      </div>
      {regular && (
        <button className="history-choice" onClick={() => showHistory(true)}>
          <History size={16} />
          Import Browsing History…
          <i className="spacer" />
          <ChevronRight size={14} />
        </button>
      )}
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel <kbd>ESC</kbd>
        </button>
        <button autoFocus className="primary" onClick={() => void chooseImport(setup)}>
          <FolderOpen size={15} />
          Choose File…
        </button>
      </div>
    </Modal>
  )
}

function preview(body: string, regular: boolean): Plan | RoutePlan | Error {
  try {
    return parseImport(body, regular)
  } catch (e) {
    return e instanceof Error ? e : new Error('Unable to open this file.')
  }
}

function SpaceLabel({ source, index, label }: { source: ImportSpace; index: number; label: string }) {
  const count = useUI((s) => s.data.spaces.length)
  const paint = source.theme ?? themeList[(count + index) % themeList.length]
  return (
    <>
      <SpaceSwatch className="import-space" space={source} theme={paint} />
      <span className="import-name">
        <span className="truncate">{label}</span>
        {source.profile && <small className="truncate">{source.profile}</small>}
      </span>
    </>
  )
}

export function ImportPreview({ panel }: { panel: Extract<Panel, { kind: 'importPreview' }> }) {
  const regular = useUI((s) => s.options.mode === 'browser')
  const plan = useMemo(
    () => (panel.preferences || panel.choices || panel.archive ? null : preview(panel.text, regular)),
    [panel.text, panel.preferences, panel.choices, panel.archive, regular],
  )
  if (panel.archive)
    return (
      <ArchiveImport
        key={panel.archive.ticket}
        file={panel.file}
        preview={panel.archive}
        choose={() => void chooseImport(panel.setup)}
      />
    )
  if (panel.choices)
    return (
      <ChoiceImport
        key={panel.choices.ticket}
        file={panel.file}
        preview={panel.choices}
        choose={() => void chooseImport(panel.setup)}
      />
    )
  if (panel.preferences)
    return (
      <SettingsImport
        key={panel.preferences.ticket}
        file={panel.file}
        preview={panel.preferences}
        choose={() => void chooseImport(panel.setup)}
      />
    )
  if (!plan) return null
  if (!(plan instanceof Error) && plan.source === 'Arc routes')
    return <RouteImport file={panel.file} plan={plan} choose={() => void chooseImport(panel.setup)} />
  return <SpaceImport panel={panel} plan={plan} />
}

function SpaceImport({
  panel,
  plan,
}: {
  panel: Extract<Panel, { kind: 'importPreview' }>
  plan: Plan | Error
}) {
  const options = useMemo(
    () =>
      plan instanceof Error
        ? []
        : reviewNames(plan.spaces).map(({ entry, label }) => ({ ...counts(entry), label })),
    [plan],
  )
  const [selection, select] = useState(() =>
    options.flatMap(({ links }, i) =>
      links || (!(plan instanceof Error) && plan.source === 'Arc sidebar') ? [i] : [],
    ),
  )
  const [asFavorites, check] = useState(false)
  const s = useUI()
  const { profile } = current(s)
  const [profileId, setProfile] = useState(profile.id)
  if (plan instanceof Error)
    return (
      <Modal label="Import failed">
        <h2>Couldn’t import this file</h2>
        <p>{plan.message}</p>
        <div className="actions">
          <button className="secondary" onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" onClick={() => void chooseImport(panel.setup)}>
            Choose Another File…
          </button>
        </div>
      </Modal>
    )
  function apply() {
    if (plan instanceof Error || !selection.length) return
    let imported = 0
    let first: string | undefined
    organize('Import Tabs', (d) => {
      const result = importPlan(
        d.data,
        plan,
        profileId,
        [...selection].sort((a, b) => a - b),
        asFavorites,
      )
      first = result.inserted[0]
      imported = result.imported
      if (first && d.options.mode === 'browser') {
        d.data.lastSpaceId = first
        selectInWindow(d, null, first)
      }
      if (d.intro) {
        d.intro = false
        d.data.onboarded = true
      }
      hidePanel(d)
    })
    toast(
      'Imported ' +
        imported +
        ' tab' +
        (imported === 1 ? '' : 's') +
        ' into ' +
        selection.length +
        ' Space' +
        (selection.length === 1 ? '' : 's'),
    )
  }
  return (
    <Modal label="Import Preview" className="import">
      <FileText size={30} />
      <h2>Import Spaces and tabs</h2>
      <div className="row source-label">
        <b className="truncate">{panel.file}</b>
        <span>{plan.source}</span>
      </div>
      <div className="import-summary">
        {options.map(({ links, folders, splits, label }, i) => (
          <div key={i} className="import-summary-row">
            <CheckBox
              label={<SpaceLabel source={plan.spaces[i]} index={i} label={label} />}
              checked={selection.includes(i)}
              onChange={(checked) =>
                select(checked ? [...selection, i] : selection.filter((v) => v !== i))
              }
            />
            <small>
              {links} tab{links === 1 ? '' : 's'}
              {folders ? ' · ' + folders + ' folder' + (folders === 1 ? '' : 's') : ''}
              {splits ? ' · ' + splits + ' split' + (splits === 1 ? '' : 's') : ''}
            </small>
          </div>
        ))}
      </div>
      {plan.source === 'Arc sidebar' && (
        <p className="import-tip">
          Favorites are shared by Spaces in the same Profile.{' '}
          {plan.spaces.some((s) => s.profile) &&
            'Custom Profiles are created separately, without sign-ins or passwords.'}
        </p>
      )}
      {s.data.profiles.length > 1 && plan.spaces.some((s) => !s.profile) && (
        <label className="profile-row row">
          {plan.source === 'Arc sidebar' ? 'Map Default to' : 'Import into'}
          <i className="spacer" />
          <select value={profileId} onChange={(e) => setProfile(e.target.value)}>
            {reviewNames(s.data.profiles).map(({ entry: p, label }) => (
              <option key={p.id} value={p.id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {plan.source === 'Markdown' && plan.spaces.some((sp) => sp.favorites.length > 0) && (
        <div className="import-help">
          <p>
            Arc’s Markdown export groups Today tabs, pins, and Favorites together. These links will be
            pinned in their original Spaces.
          </p>
          <CheckBox
            checked={asFavorites}
            onChange={check}
            label="Use the first links as shared Favorites"
          />
        </div>
      )}
      {plan.unmatchedProfiles && (
        <p className="import-tip" role="status">
          Spaces with an unknown owner get separate recovered Profiles. Favorites without a clear owner
          are left out.
        </p>
      )}
      {plan.conflictingLocations && (
        <p className="import-tip" role="status">
          {locationWarning}
        </p>
      )}
      {plan.skipped > 0 && (
        <p className="import-tip">
          Skipped {plan.skipped} unsupported or invalid item{plan.skipped === 1 ? '' : 's'}.
        </p>
      )}
      <p className="import-tip">
        Your existing Spaces will stay in place. Sites load when you open their tabs.
      </p>
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        <button className="primary" disabled={!selection.length} onClick={apply}>
          Import <ArrowRight size={15} />
        </button>
      </div>
    </Modal>
  )
}
