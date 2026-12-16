import { useMemo, useState } from 'react'
import { ArrowRight, FileText, FolderInput, FolderOpen } from 'lucide-react'
import {
  counts,
  exportBookmarks,
  exportMarkdown,
  importPlan,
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

async function choose(setup?: boolean) {
  try {
    const selected = await request('import', undefined)
    if (selected) present({ kind: 'importPreview', file: selected.name, text: selected.text, setup })
  } catch (e) {
    notifyError(e)
  }
}

export function ImportStart({ setup }: { setup?: boolean }) {
  return (
    <Modal label="Import" className="import">
      <FolderInput size={34} />
      <h2>Bring your tabs to Arc</h2>
      <p>
        Choose an Arc Data Export.md file or a bookmarks file from another browser. You can review your
        Spaces before you import.
      </p>
      <div className="import-help">
        <h4>Coming from Arc on Mac?</h4>
        <p>
          For titles, folders, Favorites, and splits, choose <b>StorableSidebar.json</b> in Arc’s
          Application Support folder. In the file picker, press ⇧⌘G and enter the path below.
        </p>
        <code>~/Library/Application Support/Arc/</code>
      </div>
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel <kbd>ESC</kbd>
        </button>
        <button autoFocus className="primary" onClick={() => void choose(setup)}>
          <FolderOpen size={15} />
          Choose File…
        </button>
      </div>
    </Modal>
  )
}

function preview(body: string): Plan | Error {
  try {
    return parseImport(body)
  } catch (e) {
    return e instanceof Error ? e : new Error('Unable to open this file.')
  }
}

export function ImportPreview({ panel }: { panel: Extract<Panel, { kind: 'importPreview' }> }) {
  const plan = useMemo(() => preview(panel.text), [panel.text])
  const options = useMemo(() => (plan instanceof Error ? [] : plan.spaces.map(counts)), [plan])
  const [selection, select] = useState(() => options.flatMap(({ links }, i) => (links ? [i] : [])))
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
          <button className="primary" onClick={() => void choose(panel.setup)}>
            Choose Another File…
          </button>
        </div>
      </Modal>
    )
  function apply() {
    if (plan instanceof Error || !selection.length) return
    let imported = 0
    let first: string | undefined
    organize((d) => {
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
        {options.map(({ links, folders, splits }, i) => (
          <div key={i} className="import-summary-row">
            <CheckBox
              label={(plan.spaces[i].icon + ' ' + plan.spaces[i].name).trim()}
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
      {s.data.profiles.length > 1 && (
        <label className="profile-row row">
          Import into
          <i className="spacer" />
          <select value={profileId} onChange={(e) => setProfile(e.target.value)}>
            {s.data.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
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
