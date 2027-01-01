import { ReviewFind } from './ReviewFind'
import { SwitchBoards, useSwitchBoards } from './SwitchBoards'
import { SwitchNoteExport, useSwitchNotes } from './SwitchNoteExport'
import { switchFind } from './switchFind'
import { pageFormatTitle } from '../../shared/pageFormats'
import { rtcPolicyLabels } from '../../shared/rtcPolicy'
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  FileText,
  GitPullRequest,
  Folder,
  FolderOpen,
  KeyRound,
  LockKeyhole,
  MapPin,
  Notebook,
  PanelsTopLeft,
  Pencil,
  Undo2,
  ShieldCheck,
  SpellCheck,
  Star,
} from 'lucide-react'
import {
  countSwitch,
  cleanCopyName,
  switchCopyName,
  boostDestination,
  draftCategories,
  type DraftCategory,
  captureDestination,
  availableCounts,
  assignedSpaces,
  matchedProfiles,
  switchCategories,
  type DocumentFilePreview,
  type DownloadCheck,
  type DownloadReview,
  type NotePreview,
  type SwitchChoice,
  type SwitchPreview,
  type SwitchVersionAction,
  type SwitchProgress,
  type SwitchProfile,
  type SwitchReport,
  type SwitchSpace,
} from '../../shared/arcSwitch'
import { drawCutout, cutoutColors } from '../settings/cardPatterns'
import { membership } from '../../shared/membership'
import type { SwitchedCard } from '../../shared/cardDesign'
import { ReviewArchive } from './ReviewArchive'
import { reviewNames } from '../../shared/reviewNames'
import { ReviewPins } from './ReviewPins'
import { ReviewBoosts } from './ReviewBoosts'
import { SwitchVersions } from './SwitchVersions'
import { ReviewNotes } from './ReviewNotes'
import type { ReviewedNotes } from '../../shared/switchNotes'
import { ReviewDocumentFiles, type ReviewedDocuments } from './ReviewDocumentFiles'
import { ReviewDownloads, reviewFiles, type ReviewedFiles } from './ReviewDownloads'
import { themeList } from '../../shared/themes'
import { ProfileAvatar } from '../common/ProfileAvatar'
import { CheckBox, Modal } from '../common/Controls'
import type { WordPreview } from '../../shared/spelling'
import {
  releaseWords,
  saveWords,
  WordReview,
  wordAction,
  wordSummary,
  type WordSelection,
} from '../common/WordReview'
import { switchChanges } from '../../shared/arcPreferences'
import { canBindLittle, littleShortcut, shortcutText } from '../../shared/commands'
import { useSettingLabels } from './SettingsImport'
import { SpaceSwatch } from '../spaces/SpaceSwatch'
import { BlockListInvitation, ReviewBlockLists } from './ReviewBlocking'
import { ReviewSearches } from './ReviewSearches'
import { ContentRules, LittleSites, SiteChoices } from './SiteChoices'
import { DNSInvitation, ReviewDNS } from './ReviewDNS'
import { GraphicsInvitation, ReviewGraphics } from './ReviewGraphics'
import { CookieInvitation, ReviewCookies } from './ReviewCookies'
import { ReviewSites } from './ReviewSites'
import { ReviewExtensions } from './ReviewExtensions'
import { archivePeriod, locate } from '../../shared/workspace'
import { focusSpace } from '../browser/navigation'
import { showArticles } from '../browser/articles'
import { dismiss, get, isMac, present, request, useUI, type Panel } from '../store'
import { chooseCollection, saveCollection } from '../tools/importEasels'
import type { ImportedEasels } from '../../shared/easelArchive'
import { mediaTimeLabel } from '../../shared/localFile'
import { assignEasels, remainingDocuments } from '../../shared/documentLinks'
import { chooseLinkedDocument, DocumentChoiceError } from './Reconnect'

function archiveSetting(hours: number) {
  return hours
    ? 'Auto-archive Today tabs after ' + archivePeriod(hours)
    : 'Never auto-archive Today tabs'
}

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
// Opening a disclosure near the edge can leave its first item under the
// footer or push the checkbox above the viewport. Keep the two together,
// with the first entries visible when the list is taller than the dialog.
function revealNotes(list: HTMLDetailsElement, paging = false) {
  const panel = list.closest('.switch-body')
  if (!list.open || !panel) return
  const previous = list.previousElementSibling
  const header = previous?.matches('.checkbox, .switch-select') ? previous : list
  const bounds = panel.getBoundingClientRect()
  const above = header.getBoundingClientRect().top - bounds.top - 10
  const below = list.getBoundingClientRect().bottom - bounds.bottom + 10
  const top = Math.min(above, Math.max(0, below))
  // Page replacement changes the list height twice. Finish positioning
  // before the next row can be clicked, interrupting a smooth scroll.
  if (paging) {
    panel.scrollTo({ top: panel.scrollTop + top, behavior: 'instant' })
    return
  }
  if (Math.abs(top) < 1) return
  const smooth =
    get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
  panel.scrollBy({ top, behavior: smooth ? 'smooth' : 'instant' })
}

function Notes({ items, summary = 'Review before switching' }: { items: string[]; summary?: string }) {
  if (!items.length) return null
  return (
    <details className="switch-notes" onToggle={(e) => revealNotes(e.currentTarget)}>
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
function Swatch({
  space,
  label,
  index,
  appearance,
}: {
  space: SwitchSpace
  label: string
  index: number
  appearance?: SwitchPreview['appearance']
}) {
  const theme = space.theme ?? themeList[index % themeList.length]
  const detail = [
    space.pins && quantity(space.pins, 'pin'),
    space.folders && quantity(space.folders, 'folder'),
    space.today && space.today + ' Today',
    space.splits && quantity(space.splits, 'split'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <span className="switch-space">
      <SpaceSwatch className="switch-swatch" space={space} theme={theme} appearance={appearance} />
      <span className="truncate" title={label}>
        {label}
      </span>
      <small>{detail || 'Empty Space'}</small>
    </span>
  )
}
function MembershipPreview({ card }: { card: SwitchedCard }) {
  const art = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = art.current!.getContext('2d')
    if (!c) return
    c.reset()
    drawCutout(c, card.design)
  }, [card])
  return (
    <small className="switch-member">
      <canvas aria-hidden ref={art} width={208} height={192} />
      <span>
        {card.design.shape} · {cutoutColors[card.design.palette - 1][0]}
        {card.title && (
          <>
            {' '}
            · <bdi>{card.title}</bdi>
          </>
        )}
      </span>
    </small>
  )
}
function duplicateCopies(preview: SwitchPreview, choice: SwitchChoice, existing: { name: string }[]) {
  const key = (name: string) => name.trim().normalize().toLowerCase()
  const names = new Set(preview.setup ? [] : existing.map((p) => key(p.name)))
  for (const space of preview.recoverable ?? [])
    if (choice.recover?.includes(space.id)) names.add(key('Recovered · ' + space.name))
  const repeated = new Set<string>()
  for (const p of preview.profiles) {
    if (!choice.profiles.includes(p.id)) continue
    const name = key(switchCopyName(p, choice))
    if (names.has(name)) repeated.add(name)
    names.add(name)
  }
  return (p: SwitchProfile) => repeated.has(key(switchCopyName(p, choice)))
}

function ProfileRow({
  p,
  appearance,
  selected,
  toggle,
  duplicate,
  previousName,
  copyName,
  rename,
}: {
  p: SwitchProfile
  appearance?: SwitchPreview['appearance']
  selected: boolean
  toggle: () => void
  duplicate: boolean
  previousName?: string
  copyName?: string
  rename: (name?: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const editing = copyName !== undefined
  const label = p.name + ' · ' + p.directory
  function reset() {
    rename()
    button.current?.focus()
  }
  const info = [
    p.favorites && quantity(p.favorites, 'Favorite'),
    p.counts.history && quantity(p.counts.history, 'visit'),
    p.easels && quantity(p.easels, 'Easel'),
    p.notes && quantity(p.notes, 'Note'),
    p.localFiles && quantity(p.localFiles, 'file link'),
    p.counts.extensions && quantity(p.counts.extensions, 'extension'),
  ].filter(Boolean)
  return (
    <section className="switch-card switch-profile-row">
      <CheckBox
        label={
          <>
            <ProfileAvatar profile={p} size={26} />
            <strong className="truncate">{p.name}</strong>
            <small className="truncate">{p.directory}</small>
          </>
        }
        checked={selected}
        onChange={toggle}
      />
      {selected && (
        <button
          type="button"
          ref={button}
          className="icon-btn switch-rename"
          aria-label={(editing ? 'Use original name for ' : 'Rename copy of ') + label}
          data-tip={editing ? 'Use Original Name' : 'Rename Copy'}
          onClick={() => {
            if (editing) return reset()
            if (!duplicate) rename(p.name.length <= 64 ? cleanCopyName(p.name) : '')
            requestAnimationFrame(() => {
              input.current?.focus()
              input.current?.select()
            })
          }}
        >
          {editing ? <Undo2 size={14} /> : <Pencil size={13} />}
        </button>
      )}
      <div className={'switch-spaces' + (!selected ? ' off' : '')}>
        {selected && (editing || duplicate) && (
          <div className="switch-copy-name">
            <label>
              <span>Copy as</span>
              <input
                ref={input}
                className="field"
                aria-label={'Name for copy of ' + label}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                placeholder={p.name}
                value={copyName ?? ''}
                onChange={(e) => rename(cleanCopyName(e.target.value))}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.defaultPrevented) return
                  if (e.key === 'Escape' || e.key === 'Enter') {
                    e.preventDefault()
                    e.stopPropagation()
                    if (e.key === 'Escape') reset()
                    else button.current?.focus()
                  }
                }}
              />
            </label>
            {duplicate && (
              <small role="status">Another Profile has this name. They’ll stay separate.</small>
            )}
          </div>
        )}
        {reviewNames(p.spaces).map(({ entry: s, label }, i) => (
          <Swatch space={s} label={label} index={i} key={s.id} appearance={appearance} />
        ))}
        {info.length > 0 && <small>{info.join(' · ')}</small>}
      </div>
      {p.previousProfileId && (
        <div className="switch-previous">
          A previous switch included this name and folder.
          {previousName && previousName !== p.name && (
            <>
              {' '}
              The copy is called <bdi>{previousName}</bdi>.
            </>
          )}{' '}
          Select this Profile to create another copy.
        </div>
      )}
    </section>
  )
}

function LittleKeyReview({
  preview,
  choice,
  update,
}: {
  preview: SwitchPreview
  choice: SwitchChoice
  update: (value: SwitchChoice) => void
}) {
  const settings = useUI((s) => s.data.settings)
  const global = choice.optional?.includes('globalLittle')
    ? preview.optional?.values.globalLittle
    : settings.globalLittle
  const proposed = preview.littleKey
  if (!global || proposed === undefined || !choice.categories.includes('shortcuts')) return null
  const old = littleShortcut(settings.shortcuts, isMac())
  if (proposed === old) return null
  const eligible = canBindLittle(proposed, true) && canBindLittle(proposed, isMac())
  const name = shortcutText(proposed, isMac())
  const offer = choice.optional?.includes('globalLittle')
    ? 'Use Arc’s saved shortcut'
    : 'Use ' + name + ' for Little Arc in any app'
  const help = proposed
    ? 'This shortcut can’t be used in other apps. Change it in Settings → Shortcuts.'
    : 'Arc left the shortcut unassigned. Turn off global access in Settings → Links to remove it.'
  return (
    <CheckBox
      checked={eligible && choice.rebindLittle === proposed}
      disabled={!eligible}
      onChange={(on) => update({ ...choice, rebindLittle: on ? proposed : undefined })}
      label={
        <span>
          <strong>{eligible ? offer : 'Keep the Little Arc shortcut'}</strong>
          <small>
            {eligible
              ? old
                ? 'Replaces ' + shortcutText(old, isMac()) + ' with ' + name + ' if available.'
                : 'Applies only if the new shortcut is available.'
              : help}
          </small>
        </span>
      }
    />
  )
}

function AdditionalSettings({
  optional,
  littleReview,
  choice,
  update,
}: {
  optional: NonNullable<SwitchPreview['optional']>
  littleReview: ReactNode
  choice: SwitchChoice
  update: (choice: SwitchChoice) => void
}) {
  const current = useUI((s) => s.data.settings)
  const labels = useSettingLabels(optional, choice.rebindLittle)
  const changes = switchChanges(current, optional.values)
  if (!changes.length) return null
  return (
    <>
      <p className="switch-fine">These settings apply across Profiles. Choose each change you want.</p>
      <section aria-label="Additional Arc settings" className="switch-card switch-list">
        {changes.map((key) => {
          const [name, help] = labels[key]
          const on = optional.values[key]
          return (
            <Fragment key={key}>
              <CheckBox
                disabled={key === 'globalLittle' && on && !littleShortcut(current.shortcuts, isMac())}
                checked={choice.optional?.includes(key) ?? false}
                onChange={() =>
                  update({
                    ...choice,
                    optional: change(choice.optional ?? [], key),
                    ...(key === 'globalLittle' && { rebindLittle: undefined }),
                  })
                }
                label={
                  <>
                    <span>
                      <strong>{name}</strong>
                      {help && <small>{help}</small>}
                    </span>
                    <b>{on ? 'On in Arc' : 'Off in Arc'}</b>
                  </>
                }
              />
              {key === 'globalLittle' && choice.optional?.includes(key) && littleReview}
            </Fragment>
          )
        })}
      </section>
    </>
  )
}

function Options({
  preview,
  choice,
  update,
  board,
  noteExport,
}: {
  board: ReturnType<typeof useSwitchBoards>
  noteExport: ReturnType<typeof useSwitchNotes>
  preview: SwitchPreview
  choice: SwitchChoice
  update: (value: SwitchChoice) => void
}) {
  const selected = preview.profiles
    .filter((p) => choice.profiles.includes(p.id))
    .map((p) => ({ ...p, name: switchCopyName(p, choice), spaces: assignedSpaces(preview, choice, p) }))
  const littleReview = <LittleKeyReview preview={preview} choice={choice} update={update} />
  const sync = preview.syncEnabled && (
    <section className="switch-card switch-list">
      <CheckBox
        checked={!!choice.keepSync}
        onChange={() => update({ ...choice, keepSync: !choice.keepSync })}
        label={
          <span>
            <strong>Keep syncing my sidebar</strong>
            <small>
              {choice.keepSync
                ? 'Your new Spaces, folders and web tabs can reach other devices through your connected folder.'
                : 'Sync will pause on this Mac when the switch is saved. Resume it in Settings → Account after checking the copy.'}
            </small>
          </span>
        }
      />
    </section>
  )
  const recovering = reviewNames(preview.recoverable ?? []).filter(({ entry }) =>
    choice.recover?.includes(entry.id),
  )
  const recovery = recovering.length > 0 && (
    <section className="switch-card switch-recovery">
      <strong>Recovered Spaces</strong>
      {recovering.map(({ entry: space, label }, i) => (
        <Swatch
          space={space}
          label={label}
          key={space.id}
          index={i}
          appearance={
            selected.length && choice.categories.includes('preferences') ? preview.appearance : undefined
          }
        />
      ))}
      <small>
        Each Space gets its own fresh Profile. Its web pages stay closed until you select a tab. No
        history, Favorites, extensions or site permissions are linked to these Spaces.
      </small>
    </section>
  )
  if (!selected.length)
    return (
      <>
        <p>
          Only the selected Spaces and their web links will be copied. Your existing search and
          appearance settings will stay the same.
        </p>
        {recovery}
        {sync}
        <Notes items={preview.problems} />
      </>
    )
  const counts = countSwitch([
    preview.counts,
    ...selected.map((p) => availableCounts(p, choice.categories, choice.bookmarkBackups)),
  ])
  // Keep the category available even if all of its groups are set to
  // Leave out. Show how many items the current choices actually include.
  const assigned: typeof counts = {}
  const sharedDesigns = choice.categories.includes('boosts') ? preview.counts.boosts : undefined
  const sharedDrafts = draftCategories.some(
    (category) => choice.categories.includes(category) && preview.counts[category],
  )
  const destination = boostDestination(selected, choice)
  const target = selected.find((p) => p.id === destination)
  const draftGroups = (category: DraftCategory) =>
    [
      ...selected.map((p) => ({ profileId: p.id, name: p.name, total: p.counts[category] ?? 0 })),
      {
        profileId: '',
        name: 'Shared Boosts → ' + (target?.name ?? ''),
        total: preview.counts[category] ?? 0,
      },
    ].filter((g) => g.total)
  for (const category of draftCategories)
    if (choice.categories.includes(category))
      assigned[category] = draftGroups(category).reduce(
        (count, g) => count + (choice[category]?.[g.profileId]?.length ?? 0),
        0,
      )
  const backups = selected.filter((profile) => profile.bookmarkBackup)
  if (backups.length) {
    if (choice.categories.includes('bookmarks')) assigned.bookmarks = counts.bookmarks ?? 0
    counts.bookmarks = selected.reduce((sum, p) => sum + (p.counts.bookmarks ?? 0), 0)
  }
  const pins = selected.filter((p) => p.pinVisits && choice.categories.includes('history'))
  if (pins.length) {
    const matched = counts.navigation ?? 0
    counts.navigation = matched + pins.reduce((n, p) => n + (p.pinVisits ?? 0), 0)
    if (choice.categories.includes('navigation'))
      assigned.navigation =
        matched + pins.reduce((n, p) => n + (choice.resumePins?.[p.id]?.length ?? 0), 0)
  }
  if (choice.categories.includes('archive') && preview.archiveGroups.length) {
    let count = counts.archive ?? 0
    for (const [i, group] of preview.archiveGroups.entries()) {
      if (!choice.archiveTargets?.[i]) count -= group.count
      else if (group.icons) counts.icons = (counts.icons ?? 0) + group.icons
    }
    assigned.archive = count
  }
  if (choice.categories.includes('media') && preview.counts.media) {
    const omitted = captureDestination(preview, choice) ? 0 : preview.counts.media
    assigned.media = (counts.media ?? 0) - omitted
  }
  const archiveChoices = reviewNames(selected, (p) => p.directory).map(({ entry, label }) => ({
    profile: entry,
    label,
    spaces: reviewNames(entry.spaces),
  }))
  const categories = switchCategories.filter(
    ([id]) =>
      counts[id] &&
      ((id !== 'extensionKeys' && id !== 'globalKeyHints') || choice.categories.includes('extensions')),
  )
  return (
    <>
      <p>
        Spaces, folders, Favorites, pins, splits and Today tabs come with each Profile. Choose what else
        to copy.
      </p>
      {sync}
      {recovery}
      <SwitchBoards board={board} choice={choice} preview={preview} waiting={!!noteExport.status} />
      <SwitchNoteExport notes={noteExport} choice={choice} preview={preview} waiting={!!board.status} />
      {categories.length > 0 && (
        <section className="switch-card switch-list">
          {categories.map(([id, title, body]) => (
            <Fragment key={id}>
              <CheckBox
                checked={choice.categories.includes(id)}
                onChange={() =>
                  update({
                    ...choice,
                    categories: change(choice.categories, id),
                    ...(id === 'profile'
                      ? { defaultSearchProfiles: [], preloadProfiles: [], pausedSearches: [] }
                      : {}),
                    ...(id === 'bookmarks' && { bookmarkBackups: undefined }),
                    ...(id === 'shortcuts' && { rebindLittle: undefined }),
                    ...((id === 'boostScripts' || id === 'boostCSS') && { [id]: undefined }),
                    ...((id === 'navigation' || id === 'history') && { resumePins: undefined }),
                  })
                }
                label={
                  <>
                    <span>
                      <strong>
                        {title}
                        {id === 'cardDate' && preview.cardDate && (
                          <>
                            {' '}
                            ·{' '}
                            <time dateTime={preview.cardDate}>
                              {membership(preview.cardDate).joined}
                            </time>
                          </>
                        )}
                      </strong>
                      <small>{body}</small>
                      {id === 'blankWindows' && (
                        <small>
                          {selected
                            .filter((p) => p.blankTabs)
                            .map((p) => p.name + ' · ' + quantity(p.blankTabs!, 'tab'))
                            .join('  /  ')}
                        </small>
                      )}
                      {id === 'layout' && preview.windowBackup && (
                        <small>Layout from {preview.windowBackup.date}</small>
                      )}
                      {id === 'jsonFormatter' && (
                        <small>
                          {selected
                            .flatMap((p) =>
                              p.jsonFormatter
                                ? [
                                    p.name +
                                      ' · ' +
                                      p.directory +
                                      ' · ' +
                                      { dark: 'Dark', light: 'Light', off: 'Off', device: 'Device' }[
                                        p.jsonFormatter
                                      ],
                                  ]
                                : [],
                            )
                            .join('  /  ')}
                        </small>
                      )}
                      {(id === 'pinNewExtensions' || id === 'extensionDeveloperMode') && (
                        <small>
                          {selected
                            .filter((p) => p.counts[id])
                            .map((p) => p.name + ' · ' + p.directory)
                            .join('  /  ')}
                        </small>
                      )}
                      {id === 'shortcuts' && preview.shortcutRemovals > 0 && (
                        <small>
                          Includes {quantity(preview.shortcutRemovals, 'removed shortcut')}. Only default
                          keys can be cleared.
                        </small>
                      )}
                      {id === 'card' && preview.card && <MembershipPreview card={preview.card} />}
                      {id === 'previews' && preview.previews?.length ? (
                        <small>{preview.previews.join('  /  ')}</small>
                      ) : null}
                    </span>
                    <b>
                      {assigned[id] !== undefined && assigned[id].toLocaleString() + ' of '}
                      {counts[id]?.toLocaleString()}
                    </b>
                  </>
                }
              />
              {id === 'archive' &&
                preview.archiveGroups.length > 0 &&
                choice.categories.includes(id) && (
                  <div className="switch-destinations" role="group" aria-label="Archive destinations">
                    <p className="switch-fine">
                      {preview.archiveBackup ? (
                        <>
                          Archive from {preview.archiveBackup.date}. Space names are hints from your
                          selected sidebar. Choose a destination for each group or leave it out.
                        </>
                      ) : (
                        'Choose a Space for each group or leave it out.'
                      )}
                    </p>
                    {preview.archiveGroups.map((group, i) => (
                      <Fragment key={group.index}>
                        <label className="switch-select">
                          <span>
                            <bdi>{group.label}</bdi> ·{' '}
                            {[
                              group.count !== group.folders &&
                                quantity(group.count - (group.folders ?? 0), 'tab'),
                              group.folders && quantity(group.folders, 'folder'),
                              group.documents &&
                                quantity(group.documents, 'link to reconnect', 'links to reconnect'),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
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
                            {archiveChoices.map(({ profile: p, label: profileLabel, spaces }) => (
                              <optgroup label={p.name + ' · ' + p.directory} key={p.id}>
                                {spaces.map(({ entry: s, label }) => (
                                  <option key={s.id} value={s.id}>
                                    {label} · {profileLabel}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </label>
                        <ReviewArchive group={group} ticket={preview.ticket} reveal={revealNotes} />
                      </Fragment>
                    ))}
                  </div>
                )}
              {id === 'media' && !!preview.counts.media && choice.categories.includes(id) && (
                <div className="switch-destinations" role="group" aria-label="Capture destination">
                  <p className="switch-fine">Choose a Profile for Captures saved without one.</p>
                  <label className="switch-select">
                    <span>{quantity(preview.counts.media, 'Capture')}</span>
                    <select
                      aria-label="Profile for Captures"
                      value={captureDestination(preview, choice) ?? ''}
                      onChange={(e) => update({ ...choice, captureTarget: e.target.value || null })}
                    >
                      <option value="">Leave out</option>
                      {selected.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.directory}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {(id === 'boostScripts' || id === 'boostCSS') &&
                choice.categories.includes(id) &&
                draftGroups(id).map((group) => {
                  const checked = choice[id]?.[group.profileId] ?? []
                  return (
                    <ReviewBoosts
                      category={id}
                      key={group.profileId}
                      {...group}
                      ticket={choice.ticket}
                      checked={checked}
                      reveal={revealNotes}
                      select={(entry) =>
                        update({
                          ...choice,
                          [id]: {
                            ...choice[id],
                            [group.profileId]: change(checked, entry),
                          },
                        })
                      }
                    />
                  )
                })}
              {id === 'navigation' &&
                choice.categories.includes(id) &&
                pins.map((profile) => {
                  const checked = choice.resumePins?.[profile.id] ?? []
                  return (
                    <ReviewPins
                      key={profile.id}
                      ticket={choice.ticket}
                      profile={profile}
                      checked={checked}
                      reveal={revealNotes}
                      select={(entry) =>
                        update({
                          ...choice,
                          resumePins: { ...choice.resumePins, [profile.id]: change(checked, entry) },
                        })
                      }
                    />
                  )
                })}
              {id === 'shortcuts' && (
                <>
                  <Notes items={preview.shortcuts} summary="Review shortcuts" />
                  {!choice.optional?.includes('globalLittle') && littleReview}
                </>
              )}
              {id === 'bookmarks' &&
                choice.categories.includes(id) &&
                backups.map((profile) => (
                  <CheckBox
                    key={profile.id}
                    checked={!!choice.bookmarkBackups?.includes(profile.id)}
                    onChange={() =>
                      update({
                        ...choice,
                        bookmarkBackups: change(choice.bookmarkBackups ?? [], profile.id),
                      })
                    }
                    label={
                      <span className="switch-pin-copy">
                        <strong>
                          Recover bookmarks for {profile.name} · {profile.directory}
                        </strong>
                        <small>
                          {profile.bookmarkBackup === 'missing'
                            ? 'The Bookmarks file is missing.'
                            : 'The Bookmarks file couldn’t be read.'}{' '}
                          Bookmarks.bak contains {quantity(profile.counts.bookmarks!, 'item')} and may
                          include links you deleted.
                        </small>
                      </span>
                    }
                  />
                ))}
              {id === 'bookmarks' &&
                choice.categories.includes(id) &&
                !!(assigned.bookmarks ?? counts.bookmarks) && (
                  <CheckBox
                    checked={choice.pinBookmarks !== false}
                    onChange={(pinBookmarks) => update({ ...choice, pinBookmarks })}
                    label={
                      <span className="switch-pin-copy">
                        <strong>Pin a copy of my bookmarks</strong>
                        <small>
                          Add a separate Bookmarks folder to the first Space of each Profile. Edits to
                          pins won’t change your bookmarks.
                        </small>
                      </span>
                    }
                  />
                )}
            </Fragment>
          ))}
        </section>
      )}
      {(!!sharedDesigns || sharedDrafts) && (
        <>
          <p className="switch-fine">
            Arc keeps these Boosts outside individual Profiles. Choose where to put them. They’ll start
            turned off.
          </p>
          <label className="switch-select">
            <span>
              {sharedDesigns ? quantity(sharedDesigns, 'cached Boost') : 'Shared Boost drafts'}
            </span>
            <select
              aria-label="Profile for cached Boosts"
              value={destination}
              onChange={(e) => {
                const next = { ...choice, boostTarget: e.target.value }
                for (const category of draftCategories) {
                  if (!choice[category]) continue
                  const drafts = { ...choice[category] }
                  delete drafts['']
                  next[category] = drafts
                }
                update(next)
              }}
            >
              {selected.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.directory}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {choice.categories.includes('profile') &&
        selected.map(
          (p) =>
            (p.archiveHours !== undefined ||
              p.rtcPolicy ||
              p.downloadFolder ||
              p.saveFolder ||
              p.saveFormat) && (
              <p key={p.id} className="switch-fine">
                <strong>
                  <bdi>{p.name}</bdi>
                </strong>
                {p.archiveHours !== undefined && <> · {archiveSetting(p.archiveHours)}</>}
                {p.rtcPolicy && <> · WebRTC · {rtcPolicyLabels[p.rtcPolicy]}</>}
                {p.downloadFolder && (
                  <>
                    {' '}
                    · Downloads in “<bdi>{p.downloadFolder}</bdi>”
                  </>
                )}
                {p.saveFolder && (
                  <>
                    {' '}
                    · Save dialogs in “<bdi>{p.saveFolder}</bdi>”
                  </>
                )}
                {p.saveFormat && <> · {pageFormatTitle(p.saveFormat)}</>}
                {(p.downloadFolder || p.saveFolder) && (
                  <>
                    .<br />
                    Choose the folders on this Mac after switching.
                  </>
                )}
              </p>
            ),
        )}
      {choice.categories.includes('profile') && selected.some((p) => p.searchOrigin) && (
        <section className="switch-card switch-list">
          {selected.map(
            (p) =>
              p.searchOrigin && (
                <CheckBox
                  key={p.id}
                  checked={!!choice.defaultSearchProfiles?.includes(p.id)}
                  onChange={(on) => {
                    const candidate = p.searchShortcuts?.find((site) => site.defaultCandidate)
                    update({
                      ...choice,
                      defaultSearchProfiles: change(choice.defaultSearchProfiles ?? [], p.id),
                      pausedSearches:
                        on && candidate
                          ? choice.pausedSearches?.filter((id) => id !== candidate.id)
                          : choice.pausedSearches,
                    })
                  }}
                  label={
                    <span>
                      <strong>
                        Use <bdi>{p.searchOrigin}</bdi> for searches in <bdi>{p.name}</bdi>
                      </strong>
                      <small>
                        {p.directory} · This site will receive your searches. Leave unchecked to use
                        Google and review the shortcut later.
                      </small>
                    </span>
                  }
                />
              ),
          )}
        </section>
      )}
      {choice.categories.includes('profile') && (
        <ReviewSearches
          profiles={selected}
          defaults={choice.defaultSearchProfiles ?? []}
          paused={choice.pausedSearches ?? []}
          onChange={(pausedSearches) => update({ ...choice, pausedSearches })}
        />
      )}
      {choice.categories.includes('profile') && selected.some((p) => p.preloadPages) && (
        <section className="switch-card switch-list">
          {selected.map(
            (p) =>
              p.preloadPages && (
                <CheckBox
                  key={p.id}
                  checked={!!choice.preloadProfiles?.includes(p.id)}
                  onChange={() =>
                    update({ ...choice, preloadProfiles: change(choice.preloadProfiles ?? [], p.id) })
                  }
                  label={
                    <span>
                      <strong>
                        Use {p.preloadPages === 'extended' ? 'Extended' : 'Standard'} preloading in{' '}
                        {p.name}
                      </strong>
                      <small>
                        {p.directory} · Hovering over{' '}
                        {p.preloadPages === 'extended' ? 'links to other sites' : 'links within a site'}{' '}
                        can open a direct connection before you click. The destination sees your IP
                        address. Arc Rebuilt does not fetch the page or use a Google proxy.
                      </small>
                    </span>
                  }
                />
              ),
          )}
        </section>
      )}
      <ContentRules
        profiles={selected}
        checked={choice.contentRules ?? []}
        onChange={(contentRules) => update({ ...choice, contentRules })}
      />
      {selected.some((p) => p.cookieReview) && (
        <section className="switch-card switch-list">
          {selected.map(
            (p) =>
              p.cookieReview && (
                <CookieInvitation
                  key={p.id}
                  review={p.cookieReview}
                  name={p.name}
                  directory={p.directory}
                  checked={!!choice.reviewCookieProfiles?.includes(p.id)}
                  onChange={() =>
                    update({
                      ...choice,
                      reviewCookieProfiles: change(choice.reviewCookieProfiles ?? [], p.id),
                    })
                  }
                />
              ),
          )}
        </section>
      )}
      <LittleSites
        profiles={selected}
        checked={choice.littleSites ?? []}
        onChange={(littleSites) => update({ ...choice, littleSites })}
      />
      {preview.askLittleProfile !== undefined && (
        <section className="switch-card switch-list">
          <CheckBox
            label={
              <span>
                <strong>Use Arc’s confirmation setting for Little Arc</strong>
                <small>
                  {preview.askLittleProfile
                    ? 'Ask before changing the Profile of a Little Arc window.'
                    : 'Changing the Profile of a Little Arc window will reload it without asking first.'}
                </small>
              </span>
            }
            checked={!!choice.restoreLittlePrompt}
            onChange={(restoreLittlePrompt) => update({ ...choice, restoreLittlePrompt })}
          />
        </section>
      )}
      {preview.blockLists && (
        <BlockListInvitation
          lists={preview.blockLists}
          checked={!!choice.reviewBlockLists}
          onChange={(reviewBlockLists) => update({ ...choice, reviewBlockLists })}
        />
      )}
      {preview.blockExceptions && (
        <SiteChoices
          hosts={preview.blockExceptions}
          checked={choice.blockExceptions ?? []}
          onChange={(blockExceptions) => update({ ...choice, blockExceptions })}
        />
      )}
      {preview.graphicsReview !== undefined && (
        <GraphicsInvitation
          enabled={preview.graphicsReview}
          checked={!!choice.reviewGraphics}
          onChange={(reviewGraphics) => update({ ...choice, reviewGraphics })}
        />
      )}
      {preview.dnsReview && (
        <DNSInvitation
          id={preview.dnsReview}
          checked={!!choice.reviewDNS}
          onChange={(reviewDNS) => update({ ...choice, reviewDNS })}
        />
      )}
      {preview.optional && (
        <AdditionalSettings
          optional={preview.optional}
          choice={choice}
          update={update}
          littleReview={littleReview}
        />
      )}
      {choice.categories.includes('preferences') && (
        <Notes items={preview.settings} summary="Arc preferences to apply" />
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
                {choice.categories.includes('blankWindows') && counts.blankWindows
                  ? 'Load the selected tab in each Blank Window now and in each Space when you enter it. This includes all panes in a Split View.'
                  : 'Load the selected page when you enter each Space.'}{' '}
                Leave this off to keep sites closed until you choose a tab.
              </small>
            </span>
          }
        />
      </section>
      <Notes items={preview.problems} />
      <p className="switch-fine">
        Extensions, passwords and addresses have an extra step. Sign in again on websites. Payment cards
        and active sessions stay in Arc.
      </p>
    </>
  )
}

interface EaselReview {
  selection: ImportedEasels
  suggestions: ReturnType<typeof assignEasels>
  targets: string[]
}
function PendingDocuments({
  rows,
  busy,
  match,
  choose,
}: {
  rows: ReturnType<typeof remainingDocuments>
  busy: boolean
  match: () => void
  choose: (item: ReturnType<typeof remainingDocuments>[number]) => void
}) {
  const [query, filter] = useState('')
  const [limit, more] = useState(40)
  if (!rows.length) return null
  const matched = query
    ? rows.filter((v) =>
        (v.title + ' ' + v.where + ' ' + v.type).toLowerCase().includes(query.trim().toLowerCase()),
      )
    : rows
  return (
    <details>
      <summary>
        <FileText size={17} />
        <span>
          Documents to reconnect ({rows.length})
          <small>Restore missing links without opening the tabs</small>
        </span>
        <ChevronRight size={14} />
      </summary>
      {rows.filter((r) => r.type === 'file').length > 1 && (
        <div>
          <span>
            <strong>Match local files</strong>
            <small>Choose several originals and review matching names</small>
          </span>
          <button className="secondary" disabled={busy} onClick={match}>
            Choose Files…
          </button>
        </div>
      )}
      {(rows.length > 8 || query) && (
        <div className="switch-filter">
          <input
            type="search"
            aria-label="Find a document"
            placeholder="Find a document"
            value={query}
            onChange={(e) => {
              filter(e.target.value)
              more(40)
            }}
          />
        </div>
      )}
      {matched.slice(0, limit).map((v) => (
        <div key={v.id}>
          <span>
            <strong className="truncate" title={v.title}>
              {v.title}
            </strong>
            <small className="truncate">
              {v.type === 'file' ? 'Local file' : v.type === 'note' ? 'Note' : 'Easel'} · {v.where}
              {v.pdfPage && <> · Page {v.pdfPage}</>}
              {v.mediaTime && <> · {mediaTimeLabel(v.mediaTime)}</>}
            </small>
          </span>
          <button
            className="secondary"
            aria-label={'Reconnect ' + v.title}
            disabled={busy}
            onClick={() => choose(v)}
          >
            {v.type === 'file' ? 'Choose File…' : v.type === 'note' ? 'Import Note…' : 'Import Easels…'}
          </button>
        </div>
      ))}
      {!matched.length && <div>No matching documents</div>}
      {matched.length > limit && (
        <div>
          <button className="switch-link" onClick={() => more(limit + 40)}>
            Show more documents
          </button>
        </div>
      )}
    </details>
  )
}
function releaseDocuments(ticket: string) {
  void request('switchArc', { op: 'cancelDocuments', ticket }).catch(() => {})
}
function releaseNotes(ticket: string) {
  void request('switchArc', { op: 'cancelNotes', ticket }).catch(() => {})
}
function checkingFiles(progress?: DownloadCheck) {
  if (!progress) return 'Checking the selected folder…'
  if ('folders' in progress) return 'Checking folder ' + progress.folders.toLocaleString() + '…'
  return (
    'Checking file ' +
    progress.current.toLocaleString() +
    ' of ' +
    progress.total.toLocaleString() +
    (progress.percent === undefined ? '…' : ' · ' + progress.percent + '%')
  )
}

type ExtensionReview = Extract<Panel, { kind: 'switchArc' }>['extension']

function Receipt({
  extension,
  report,
  openReading,
  review,
  reviewNotes,
  reviewDocuments,
  reviewDownloads,
  reviewWords,
  initialProfile,
  summary,
}: {
  extension?: ExtensionReview
  report: SwitchReport
  openReading: (profileId: string) => void
  review: (value: EaselReview, profileId: string) => void
  reviewNotes: (plan: NotePreview) => void
  reviewDocuments: (plan: DocumentFilePreview) => void
  reviewDownloads: (plan: DownloadReview) => void
  reviewWords: (plan: WordPreview) => void
  initialProfile?: string
  summary: string
}) {
  const [id, select] = useState(
    report.profiles.find((p) => p.id === initialProfile)?.id ??
      report.profiles.find((p) => p.spaceId === report.spaceId)?.id ??
      report.profiles[0].id,
  )
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [notice, updateNotice] = useState({ text: summary, extension: '' })
  const inform = (text: string, extension = '') => updateNotice({ text, extension })
  const status = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (notice.text && !notice.extension) status.current?.scrollIntoView({ block: 'nearest' })
  }, [notice])
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const p = report.profiles.find((p) => p.id === id)!
  const data = useUI((s) => s.data)
  const remaining = useMemo(() => remainingDocuments(data, id), [data, id])
  const [matching, showMatching] = useState(false)
  const [subfolders, includeSubfolders] = useState(false)
  const [progress, track] = useState<DownloadCheck>()
  const pendingFiles = useRef<string>(undefined)
  useEffect(
    () =>
      window.arc.on('downloadCheck', (p) => {
        if (pendingFiles.current === p.profileId) track(p)
      }),
    [],
  )
  useEffect(
    () => () => {
      const profileId = pendingFiles.current
      if (profileId) void request('reconnectDownloads', { profileId, op: 'cancel' }).catch(() => {})
    },
    [],
  )
  const [locations, setLocations] = useState<{ id: string; download?: string; save?: string }>()
  const folders = locations?.id === id ? locations : undefined
  useEffect(() => {
    if (!p.downloadFolder && !p.saveFolder) return
    let current = true
    void Promise.all([
      p.downloadFolder ? request('downloadPath', id) : undefined,
      p.saveFolder ? request('saveDialogFolder', { profileId: id }) : undefined,
    ])
      .then(([path, save]) => {
        if (current) setLocations({ id, download: path && (path.split('/').at(-1) || '/'), save })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [p.downloadFolder, p.saveFolder, id])
  async function chooseLocation(kind: 'download' | 'save') {
    if (busy) return
    working(true)
    inform('')
    warn('')
    try {
      if (kind === 'save') {
        const save = await request('saveDialogFolder', { profileId: id, choose: true })
        if (alive.current) setLocations({ ...folders, id, save })
      } else {
        const path = await request('chooseDownloadPath', { profileId: id })
        if (!path) return
        const save = p.saveFolder && (await request('saveDialogFolder', { profileId: id }))
        if (alive.current) setLocations({ id, save, download: path.split('/').at(-1) || '/' })
      }
    } catch {
      if (alive.current) warn('Couldn’t choose a folder for this Profile.')
    } finally {
      if (alive.current) working(false)
    }
  }
  const [wordIssue, setWordIssue] = useState<{ id: string; message: string }>()
  const fixWords = useRef<HTMLDivElement>(null)
  useEffect(() => {
    fixWords.current?.scrollIntoView({ block: 'nearest' })
  }, [wordIssue])
  async function findWords(pick = false) {
    if (busy) return
    working(true)
    inform('')
    warn('')
    setWordIssue(undefined)
    try {
      const result = await request('spelling', {
        op: 'choose',
        profileId: id,
        reportId: pick ? undefined : report.id,
      })
      if (result.stage === 'preview') {
        if (alive.current) reviewWords(result.preview)
        else releaseWords(result.preview)
      } else if (result.stage === 'error') setWordIssue({ id, message: result.message })
    } catch {
      setWordIssue({ id, message: 'Couldn’t read this dictionary. Choose another copy.' })
    } finally {
      working(false)
    }
  }
  async function findDownloads() {
    if (matching) {
      await request('reconnectDownloads', { profileId: id, op: 'cancel' }).catch(() => {})
      return
    }
    if (busy) return
    working(true)
    track(undefined)
    showMatching(true)
    pendingFiles.current = id
    inform('')
    warn('')
    try {
      const answer = await request('reconnectDownloads', { profileId: id, op: 'choose', subfolders })
      if (!answer || !alive.current) return
      if (answer.stage === 'limit') {
        warn('Too many files or nested folders. Choose a smaller folder or turn off Include subfolders.')
      } else if (answer.stage === 'review') {
        pendingFiles.current = undefined
        reviewDownloads(answer)
      } else {
        inform(
          answer.remaining
            ? 'No matches in this folder. Choose Locate Download… in Library → Downloads to select one file.'
            : 'No downloads left to reconnect.',
        )
      }
    } catch {
      if (alive.current)
        warn('Couldn’t check that folder. Choose a readable folder that contains the original files.')
    } finally {
      pendingFiles.current = undefined
      if (alive.current) {
        showMatching(false)
        includeSubfolders(false)
        working(false)
      }
    }
  }
  async function chooseDocument(item: (typeof remaining)[number]) {
    if (busy) return
    if (item.type === 'easel') return follow('easels')
    warn('')
    inform('')
    working(true)
    try {
      if (await chooseLinkedDocument(id, item.id, item.type)) inform(item.title + ' reconnected.')
    } catch (error) {
      warn(
        error instanceof DocumentChoiceError
          ? error.message
          : 'Couldn’t open this document. Choose a different file.',
      )
    } finally {
      working(false)
    }
  }
  async function follow(task: 'easels' | 'reviewNotes' | 'reviewDocuments' | 'passwords' | 'addresses') {
    if (busy) return
    working(true)
    warn('')
    inform('')
    try {
      if (task === 'easels') {
        try {
          const selection = await chooseCollection(id)
          if (selection) {
            const suggestions = assignEasels(
              get().data,
              matchedProfiles(report).map((p) => p.id),
              selection.documents,
              id,
            )
            review({ selection, suggestions, targets: suggestions.map((v) => v.target) }, id)
          }
        } catch (e) {
          warn(e instanceof Error ? e.message : 'Couldn’t read this Easels export.')
        }
      } else {
        const result = await request('switchArc', {
          op: task,
          ticket: report.id,
          profileId: id,
        })
        if (result.stage === 'documents') {
          if (alive.current) reviewDocuments(result.preview)
          else releaseDocuments(result.preview.ticket)
        } else if (result.stage === 'notes') {
          if (alive.current) reviewNotes(result.preview)
          else releaseNotes(result.preview.ticket)
        } else if (result.stage === 'error') warn(result.message)
      }
    } catch {
      warn('Couldn’t open this item. Try again in a regular browser window.')
    } finally {
      working(false)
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
      {report.profiles.some((p) => p.easels) && (
        <p className="switch-fine">
          {quantity(
            report.profiles.reduce((n, p) => n + (p.easels?.imported ?? 0), 0),
            'Easel',
          )}{' '}
          imported · {report.profiles.reduce((n, p) => n + (p.easels?.attached ?? 0), 0)} reconnected
        </p>
      )}
      {report.profiles.some((p) => p.noteExport) && (
        <p className="switch-fine">
          {quantity(
            report.profiles.reduce((n, p) => n + (p.noteExport?.imported ?? 0), 0),
            'exported Note',
          )}{' '}
          imported · {report.profiles.reduce((n, p) => n + (p.noteExport?.attached ?? 0), 0)} reconnected
          ·{' '}
          {quantity(
            report.profiles.reduce((n, p) => n + (p.noteExport?.repeated ?? 0), 0),
            'duplicate',
          )}{' '}
          skipped
        </p>
      )}
      {report.windowDate && (
        <p className="switch-fine">Restored the window layout from {report.windowDate}.</p>
      )}
      {report.archiveDate && (
        <p className="switch-fine">Recovered Archive items from {report.archiveDate}.</p>
      )}
      {notice.text && !notice.extension && (
        <p role="status" ref={status}>
          {notice.text}
        </p>
      )}
      <details className="switch-notes">
        <summary>
          <ChevronRight size={13} />
          What was copied
        </summary>
        {report.profiles.map((r) => (
          <div key={r.id}>
            <strong>
              <bdi>{r.name}</bdi> · {r.recovered ? 'Separate Profile' : r.directory}
              {!r.recovered && r.sourceName && r.sourceName !== r.name && (
                <>
                  {' '}
                  · From <bdi>{r.sourceName}</bdi>
                </>
              )}
            </strong>
            <br />
            {[
              quantity(r.spaces, 'Space'),
              quantity(r.pages, 'page'),
              quantity(r.folders, 'folder'),
              ...(r.easels
                ? [
                    quantity(r.easels.imported, 'Easel') + ' (' + r.easels.attached + ' reconnected)',
                    ...(r.easels.recovered ? [r.easels.recovered + ' from HTML'] : []),
                    ...(r.easels.imageBoards ? [r.easels.imageBoards + ' image-only'] : []),
                    ...(r.easels.missing ? [quantity(r.easels.missing, 'missing picture')] : []),
                  ]
                : []),
              ...(r.noteExport
                ? [
                    quantity(r.noteExport.imported, 'exported Note') +
                      ' (' +
                      r.noteExport.attached +
                      ' reconnected, ' +
                      quantity(r.noteExport.repeated, 'duplicate') +
                      ' skipped)',
                  ]
                : []),
              ...(r.pausedSearchCount
                ? [quantity(r.pausedSearchCount, 'Site Search shortcut') + ' kept inactive']
                : []),
              ...(r.contentRuleCount ? [quantity(r.contentRuleCount, 'site exception')] : []),
              ...(r.littleSiteCount ? [quantity(r.littleSiteCount, 'Little Arc site')] : []),
              ...switchCategories.flatMap(([k, title]) =>
                r.counts[k]
                  ? [
                      (k === 'bookmarks' && r.usedBookmarkBackup
                        ? 'Bookmarks from Bookmarks.bak'
                        : title) +
                        ' (' +
                        r.counts[k]?.toLocaleString() +
                        ')',
                    ]
                  : [],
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
      {!!report.counts.blankWindows && (
        <p className="switch-fine">
          Blank Windows open separately. To keep their tabs, hover over <strong>This Window</strong> and
          choose <strong>Move to…</strong> before closing the window.
        </p>
      )}
      {!!report.counts.littlePages && (
        <p className="switch-fine">
          To reopen a Little Arc page, go to Library → Archived Tabs in its Profile. Filter by Little
          Arc, right-click a page and choose <strong>Restore in Little Arc</strong>.
        </p>
      )}
      {report.pausedSync && (
        <p className="switch-fine">
          Sidebar sync was paused on this Mac. Review the copy before resuming in Settings → Account.
        </p>
      )}
      {report.askLittleProfile !== undefined && (
        <p className="switch-fine">
          {report.askLittleProfile
            ? 'Little Arc will ask before changing Profiles.'
            : 'Little Arc will change Profiles without asking first.'}
        </p>
      )}
      {report.blockExceptionCount && (
        <p className="switch-fine">
          Ad blocker exceptions copied to each new Profile · {report.blockExceptionCount}
        </p>
      )}
      {report.blockLists && (
        <ReviewBlockLists key={report.id} ticket={report.id} lists={report.blockLists} busy={busy} />
      )}
      {report.graphicsReview !== undefined && (
        <ReviewGraphics enabled={report.graphicsReview} busy={busy} />
      )}
      {report.dnsReview && <ReviewDNS id={report.dnsReview} busy={busy} />}
      <label className="switch-select">
        <strong>Finish setting up</strong>
        <select
          aria-label="Destination Profile"
          disabled={busy}
          value={id}
          onChange={(e) => {
            select(e.target.value)
            includeSubfolders(false)
            inform('')
            warn('')
          }}
        >
          {report.profiles.map((r) => (
            <option value={r.id} key={r.id}>
              {r.recovered ? r.name : r.name + ' · ' + r.directory}
            </option>
          ))}
        </select>
      </label>
      {p.archiveHours !== undefined && (
        <p className="switch-fine">
          {archiveSetting(p.archiveHours)}. You can change this in Settings → Profiles.
        </p>
      )}
      {p.searchOrigin && (
        <p className="switch-fine">
          Searches in this Profile were set to open at <bdi>{p.searchOrigin}</bdi>.
        </p>
      )}
      {p.recovered ? (
        <p className="switch-fine">
          This Space was recovered in a separate Profile. There was no reliable match for its browser
          data. Open a tab from the sidebar when you’re ready.
        </p>
      ) : (
        <section className="switch-card switch-follow">
          {!!p.counts.readingList && (
            <button
              disabled={busy || !data.spaces.some((s) => s.profileId === id)}
              onClick={() => openReading(id)}
            >
              <BookOpen size={17} />
              <span>
                Open Reading List
                <small>
                  {quantity(p.counts.readingList, 'saved page')} in <bdi>{p.name}</bdi>
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          )}
          <button disabled={busy} onClick={() => follow('passwords')}>
            <KeyRound size={17} />
            <span>
              Import Passwords…<small>Use a CSV you exported for this Profile</small>
            </span>
            <ChevronRight size={14} />
          </button>
          {p.cookieReview && <ReviewCookies key={'cookies-' + id} review={p.cookieReview} busy={busy} />}
          <ReviewSites
            key={'sites-' + report.id + '-' + id}
            ticket={report.id}
            profile={p}
            busy={busy}
          />
          <button disabled={busy} onClick={() => follow('addresses')}>
            <MapPin size={17} />
            <span>
              Import Addresses…<small>Choose the local address book in {p.directory} → Web Data</small>
            </span>
            <ChevronRight size={14} />
          </button>
          <button disabled={busy} onClick={() => findWords()}>
            <SpellCheck size={17} />
            <span>
              Import Learned Words…<small>Review the custom dictionary in {p.directory}</small>
            </span>
            <ChevronRight size={14} />
          </button>
          {wordIssue?.id === id && (
            <div ref={fixWords} className="dict-issue">
              <span role="alert">{wordIssue.message}</span>
              <button disabled={busy} onClick={() => findWords(true)}>
                Choose Another Copy…
              </button>
            </div>
          )}
          <button disabled={busy} onClick={() => follow('easels')}>
            <BookOpen size={17} />
            <span>
              Import Easels…<small>Choose a ZIP, folder or individual Easels</small>
            </span>
            <ChevronRight size={14} />
          </button>
          <button disabled={busy} onClick={() => follow('reviewNotes')}>
            <Notebook size={17} />
            <span>
              Import Notes…<small>Choose Notes ZIPs, HTML, Markdown or plain text files</small>
            </span>
            <ChevronRight size={14} />
          </button>
          {p.downloadFolder && (
            <button disabled={busy} onClick={() => chooseLocation('download')}>
              <Folder size={17} />
              <span>
                Choose Download Folder…
                <small>
                  Arc used “<bdi>{p.downloadFolder}</bdi>”.
                  {folders?.download && (
                    <>
                      {' '}
                      This Profile uses “<bdi>{folders.download}</bdi>”.
                    </>
                  )}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          )}
          {p.saveFolder && (
            <button disabled={busy} onClick={() => chooseLocation('save')}>
              <Folder size={17} />
              <span>
                Choose Save Folder…
                <small>
                  Save dialogs in Arc opened in “<bdi>{p.saveFolder}</bdi>”.
                  {folders?.save && (
                    <>
                      {' '}
                      This Profile starts in “<bdi>{folders.save}</bdi>”.
                    </>
                  )}
                </small>
              </span>
              <ChevronRight size={14} />
            </button>
          )}
          {!!p.counts.downloads && (
            <div className="switch-find-files">
              <button disabled={busy && !matching} onClick={findDownloads}>
                <FolderOpen size={17} />
                <span>
                  {matching ? 'Cancel Download Check' : 'Reconnect Downloads…'}
                  <small>
                    {matching
                      ? checkingFiles(progress)
                      : 'Choose a folder and review matching files from Arc'}
                  </small>
                </span>
                <ChevronRight size={14} />
              </button>
              <CheckBox
                label="Include subfolders"
                checked={subfolders}
                disabled={busy}
                onChange={includeSubfolders}
              />
            </div>
          )}
          <PendingDocuments
            key={'documents-' + id}
            rows={remaining}
            busy={busy}
            choose={chooseDocument}
            match={() => follow('reviewDocuments')}
          />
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
          <ReviewExtensions
            target={
              extension?.ticket === report.id && extension.profileId === p.id ? extension.id : undefined
            }
            ticket={report.id}
            profile={p}
            busy={busy}
            working={working}
            warn={warn}
            notice={notice}
            inform={inform}
          />
        </section>
      )}
      <Warning>{error}</Warning>
      <p className="switch-fine">
        Sign in again on websites. You can return to this list from Switch from Arc → View last switch.
      </p>
    </>
  )
}

type Step =
  | 'documents'
  | 'downloads'
  | 'words'
  | 'note-import'
  | 'easels'
  | 'welcome'
  | 'scanning'
  | 'profiles'
  | 'options'
  | 'copying'
  | 'done'

const switchHeadings: Partial<Record<Step, string>> = {
  profiles: 'Choose your Profiles',
  options: 'Choose what comes over',
  documents: 'Reconnect local files',
  downloads: 'Reconnect downloads',
  words: 'Review learned words',
  'note-import': 'Choose where to save your Notes',
  easels: 'Choose where to save your Easels',
}

export function SwitchArc({ extension }: { extension?: ExtensionReview } = {}) {
  const [step, show] = useState<Step>(extension ? 'done' : 'welcome')
  const [backup, setBackup] = useState(false)
  const [boostCache, includeBoosts] = useState(true)
  const [progress, track] = useState<SwitchProgress>()
  const [preview, review] = useState<SwitchPreview>()
  const [choice, update] = useState<SwitchChoice>()
  const board = useSwitchBoards(choice)
  const noteExport = useSwitchNotes(choice, step === 'options', !!board.status)
  const preparing = !!(board.status || noteExport.status)
  const cannotStart = preparing || board.pending || board.blocked
  const [storedReport, finish] = useState<SwitchReport>()
  const [storedReports, listReports] = useState<SwitchReport[]>([])
  const owners = useUI((s) => s.data.profiles)
  // Follow-up choices always target an ID. Show its current label even
  // if the user renamed it in Settings after saving the receipt.
  const currentNames = useMemo(() => {
    const names = new Map(owners.map((p) => [p.id, p.name]))
    return (report: SwitchReport) => ({
      ...report,
      profiles: report.profiles.map((p) => {
        const name = names.get(p.id)
        return name && name !== p.name ? { ...p, sourceName: p.sourceName ?? p.name, name } : p
      }),
    })
  }, [owners])
  const report = useMemo(() => storedReport && currentNames(storedReport), [storedReport, currentNames])
  const reports = useMemo(() => storedReports.map(currentNames), [storedReports, currentNames])
  const duplicate = step === 'profiles' && preview && choice && duplicateCopies(preview, choice, owners)
  const [boards, setBoards] = useState<EaselReview>()
  const [words, setWords] = useState<WordSelection>()
  const pendingWords = useRef<WordPreview>(undefined)
  const [notes, setNotes] = useState<ReviewedNotes>()
  const pendingNotes = useRef<string>(undefined)
  const [files, setFiles] = useState<ReviewedFiles | ReviewedDocuments>()
  const [lastProfile, setLastProfile] = useState<string | undefined>(extension?.profileId)
  const checkingFiles = useRef<() => void>(undefined)
  function releaseFiles() {
    checkingFiles.current?.()
    checkingFiles.current = undefined
  }
  function finishFiles(summary = '') {
    releaseFiles()
    setFiles(undefined)
    setMessage(summary)
    show('done')
  }
  async function saveFiles() {
    if (!files || saving || !files.selected.size) return
    setSaving(true)
    try {
      if (!('folder' in files)) {
        const result = await request('switchArc', {
          op: 'linkDocuments',
          profileId: files.profileId,
          ticket: files.ticket,
          ids: [...files.selected],
        })
        return finishFiles(
          result.stage === 'documentsLinked'
            ? quantity(result.linked, 'local file') + ' reconnected.'
            : result.stage === 'error'
              ? result.message
              : 'Review the files again to reconnect them.',
        )
      }
      const result = await request('reconnectDownloads', {
        op: 'link',
        profileId: files.profileId,
        ticket: files.ticket,
        ids: [...files.selected],
        setDefault: files.setDefault,
      })
      if (result?.stage !== 'done') return finishFiles('Check the folder again to reconnect downloads.')
      const skipped = files.selected.size - result.linked
      const status = quantity(result.linked, 'download') + ' reconnected.'
      finishFiles(
        status +
          (skipped
            ? ' ' + quantity(skipped, 'file or record', 'files or records') + ' changed during review.'
            : '') +
          (files.setDefault
            ? result.defaultSet
              ? ' This folder is now the default for this Profile.'
              : ' The download folder was left unchanged.'
            : '') +
          (result.remaining ? ' For other files, choose Locate Download… in Library → Downloads.' : ''),
      )
    } catch {
      finishFiles('Couldn’t reconnect these files. Check your selection and try again.')
    } finally {
      setSaving(false)
    }
  }
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  function closeWords() {
    if (pendingWords.current) releaseWords(pendingWords.current)
    pendingWords.current = undefined
    setWords(undefined)
    warn('')
    show('done')
  }
  async function addWords() {
    if (!words || saving || !words.selected.size) return
    setSaving(true)
    try {
      const result = await saveWords(words)
      if (result.stage === 'done') {
        setMessage(wordSummary(result))
        closeWords()
      } else if (result.stage === 'error') warn(result.message)
    } catch {
      warn('Couldn’t update your dictionary. Try again.')
    } finally {
      setSaving(false)
    }
  }
  function closeNotes() {
    if (pendingNotes.current) releaseNotes(pendingNotes.current)
    pendingNotes.current = undefined
    setNotes(undefined)
    warn('')
    show('done')
  }
  async function saveNotes() {
    if (!notes || saving) return
    setSaving(true)
    warn('')
    try {
      const result = await request('switchArc', {
        op: 'importNotes',
        ticket: notes.ticket,
        targets: notes.targets,
      })
      if (result.stage !== 'notesImported')
        return warn(result.stage === 'error' ? result.message : 'Choose your Notes again.')
      pendingNotes.current = undefined
      setMessage(
        [
          quantity(result.added, 'Note') + ' imported.',
          result.attached && quantity(result.attached, 'link') + ' reconnected.',
          result.repeated && quantity(result.repeated, 'duplicate') + ' skipped.',
        ]
          .filter(Boolean)
          .join(' '),
      )
      closeNotes()
    } catch {
      warn('Couldn’t save your Notes. Choose the export again.')
    } finally {
      setSaving(false)
    }
  }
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
        if (!active) return
        const reports = result.stage === 'done' ? (result.reports ?? [result.report]) : []
        if (extension) {
          const selected = reports.find(
            (r) =>
              r.id === extension.ticket &&
              r.profiles.some(
                (p) => p.id === extension.profileId && p.extensions.some((e) => e.id === extension.id),
              ),
          )
          if (!selected) return back('This extension is no longer in your saved switches.')
          finish(selected)
        } else if (result.stage === 'done') finish((current) => current ?? result.report)
        listReports((current) => (current.length ? current : reports))
      })
      .catch(() => {
        if (active && extension) back('Couldn’t open this saved switch.')
      })
    const off = window.arc.on('switchProgress', (p) => {
      if (p.ticket === pending.current) track(p)
    })
    return () => {
      active = false
      mounted.current = false
      if (pendingWords.current) releaseWords(pendingWords.current)
      if (pendingNotes.current) releaseNotes(pendingNotes.current)
      releaseFiles()
      release()
      off()
    }
  }, [])
  useEffect(() => {
    body.current?.scrollTo(0, 0)
    body.current?.focus({ preventScroll: true })
  }, [step])
  const positioned = useRef(false)
  useEffect(() => {
    if (!extension || positioned.current || step !== 'done' || report?.id !== extension.ticket) return
    const row = body.current?.querySelector<HTMLElement>('[data-extension-target]')
    const section = row?.closest('details')
    if (!row || !section) return
    positioned.current = true
    section.open = true
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'center' })
  }, [extension, step, report?.id])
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
      const first = await request('switchArc', { op: 'choose', backup, boostCache })
      if (first.stage !== 'chosen') return back(first.stage === 'error' ? first.message : '')
      pending.current = first.ticket
      if (!mounted.current) return release()
      const result = await request('switchArc', { op: 'inspect', ticket: first.ticket })
      if (result.stage !== 'review') return back(result.stage === 'error' ? result.message : '')
      showPreview(result.preview)
    } catch {
      back('Couldn’t read this folder. Quit Arc and try again.')
    }
  }
  function showPreview(plan: SwitchPreview) {
    pending.current = plan.ticket
    if (!mounted.current) return release()
    const previous = new Map(
      preview?.profiles.map((p) => [p.directory, choice?.profiles.includes(p.id)]),
    )
    const profiles = plan.profiles
      .filter((p) => previous.get(p.directory) ?? !p.previousProfileId)
      .map((p) => p.id)
    // A different sidebar or window backup gives the same source
    // Profile a fresh ID. Keep edits only across an exact match.
    const copyNames: Record<string, string> = {}
    for (const p of plan.profiles) {
      if (!profiles.includes(p.id)) continue
      const old = preview?.profiles.find((row) => row.directory === p.directory && row.name === p.name)
      const name = old && choice?.copyNames?.[old.id]
      if (name !== undefined) copyNames[p.id] = name
    }
    const single = plan.profiles.length === 1 && profiles.length === 1
    review(plan)
    update({
      ticket: plan.ticket,
      profiles,
      copyNames,
      categories: plan.defaults,
      spaceTargets: plan.markdownSpaces?.map(() => (single ? plan.profiles[0].id : '')),
      reopen: false,
      archiveTargets: plan.archiveGroups.map((group) =>
        !group.needsChoice && !plan.markdownSpaces && single ? plan.profiles[0].spaces[0].id : null,
      ),
    })
    show('profiles')
  }
  async function compare(op: SwitchVersionAction, name: string) {
    if (!preview || busy || !name) return
    const selected =
      op === 'sidebar'
        ? preview.sidebarFile
        : ((op === 'windowVersion' ? preview.windowBackup : preview.archiveBackup)?.name ?? 'current')
    if (selected === name) return
    const ticket = preview.ticket
    warn('')
    track(undefined)
    show('scanning')
    try {
      const result = await request('switchArc', { op, ticket, name })
      if (result.stage === 'review') {
        if (!mounted.current || pending.current !== ticket) {
          void request('switchArc', { op: 'cancel', ticket: result.preview.ticket }).catch(() => {})
          return
        }
        showPreview(result.preview)
      } else if (result.stage === 'unchanged') {
        show('profiles')
        warn(result.message)
      } else back(result.stage === 'error' ? result.message : '')
    } catch {
      back('Couldn’t read this saved version. Choose the Arc folder again.')
    }
  }
  const profileCount = (choice?.profiles.length ?? 0) + (choice?.recover?.length ?? 0)
  async function apply() {
    if (!choice || !profileCount || profileCount > 100 || busy || cannotStart) return
    track(undefined)
    show('copying')
    try {
      const submitted = {
        ...choice,
        ...(board.selection && { easels: board.selection }),
        ...(noteExport.selection && { noteExport: noteExport.selection }),
      }
      const result = await request('switchArc', { op: 'apply', choice: submitted })
      board.clear()
      noteExport.clear()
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
    if (step === 'downloads' || step === 'documents') return finishFiles()
    if (step === 'words') return closeWords()
    if (step === 'note-import') return closeNotes()
    if (step === 'easels') return closeBoards()
    release()
    dismiss()
  }
  // Escape backs out of the follow-up review, just like Back and a
  // click outside the card. The next Escape can close the receipt.
  useEffect(() => {
    if (!['words', 'note-import', 'downloads', 'documents', 'easels'].includes(step)) return
    function backToReceipt(e: KeyboardEvent) {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        get().sheet ||
        e.shiftKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      e.preventDefault()
      close()
    }
    document.addEventListener('keydown', backToReceipt)
    return () => document.removeEventListener('keydown', backToReceipt)
  })
  const onlyUnmatched = preview?.profiles.length === 0 && !!preview.recoverable?.length
  const heading =
    step === 'profiles' && onlyUnmatched ? 'Choose Spaces to recover' : switchHeadings[step]
  return (
    <Modal label="Switch from Arc" className={'arc-switch switch-' + step} close={close}>
      {heading && (
        <h2 className="switch-heading" id="switch-heading" key={'heading-' + step}>
          {heading}
        </h2>
      )}
      {(heading || step === 'done') && (
        <ReviewFind
          key={'find-' + (step === 'done' ? report?.id : step)}
          body={body}
          heading={heading}
        />
      )}
      <div
        className="switch-body"
        ref={body}
        tabIndex={-1}
        key={step}
        role={heading ? 'group' : undefined}
        aria-labelledby={heading ? 'switch-heading' : undefined}
      >
        {step === 'done' && !report && extension && <p role="status">Opening saved switch…</p>}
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
            <div className="switch-override">
              <CheckBox
                label="Include cached Boost designs"
                checked={boostCache}
                onChange={() => includeBoosts(!boostCache)}
              />
              <small>
                Reads Arc’s local Boost cache or the Boosts folder in your backup. JavaScript drafts are
                a separate choice.
              </small>
              <CheckBox
                label="Use a separate sidebar backup"
                checked={backup}
                onChange={() => setBackup(!backup)}
              />
              {backup && (
                <small>
                  After choosing the folder, select its saved sidebar JSON or Arc Data Export.md.
                </small>
              )}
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
            <p>
              {onlyUnmatched
                ? 'Arc’s sidebar is readable, but the original Profiles could not be identified.'
                : preview.markdownSpaces
                  ? 'Match your exported Spaces to the Profiles below. Each Profile gets its own browsing data.'
                  : 'Each Profile gets its own browsing data. Spaces that shared a Profile will stay together.'}
              {!preview.setup ? ' Your existing Spaces will stay in place.' : ''}
            </p>
            <SwitchVersions preview={preview} compare={compare} />
            <Warning>{error}</Warning>
            {preview.sidebarSource === 'missing' && (
              <Warning>
                No sidebar found. Each Profile will get an empty Space for its data. Go back to choose a
                separate sidebar backup if you have one.
              </Warning>
            )}
            {preview.sidebarSource === 'markdown' && (
              <Warning>
                The Markdown export has no colors or Profile assignments. A Profile without assigned
                Spaces gets one empty Space.
              </Warning>
            )}
            {preview.sidebarSource === 'backup' && (
              <p className="switch-fine">
                Using your separate sidebar backup. Check that the Spaces match these Profile folders
                before continuing.
              </p>
            )}
            {preview.profiles.map((p) => (
              <ProfileRow
                appearance={choice.categories.includes('preferences') ? preview.appearance : undefined}
                p={preview.markdownSpaces ? { ...p, spaces: assignedSpaces(preview, choice, p) } : p}
                key={p.id}
                selected={choice.profiles.includes(p.id)}
                duplicate={!!duplicate && duplicate(p)}
                previousName={
                  p.previousProfileId
                    ? owners.find((owner) => owner.id === p.previousProfileId)?.name
                    : undefined
                }
                copyName={choice.copyNames?.[p.id]}
                rename={(name) => {
                  const copyNames = { ...choice.copyNames }
                  if (name === undefined) delete copyNames[p.id]
                  else copyNames[p.id] = name
                  update({ ...choice, copyNames })
                }}
                toggle={() => {
                  const profiles = change(choice.profiles, p.id)
                  const removedShortcuts = new Set(
                    profiles.includes(p.id) ? [] : p.searchShortcuts?.map((site) => site.id),
                  )
                  const removedRules = new Set(
                    profiles.includes(p.id) ? [] : p.contentRules?.map((rule) => rule.id),
                  )
                  const available = new Set(
                    preview.profiles
                      .filter((p) => profiles.includes(p.id))
                      .flatMap((p) => p.spaces.map((s) => s.id)),
                  )
                  update({
                    ...choice,
                    profiles,
                    copyNames: Object.fromEntries(
                      Object.entries(choice.copyNames ?? {}).filter(([id]) => profiles.includes(id)),
                    ),
                    resumePins:
                      choice.resumePins &&
                      Object.fromEntries(
                        Object.entries(choice.resumePins).filter(([id]) => profiles.includes(id)),
                      ),
                    contentRules: choice.contentRules?.filter((id) => !removedRules.has(id)),
                    pausedSearches: choice.pausedSearches?.filter((id) => !removedShortcuts.has(id)),
                    littleSites: profiles.includes(p.id)
                      ? choice.littleSites
                      : choice.littleSites?.filter((site) => !p.littleSites?.includes(site)),
                    captureTarget:
                      choice.captureTarget && !profiles.includes(choice.captureTarget)
                        ? null
                        : choice.captureTarget,
                    boostScripts: undefined,
                    boostCSS: undefined,
                    boostTarget:
                      choice.boostTarget && profiles.includes(choice.boostTarget)
                        ? choice.boostTarget
                        : undefined,
                    bookmarkBackups: choice.bookmarkBackups?.filter((id) => profiles.includes(id)),
                    reviewCookieProfiles: choice.reviewCookieProfiles?.filter((id) =>
                      profiles.includes(id),
                    ),
                    preloadProfiles: choice.preloadProfiles?.filter((id) => profiles.includes(id)),
                    defaultSearchProfiles: choice.defaultSearchProfiles?.filter((id) =>
                      profiles.includes(id),
                    ),
                    spaceTargets: choice.spaceTargets?.map((target) =>
                      target && !profiles.includes(target) ? '' : target,
                    ),
                    archiveTargets: choice.archiveTargets?.map((target) =>
                      target && available.has(target) ? target : null,
                    ),
                  })
                }}
              />
            ))}
            {preview.recoverable?.length && (
              <>
                <p className="switch-fine">
                  <strong>Spaces with an unknown Profile</strong>
                  <br />
                  Each Space you choose gets a separate new Profile. Only its web links, folders, splits
                  and appearance come over.
                </p>
                <section className="switch-card switch-list">
                  {reviewNames(preview.recoverable).map(({ entry: space, label }, i) => (
                    <CheckBox
                      key={space.id}
                      checked={!!choice.recover?.includes(space.id)}
                      onChange={() =>
                        update({ ...choice, recover: change(choice.recover ?? [], space.id) })
                      }
                      label={
                        <Swatch
                          space={space}
                          label={label}
                          index={i}
                          appearance={
                            choice.profiles.length && choice.categories.includes('preferences')
                              ? preview.appearance
                              : undefined
                          }
                        />
                      }
                    />
                  ))}
                </section>
                {profileCount > 100 && (
                  <Warning>
                    Choose up to 100 Profiles, including the Spaces you recover separately.
                  </Warning>
                )}
              </>
            )}
            {preview.markdownSpaces && (
              <>
                <p className="switch-fine">
                  <strong>Match your exported Spaces</strong>
                  <br />
                  Matching Favorites will be shared. Different lists stay in a Favorites folder in each
                  Space.
                </p>
                {reviewNames(preview.markdownSpaces).map(({ entry: space, label }, i) => (
                  <label className="switch-select switch-assignment" key={space.id}>
                    <span>
                      <strong>{label}</strong>
                      <small>
                        {[
                          quantity(space.favorites, 'Favorite'),
                          quantity(space.pins, 'pin'),
                          quantity(space.today, 'Today tab'),
                        ].join(' · ')}
                      </small>
                    </span>
                    <select
                      aria-label={'Profile for ' + label}
                      value={
                        choice.spaceTargets?.[i] === null ? 'skip' : (choice.spaceTargets?.[i] ?? '')
                      }
                      onChange={(e) => {
                        const spaceTargets = [...choice.spaceTargets!]
                        spaceTargets[i] = e.target.value === 'skip' ? null : e.target.value
                        update({
                          ...choice,
                          spaceTargets,
                          archiveTargets: choice.archiveTargets?.map(() => null),
                        })
                      }}
                    >
                      <option value="" disabled>
                        Choose Profile
                      </option>
                      {preview.profiles
                        .filter((p) => choice.profiles.includes(p.id))
                        .map((p) => (
                          <option value={p.id} key={p.id}>
                            {switchCopyName(p, choice)} · {p.directory}
                          </option>
                        ))}
                      <option value="skip">Leave out</option>
                    </select>
                  </label>
                ))}
              </>
            )}
            <Notes items={preview.problems} />
          </>
        )}
        {step === 'options' && choice && preview && (
          <Options
            preview={preview}
            choice={choice}
            update={update}
            board={board}
            noteExport={noteExport}
          />
        )}
        {step === 'done' && report && reports.length > 1 && (
          <label className="switch-select switch-receipt">
            <span>Saved switches</span>
            <select
              value={report.id}
              onChange={(event) => {
                setMessage('')
                setLastProfile(undefined)
                finish(storedReports.find((r) => r.id === event.target.value))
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
            extension={extension}
            key={report.id}
            report={report}
            openReading={(profileId) => {
              const target = get().data.spaces.find((s) => s.profileId === profileId)
              if (!target) return
              close()
              focusSpace(target.id)
              showArticles(profileId)
            }}
            summary={message}
            initialProfile={lastProfile}
            reviewWords={(preview) => {
              pendingWords.current = preview
              setLastProfile(preview.profileId)
              setWords({ preview, selected: new Set() })
              setMessage('')
              warn('')
              show('words')
            }}
            reviewNotes={(plan) => {
              pendingNotes.current = plan.ticket
              setLastProfile(plan.profileId)
              setNotes({ ...plan, targets: plan.items.map((item) => item.target) })
              setMessage('')
              warn('')
              show('note-import')
            }}
            reviewDocuments={(plan) => {
              checkingFiles.current = () => releaseDocuments(plan.ticket)
              setLastProfile(plan.profileId)
              setFiles({ ...plan, selected: new Set<string>() })
              setMessage('')
              warn('')
              show('documents')
            }}
            reviewDownloads={(plan) => {
              checkingFiles.current = () => {
                void request('reconnectDownloads', { profileId: plan.profileId, op: 'cancel' }).catch(
                  () => {},
                )
              }
              setLastProfile(plan.profileId)
              setFiles(reviewFiles(plan))
              show('downloads')
            }}
            review={(value, profileId) => {
              setLastProfile(profileId)
              setBoards(value)
              setMessage('')
              warn('')
              show('easels')
            }}
          />
        )}
        {step === 'documents' && files && !('folder' in files) && report && (
          <ReviewDocumentFiles
            plan={files}
            name={report.profiles.find((p) => p.id === files.profileId)?.name ?? 'this Profile'}
            update={setFiles}
            saving={saving}
          />
        )}
        {step === 'downloads' && files && 'folder' in files && report && (
          <ReviewDownloads
            plan={files}
            name={report.profiles.find((p) => p.id === files.profileId)?.name ?? 'this Profile'}
            update={setFiles}
            saving={saving}
          />
        )}
        {step === 'words' && words && (
          <>
            <WordReview selection={words} update={setWords} saving={saving} />
            <Warning>{error}</Warning>
          </>
        )}
        {step === 'note-import' && notes && report && (
          <>
            <ReviewNotes
              plan={notes}
              profiles={matchedProfiles(report)}
              update={setNotes}
              saving={saving}
            />
            <Warning>{error}</Warning>
          </>
        )}
        {step === 'easels' && boards && report && (
          <>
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
                      {boards.selection.recovered?.includes(doc.id) && ' · From HTML'}
                      {boards.selection.imageBoards?.includes(doc.id) && ' · Image only'}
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
                    {matchedProfiles(report).map((p) => (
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
        {step === 'profiles' &&
          choice &&
          (choice.profiles.length > 0 && choice.spaceTargets?.includes('') ? (
            <button
              className="switch-link"
              onClick={() => {
                const next = Array.from(
                  body.current?.querySelectorAll<HTMLSelectElement>('.switch-assignment select') ?? [],
                ).find((select) => !select.value)
                next?.focus()
                next?.scrollIntoView({ block: 'center' })
              }}
            >
              Match {quantity(choice.spaceTargets.filter((id) => !id && id !== null).length, 'Space')}
            </button>
          ) : (
            <small>{quantity(profileCount, 'Profile')} selected</small>
          ))}
        {step === 'options' &&
          (board.blocked ? (
            <button
              className="switch-link"
              onClick={() => {
                const notice = body.current?.querySelector<HTMLElement>('[data-picture-limit]')
                notice?.focus()
                notice?.scrollIntoView({ block: 'center' })
              }}
            >
              {board.oversize ? 'Review picture limit' : 'Review images'}
            </button>
          ) : (
            <small>
              <LockKeyhole size={12} /> {board.progress ? 'Preparing pictures…' : 'Local copy'}
            </small>
          ))}
        <i className="spacer" />
        {step === 'words' && words ? (
          <>
            <button className="secondary" disabled={saving} onClick={closeWords}>
              Back
            </button>
            <button className="primary" disabled={saving || !words.selected.size} onClick={addWords}>
              {saving ? 'Saving…' : wordAction(words.selected.size)}
            </button>
          </>
        ) : step === 'note-import' && notes ? (
          <>
            <button className="secondary" disabled={saving} onClick={closeNotes}>
              Back
            </button>
            <button
              className="primary"
              disabled={saving || !notes.targets.some(Boolean)}
              onClick={saveNotes}
            >
              {saving ? 'Saving…' : 'Import ' + quantity(notes.targets.filter(Boolean).length, 'Note')}
            </button>
          </>
        ) : step === 'easels' ? (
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
        ) : (step === 'downloads' || step === 'documents') && files ? (
          <>
            <small role="status">
              {files.selected.size.toLocaleString()} of {files.files.length.toLocaleString()} selected
            </small>
            <button className="secondary" disabled={saving} onClick={close}>
              Cancel
            </button>
            <button className="primary" disabled={saving || !files.selected.size} onClick={saveFiles}>
              {saving ? 'Reconnecting…' : 'Reconnect Selected'}
            </button>
          </>
        ) : step === 'done' ? (
          <>
            <button className="switch-link" aria-label="Find in switch" onClick={() => switchFind()}>
              Find in receipt
            </button>
            <button className="primary" onClick={close}>
              Done
            </button>
          </>
        ) : (
          <>
            <button
              className="secondary"
              disabled={preparing || (busy && progress?.stage === 'finishing')}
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
                disabled={!profileCount || profileCount > 100 || choice?.spaceTargets?.includes('')}
                onClick={() => show('options')}
              >
                Continue
              </button>
            )}
            {step === 'options' && (
              <button className="primary" disabled={cannotStart} onClick={apply}>
                Start Switch
              </button>
            )}
          </>
        )}
      </footer>
    </Modal>
  )
}
