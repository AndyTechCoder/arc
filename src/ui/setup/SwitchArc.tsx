import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  GitPullRequest,
  Folder,
  FolderOpen,
  KeyRound,
  LockKeyhole,
  MapPin,
  PanelsTopLeft,
  Puzzle,
  ShieldCheck,
  Star,
} from 'lucide-react'
import {
  countSwitch,
  switchCategories,
  type SwitchChoice,
  type SwitchPreview,
  type SwitchProgress,
  type SwitchProfile,
  type SwitchReport,
  type SwitchSpace,
} from '../../shared/arcSwitch'
import { themeList, themeValues } from '../../shared/themes'
import { CheckBox, Modal } from '../common/Controls'
import { SymbolMark } from '../common/SymbolMark'
import { openURL } from '../browser/navigation'
import { locate } from '../../shared/workspace'
import { dismiss, get, present, request, useUI } from '../store'
import { chooseCollection, saveCollection } from '../tools/importEasels'
import type { ImportedEasels } from '../../shared/easelArchive'
import { assignEasels } from '../../shared/documentLinks'

function quantity(n: number, singular: string, plural = singular + 's') {
  return n.toLocaleString() + ' ' + (n === 1 ? singular : plural)
}
function change<T>(values: T[], item: T) {
  return values.includes(item) ? values.filter((id) => id !== item) : [...values, item]
}
function Story({ complete = false }: { complete?: boolean }) {
  return (
    <div className={'switch-story' + (complete ? ' complete' : '')} aria-hidden>
      {[0, 1].map((n) => (
        <div key={n}>
          <b />
          <i />
          <i />
          <i />
          <span>
            <Star size={8} fill="currentColor" />
          </span>
          <span>
            <Folder size={8} fill="currentColor" />
          </span>
          <span />
        </div>
      ))}
      <b>
        {complete ? <Check size={19} strokeWidth={3} /> : <ArrowRight size={18} strokeWidth={2.6} />}
      </b>
    </div>
  )
}
function Notes({ items, summary = 'Review before switching' }: { items: string[]; summary?: string }) {
  if (!items.length) return null
  return (
    <details className="switch-notes">
      <summary>
        <ChevronRight size={13} />
        {summary} ({items.length})
      </summary>
      <ul>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </details>
  )
}
function Warning({ children }: { children: ReactNode }) {
  return children ? (
    <div className="switch-warning" role="alert">
      <CircleAlert size={15} />
      <span>{children}</span>
    </div>
  ) : null
}
function Swatch({ space, index }: { space: SwitchSpace; index: number }) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const theme = themeValues(space.theme ?? themeList[index % themeList.length], dark)
  const detail = [
    space.pins && quantity(space.pins, 'pin'),
    space.folders && quantity(space.folders, 'folder'),
    space.today && space.today + ' Today',
    space.splits && quantity(space.splits, 'split'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="switch-space">
      <i style={{ background: theme.style['--gradient'], color: theme.style['--ink'] }} aria-hidden>
        {space.icon ? <SymbolMark icon={space.icon} size={14} /> : Array.from(space.name)[0]}
      </i>
      <span className="truncate">{space.name}</span>
      <small>{detail || 'Empty Space'}</small>
    </div>
  )
}
function ProfileRow({
  p,
  selected,
  toggle,
}: {
  p: SwitchProfile
  selected: boolean
  toggle: () => void
}) {
  const info = [
    p.favorites && quantity(p.favorites, 'Favorite'),
    p.counts.history && quantity(p.counts.history, 'visit'),
    p.easels && quantity(p.easels, 'Easel'),
    p.notes && quantity(p.notes, 'Note'),
    p.counts.extensions && quantity(p.counts.extensions, 'extension'),
  ].filter(Boolean)
  return (
    <section className="switch-card">
      <CheckBox
        label={
          <>
            <strong className="truncate">{p.name}</strong>
            <small className="truncate">{p.directory}</small>
          </>
        }
        checked={selected}
        onChange={toggle}
      />
      <div className={'switch-spaces' + (!selected ? ' off' : '')}>
        {p.spaces.map((s, i) => (
          <Swatch space={s} index={i} key={i} />
        ))}
        {info.length > 0 && <small>{info.join(' · ')}</small>}
      </div>
      {p.previous && (
        <div className="switch-previous">Already imported. Selecting this creates a separate copy.</div>
      )}
    </section>
  )
}

function Options({
  preview,
  choice,
  update,
}: {
  preview: SwitchPreview
  choice: SwitchChoice
  update: (value: SwitchChoice) => void
}) {
  const selected = preview.profiles.filter((p) => choice.profiles.includes(p.id))
  const counts = countSwitch([preview.counts, ...selected.map((p) => p.counts)])
  const categories = switchCategories.filter(([id]) => counts[id])
  return (
    <>
      <p>
        Spaces, folders, Favorites, pins, splits and Today tabs come with each Profile. Choose what else
        to copy.
      </p>
      {categories.length > 0 && (
        <section className="switch-card switch-list">
          {categories.map(([id, title, body]) => (
            <CheckBox
              key={id}
              checked={choice.categories.includes(id)}
              onChange={() => update({ ...choice, categories: change(choice.categories, id) })}
              label={
                <>
                  <span>
                    <strong>{title}</strong>
                    <small>{body}</small>
                  </span>
                  <b>{counts[id]?.toLocaleString()}</b>
                </>
              }
            />
          ))}
        </section>
      )}
      {choice.categories.includes('preferences') && (
        <Notes items={preview.settings} summary="Arc preferences to apply" />
      )}
      {choice.categories.includes('shortcuts') && (
        <Notes items={preview.shortcuts} summary="Custom shortcuts to apply" />
      )}
      {preview.archiveGroups.length > 0 && choice.categories.includes('archive') && (
        <>
          <p className="switch-fine">Choose a Space for archived tabs without a matching Space.</p>
          {preview.archiveGroups.map((group, i) => (
            <label className="switch-select" key={group.index}>
              <span>
                {group.label} · {quantity(group.count, 'tab')}
              </span>
              <select
                aria-label={'Archive destination for ' + group.label}
                value={choice.archiveTargets?.[i] ?? ''}
                onChange={(e) => {
                  const archiveTargets = preview.archiveGroups.map((_, n) =>
                    n === i ? e.target.value || null : (choice.archiveTargets?.[n] ?? null),
                  )
                  update({ ...choice, archiveTargets })
                }}
              >
                <option value="">Leave out</option>
                {selected.map((p) => (
                  <optgroup label={p.name + ' · ' + p.directory} key={p.id}>
                    {p.spaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {p.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ))}
        </>
      )}
      <section className="switch-card switch-list">
        {preview.otherWindows > 0 && choice.categories.includes('layout') && (
          <CheckBox
            checked={!!choice.otherWindows}
            onChange={() => update({ ...choice, otherWindows: !choice.otherWindows })}
            label={
              <span>
                <strong>Restore other windows</strong>
                <small>
                  Recreate up to {quantity(preview.otherWindows, 'additional window')} with independent
                  sidebar widths, open folders and focused Spaces.
                </small>
              </span>
            }
          />
        )}
        <CheckBox
          checked={choice.reopen}
          onChange={() => update({ ...choice, reopen: !choice.reopen })}
          label={
            <span>
              <strong>Reopen active tabs</strong>
              <small>
                Load the selected page when you enter each Space. Leave this off to keep sites closed
                until you choose a tab.
              </small>
            </span>
          }
        />
      </section>
      <Notes items={preview.problems} />
      <p className="switch-fine">
        Extensions, passwords, addresses and Easels have an extra step. Sign in again on websites.
        Payment cards and active sessions stay in Arc.
      </p>
    </>
  )
}

interface EaselReview {
  selection: ImportedEasels
  suggestions: ReturnType<typeof assignEasels>
  targets: string[]
}
function Receipt({
  report,
  review,
  summary,
}: {
  report: SwitchReport
  review: (value: EaselReview) => void
  summary: string
}) {
  const [id, select] = useState(
    report.profiles.find((p) => p.spaceId === report.spaceId)?.id ?? report.profiles[0].id,
  )
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [notice, inform] = useState(summary)
  const [installed, mark] = useState<string[]>([])
  const [checking, check] = useState('')
  const [expanded, expand] = useState('')
  useEffect(() => {
    if (!expanded) return
    let active = true
    const refresh = async () => {
      try {
        const items = await request('extensions', { profileId: expanded, op: 'list' })
        if (active)
          mark((list) => [
            ...list.filter((k) => !k.startsWith(expanded)),
            ...items.filter((e) => !e.disabled).map((e) => expanded + e.id),
          ])
      } catch {}
    }
    void refresh()
    const off = window.arc.on('extensionsChanged', (profile) => {
      if (profile === expanded) void refresh()
    })
    return () => {
      active = false
      off()
    }
  }, [expanded])
  const p = report.profiles.find((p) => p.id === id)!
  const data = useUI((s) => s.data)
  async function follow(task: 'easels' | 'passwords' | 'addresses' | 'extension', extension = '') {
    if (busy) return
    working(true)
    warn('')
    inform('')
    check(extension)
    try {
      if (task === 'easels') {
        try {
          const selection = await chooseCollection(id)
          if (selection) {
            const suggestions = assignEasels(
              get().data,
              report.profiles.map((p) => p.id),
              selection.documents,
              id,
            )
            review({ selection, suggestions, targets: suggestions.map((v) => v.target) })
          }
        } catch (e) {
          warn(e instanceof Error ? e.message : 'Couldn’t read this Easels export.')
        }
      } else {
        const result = await request('switchArc', {
          op: task,
          ticket: report.id,
          profileId: id,
          id: extension,
        })
        if (result.stage === 'error') warn(result.message)
        if (result.stage === 'installed') {
          mark((list) => [...list, id + extension])
          inform(result.name + ' is installed.')
        }
      }
    } catch {
      warn('Couldn’t open this item. Try again in a regular browser window.')
    } finally {
      working(false)
      check('')
    }
  }
  return (
    <>
      <div className="switch-center">
        <Story complete />
        <h2>Your Spaces are ready</h2>
        <p>
          {[
            quantity(report.profiles.length, 'Profile'),
            quantity(
              report.profiles.reduce((n, r) => n + r.spaces, 0),
              'Space',
            ),
            quantity(
              report.profiles.reduce((n, r) => n + r.pages, 0),
              'page',
            ),
          ].join(' · ')}
        </p>
      </div>
      <details className="switch-notes">
        <summary>
          <ChevronRight size={13} />
          What was copied
        </summary>
        {report.profiles.map((r) => (
          <div key={r.id}>
            <strong>
              {r.name} · {r.directory}
            </strong>
            <br />
            {[
              quantity(r.spaces, 'Space'),
              quantity(r.pages, 'page'),
              quantity(r.folders, 'folder'),
              ...switchCategories.flatMap(([k, title]) =>
                r.counts[k] ? [title + ' (' + r.counts[k]?.toLocaleString() + ')'] : [],
              ),
            ].join(' · ')}
          </div>
        ))}
        {switchCategories.map(([k, title]) =>
          report.counts[k] && !report.profiles.some((x) => x.counts[k]) ? (
            <div key={k}>
              {title} ({report.counts[k]})
            </div>
          ) : null,
        )}
        <div>Before switching, Arc Rebuilt saved a sidebar backup. Find it in Help → Restore Data.</div>
      </details>
      <Notes summary="Things to check" items={report.skipped} />
      <label className="switch-select">
        <strong>Finish setting up</strong>
        <select
          aria-label="Destination Profile"
          disabled={busy}
          value={id}
          onChange={(e) => {
            select(e.target.value)
            inform('')
            warn('')
          }}
        >
          {report.profiles.map((r) => (
            <option value={r.id} key={r.id}>
              {r.name} · {r.directory}
            </option>
          ))}
        </select>
      </label>
      <section className="switch-card switch-follow">
        <button disabled={busy} onClick={() => follow('passwords')}>
          <KeyRound size={17} />
          <span>
            Import Passwords…<small>Use a CSV you exported for this Profile</small>
          </span>
          <ChevronRight size={14} />
        </button>
        <button disabled={busy} onClick={() => follow('addresses')}>
          <MapPin size={17} />
          <span>
            Import Addresses…<small>Choose the local address book in {p.directory} → Web Data</small>
          </span>
          <ChevronRight size={14} />
        </button>
        <button disabled={busy} onClick={() => follow('easels')}>
          <BookOpen size={17} />
          <span>
            Import Easels…<small>Choose the ZIP or JSON you saved from Arc</small>
          </span>
          <ChevronRight size={14} />
        </button>
        {p.liveFolders?.map((key) => {
          const folder = data.items[key]
          if (folder?.kind !== 'folder' || !folder.pendingGitHub) return null
          const spaceId = locate(data, key)?.spaceId
          const space = data.spaces.find((s) => s.profileId === p.id && s.id === spaceId)
          if (!space) return null
          return (
            <button
              key={key}
              disabled={busy}
              onClick={() => present({ kind: 'github', spaceId: space.id, id: key })}
            >
              <GitPullRequest size={17} />
              <span>
                <strong className="truncate">Reconnect {folder.name}…</strong>
                <small className="truncate">Review the public GitHub search for {space.name}</small>
              </span>
              <ChevronRight size={14} />
            </button>
          )
        })}
        {p.extensions.length > 0 && (
          <details key={p.id} onToggle={(e) => expand(e.currentTarget.open ? p.id : '')}>
            <summary>
              <Puzzle size={17} />
              <span>
                Extensions ({p.extensions.length})
                <small>Review access and reinstall from the Chrome Web Store</small>
              </span>
              <ChevronRight size={14} />
            </summary>
            <p className="switch-extension-info">
              Review requests a signed package from Google using the extension ID. Each extension needs
              your approval. Its data and sign-ins stay in Arc.
            </p>
            {p.extensions.map((e) => (
              <div key={e.id}>
                <span>
                  <strong className="truncate">{e.name}</strong>
                  <small>
                    {[
                      e.pinned && 'Pinned',
                      !e.enabled && 'Was disabled',
                      e.store ? e.version : 'Install manually',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {e.store && (
                  <button
                    title="Open in Chrome Web Store"
                    aria-label={'Store page for ' + e.name}
                    disabled={busy}
                    onClick={() => {
                      const target =
                        get().data.spaces.find((s) => s.id === p.spaceId && s.profileId === p.id) ??
                        get().data.spaces.find((s) => s.profileId === p.id)
                      if (!target) return warn('This Profile has no Spaces.')
                      dismiss()
                      openURL('https://chromewebstore.google.com/detail/' + e.id, {
                        destination: { spaceId: target.id, zone: 'today' },
                      })
                    }}
                  >
                    <ExternalLink size={14} />
                  </button>
                )}
                {installed.includes(id + e.id) ? (
                  <BadgeCheck aria-label="Installed" size={18} />
                ) : (
                  e.store && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => follow('extension', e.id)}
                    >
                      {checking === e.id ? 'Checking…' : 'Review…'}
                    </button>
                  )
                )}
              </div>
            ))}
          </details>
        )}
      </section>
      <Warning>{error}</Warning>
      {notice && <p role="status">{notice}</p>}
      <p className="switch-fine">
        Sign in again on websites. You can return to this list from Switch from Arc → View last switch.
      </p>
    </>
  )
}

type Step = 'easels' | 'welcome' | 'scanning' | 'profiles' | 'options' | 'copying' | 'done'
export function SwitchArc() {
  const [step, show] = useState<Step>('welcome')
  const [progress, track] = useState<SwitchProgress>()
  const [preview, review] = useState<SwitchPreview>()
  const [choice, update] = useState<SwitchChoice>()
  const [report, finish] = useState<SwitchReport>()
  const [reports, listReports] = useState<SwitchReport[]>([])
  const [boards, setBoards] = useState<EaselReview>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  function closeBoards() {
    setBoards(undefined)
    warn('')
    show('done')
  }
  async function saveBoards() {
    if (!boards || saving) return
    setSaving(true)
    warn('')
    try {
      const result = await saveCollection(boards.selection, boards.targets, true)
      setMessage(result)
      closeBoards()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Couldn’t save your Easels.')
    } finally {
      setSaving(false)
    }
  }
  const [error, warn] = useState('')
  const pending = useRef<string>(undefined)
  const mounted = useRef(true)
  const body = useRef<HTMLDivElement>(null)
  const busy = step === 'scanning' || step === 'copying'
  function release() {
    const ticket = pending.current
    pending.current = undefined
    if (ticket) void request('switchArc', { op: 'cancel', ticket }).catch(() => {})
  }
  useEffect(() => {
    mounted.current = true
    let active = true
    void request('switchArc', { op: 'report' })
      .then((result) => {
        if (active && result.stage === 'done') {
          finish((current) => current ?? result.report)
          listReports((current) => (current.length ? current : (result.reports ?? [result.report])))
        }
      })
      .catch(() => {})
    const off = window.arc.on('switchProgress', (p) => {
      if (p.ticket === pending.current) track(p)
    })
    return () => {
      active = false
      mounted.current = false
      release()
      off()
    }
  }, [])
  useEffect(() => {
    body.current?.scrollTo(0, 0)
    body.current?.focus({ preventScroll: true })
  }, [step])
  function back(message = '') {
    release()
    track(undefined)
    review(undefined)
    update(undefined)
    show('welcome')
    warn(message)
  }
  async function choose() {
    warn('')
    track(undefined)
    show('scanning')
    try {
      const first = await request('switchArc', { op: 'choose' })
      if (first.stage !== 'chosen') return back(first.stage === 'error' ? first.message : '')
      pending.current = first.ticket
      if (!mounted.current) return release()
      const result = await request('switchArc', { op: 'inspect', ticket: first.ticket })
      if (result.stage !== 'review') return back(result.stage === 'error' ? result.message : '')
      const plan = result.preview
      review(plan)
      update({
        ticket: plan.ticket,
        profiles: plan.profiles.filter((p) => !p.previous).map((p) => p.id),
        categories: plan.defaults,
        reopen: false,
        archiveTargets: plan.archiveGroups.map(() =>
          plan.profiles.length === 1 && !plan.profiles[0].previous
            ? plan.profiles[0].spaces[0].id
            : null,
        ),
      })
      show('profiles')
    } catch {
      back('Couldn’t read this folder. Quit Arc and try again.')
    }
  }
  async function apply() {
    if (!choice || !choice.profiles.length || busy) return
    track(undefined)
    show('copying')
    try {
      const result = await request('switchArc', { op: 'apply', choice })
      if (result.stage !== 'done') return back(result.stage === 'error' ? result.message : '')
      pending.current = undefined
      finish(result.report)
      listReports((items) => [result.report, ...items.filter((r) => r.id !== result.report.id)])
      show('done')
    } catch {
      back('The switch was interrupted. Check your sidebar before trying again.')
    }
  }
  function close() {
    if (saving) return
    release()
    dismiss()
  }
  return (
    <Modal label="Switch from Arc" className={'arc-switch switch-' + step} close={close}>
      <div className="switch-body" ref={body} tabIndex={-1} key={step}>
        {step === 'welcome' && (
          <>
            <div className="switch-center">
              <Story />
              <h2>Switch from Arc</h2>
              <p>
                Bring your Spaces, tabs and browsing history to Arc Rebuilt. Your original stays in
                place.
              </p>
            </div>
            <div className="switch-guide">
              <PanelsTopLeft size={17} />
              <span>
                Quit Arc with <kbd>⌘Q</kbd>
                <small>Keep it closed until the switch is complete.</small>
              </span>
              <FolderOpen size={17} />
              <span>
                Choose your Arc folder or a backup<code>~/Library/Application Support/Arc</code>
              </span>
              <ShieldCheck size={17} />
              <span>
                Review a local copy before switching
                <small>Nothing is uploaded. You’ll sign in to sites again.</small>
              </span>
            </div>
            <Warning>{error}</Warning>
          </>
        )}
        {busy && (
          <div className="switch-center" role="status">
            <Story />
            <h2>{step === 'scanning' ? 'Reading Arc…' : 'Bringing your Spaces over…'}</h2>
            <p>
              {progress?.label ??
                (step === 'scanning'
                  ? 'Choose your Arc folder to continue.'
                  : 'Preparing a local copy…')}
            </p>
            <progress
              max={progress?.total || 1}
              value={progress?.total ? Math.min(progress.step, progress.total) : undefined}
            />
          </div>
        )}
        {step === 'profiles' && preview && choice && (
          <>
            <h2>Choose your Profiles</h2>
            <p>
              Each Profile gets its own browsing data. Spaces that shared a Profile will stay together.
              {!preview.setup ? ' Your existing Spaces will stay in place.' : ''}
            </p>
            {preview.profiles.map((p) => (
              <ProfileRow
                p={p}
                key={p.id}
                selected={choice.profiles.includes(p.id)}
                toggle={() => {
                  const profiles = change(choice.profiles, p.id)
                  const available = new Set(
                    preview.profiles
                      .filter((p) => profiles.includes(p.id))
                      .flatMap((p) => p.spaces.map((s) => s.id)),
                  )
                  update({
                    ...choice,
                    profiles,
                    archiveTargets: choice.archiveTargets?.map((target) =>
                      target && available.has(target) ? target : null,
                    ),
                  })
                }}
              />
            ))}
            <Notes items={preview.problems} />
          </>
        )}
        {step === 'options' && choice && preview && (
          <>
            <h2>Choose what comes over</h2>
            <Options preview={preview} choice={choice} update={update} />
          </>
        )}
        {step === 'done' && report && reports.length > 1 && (
          <label className="switch-select switch-receipt">
            <span>Saved switches</span>
            <select
              value={report.id}
              onChange={(event) => {
                setMessage('')
                finish(reports.find((r) => r.id === event.target.value))
              }}
            >
              {reports.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.when).toLocaleString()} · {r.profiles.map((p) => p.name).join(', ')}
                </option>
              ))}
            </select>
          </label>
        )}
        {step === 'done' && report && (
          <Receipt
            key={report.id}
            report={report}
            summary={message}
            review={(value) => {
              setBoards(value)
              setMessage('')
              warn('')
              show('easels')
            }}
          />
        )}
        {step === 'easels' && boards && report && (
          <>
            <h2>Choose where to save your Easels</h2>
            <p>
              Check the destination for each board. A matching ID or a unique title can reconnect a link
              in your sidebar.
            </p>
            {boards.selection.documents.map((doc, i) => {
              const hint = boards.suggestions[i]
              const description = hint.repeated
                ? 'Previously imported'
                : hint.ambiguous
                  ? 'More than one match'
                  : hint.match
                    ? hint.byTitle
                      ? 'Matching title'
                      : 'Matching ID'
                    : 'No matching link'
              return (
                <label className="switch-select switch-easel" key={doc.id}>
                  <span className="truncate">
                    {doc.title}
                    <small>
                      {description} · {quantity(doc.objects.length, 'object')}
                    </small>
                  </span>
                  <select
                    disabled={saving}
                    aria-label={'Profile for ' + doc.title}
                    value={boards.targets[i]}
                    onChange={(e) => {
                      const targets = [...boards.targets]
                      targets[i] = e.target.value
                      setBoards({ ...boards, targets })
                    }}
                  >
                    <option value="">Leave out</option>
                    {report.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.directory}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
            <Warning>{error}</Warning>
            <p className="switch-fine">
              Unmatched boards go to the Library. Open a sidebar link to reconnect it manually. Shared
              boards and live captures are saved as local copies.
            </p>
          </>
        )}
      </div>
      <footer>
        {step === 'welcome' && report && (
          <button className="switch-link" onClick={() => show('done')}>
            View last switch
          </button>
        )}
        {step === 'profiles' && choice && (
          <small>{quantity(choice.profiles.length, 'Profile')} selected</small>
        )}
        {step === 'options' && (
          <small>
            <LockKeyhole size={12} /> Local copy
          </small>
        )}
        <i className="spacer" />
        {step === 'easels' ? (
          <>
            <button className="secondary" disabled={saving} onClick={closeBoards}>
              Back
            </button>
            <button
              className="primary"
              disabled={saving || !boards?.targets.some(Boolean)}
              onClick={saveBoards}
            >
              {saving
                ? 'Saving…'
                : 'Import ' + quantity(boards?.targets.filter(Boolean).length ?? 0, 'Easel')}
            </button>
          </>
        ) : step === 'done' ? (
          <button className="primary" onClick={close}>
            Done
          </button>
        ) : (
          <>
            <button
              className="secondary"
              disabled={busy && progress?.stage === 'finishing'}
              onClick={() =>
                step === 'options' ? show('profiles') : step === 'profiles' ? back() : close()
              }
            >
              {['profiles', 'options'].includes(step) ? 'Back' : 'Cancel'}
            </button>
            {step === 'welcome' && (
              <button className="primary" onClick={choose}>
                Choose Arc Folder…
              </button>
            )}
            {step === 'profiles' && (
              <button
                className="primary"
                disabled={!choice?.profiles.length}
                onClick={() => show('options')}
              >
                Continue
              </button>
            )}
            {step === 'options' && (
              <button className="primary" onClick={apply}>
                Start Switch
              </button>
            )}
          </>
        )}
      </footer>
    </Modal>
  )
}
