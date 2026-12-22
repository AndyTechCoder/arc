import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { ChevronDown, EllipsisVertical } from 'lucide-react'
import type { Profile } from '../../shared/types'
import { activeSiteRule, activeSites, maxActiveSites, maxSiteLength } from '../../shared/activeSites'
import { Favicon } from '../common/Icons'
import { notifyError, request, useUI } from '../store'
import { editProfile, Row } from './Rows'

const heading = 'Always keep these sites active'
const summary = "Sites you add will always stay active and memory won't be freed up from them"
const tabs = ['Add current sites', 'Add sites manually'] as const
const shown = 5

function SiteDialog({
  profile,
  editing,
  close,
}: {
  profile: Profile
  editing: string
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(editing)
  const [current, update] = useState<string[]>()
  const [manual, choose] = useState<boolean | undefined>(editing ? true : undefined)
  const [checked, select] = useState<string[]>([])
  const focused = useUI((s) => s.focused)
  const id = profile.id
  const sites = profile.activeSites ?? []
  const available = current?.filter((site) => !sites.includes(site)) ?? []
  const rule = activeSiteRule(value)
  const error =
    value.length > maxSiteLength
      ? 'Please enter a shorter URL'
      : !rule && value.trim()
        ? 'Invalid URL'
        : rule && rule !== editing && sites.includes(rule)
          ? 'This site has already been added.'
          : ''
  const adding = manual ? (rule ? [rule] : []) : available.filter((name) => checked.includes(name))
  const stale = !!editing && !sites.includes(editing)
  const overflow = !editing && adding.length + sites.length > maxActiveSites
  const disabled =
    !adding.length || stale || overflow || (manual && !!error) || (editing && editing === rule)
  const title = editing ? 'Edit site' : 'Add sites'
  useEffect(() => {
    if (editing || !focused) return
    let cancelled = false
    void request('activeSiteChoices', { profileId: id }).then(
      (entries) => {
        if (cancelled) return
        const choices = activeSites(entries)
        update(choices)
        choose((v) => v ?? !choices.some((site) => !profile.activeSites?.includes(site)))
      },
      (e) => {
        if (cancelled) return
        notifyError(e)
        choose(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [editing, id, focused, profile.activeSites])
  const ready = manual !== undefined
  useEffect(() => {
    if (!ready) return
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [ready])
  function save() {
    if (disabled) return
    editProfile(id, (p) => {
      const before = p.activeSites ?? []
      if (editing && !before.includes(editing)) return
      const next = new Set(before.filter((s) => s !== editing))
      for (const rule of adding) next.add(rule)
      if (next.size <= maxActiveSites) p.activeSites = [...next]
    })
    close()
  }
  return (
    <dialog
      className="ws-active-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <h2>{title}</h2>
        {!editing && (
          <div role="tablist" aria-label="Add sites">
            {tabs.map((name, i) => (
              <button
                type="button"
                key={name}
                role="tab"
                aria-selected={!!i === manual}
                tabIndex={!!i === manual ? 0 : -1}
                onClick={() => choose(!!i)}
                onKeyDown={(e) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
                  e.preventDefault()
                  const next = e.key === 'Home' ? false : e.key === 'End' ? true : !manual
                  choose(next)
                  ref.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[Number(next)]?.focus()
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {manual ? (
          <div className="ws-active-manual">
            {!editing && <p>{summary}</p>}
            <label>
              Site
              <input
                autoComplete="off"
                autoFocus={!!editing}
                spellCheck={false}
                aria-invalid={!!error}
                value={value}
                onChange={(e) => setValue(e.currentTarget.value)}
                placeholder="example.com"
                aria-describedby="active-rule-help"
              />
            </label>
            <div className="ws-detail" id="active-rule-help">
              {error || 'Include subdomains with example.com or match one host with .example.com.'}
            </div>
          </div>
        ) : (
          <div className="ws-active-choices">
            {available.length ? (
              available.map((site) => (
                <label key={site}>
                  <input
                    type="checkbox"
                    checked={checked.includes(site)}
                    onChange={(e) => {
                      const on = e.currentTarget.checked
                      select((old) => (on ? [...old, site] : old.filter((s) => s !== site)))
                    }}
                  />
                  <Favicon url={'https://' + site} />
                  <bdi className="truncate">{site}</bdi>
                </label>
              ))
            ) : (
              <p>No sites currently available. Visit a site to add it to this list.</p>
            )}
          </div>
        )}
        {(stale || overflow) && (
          <div role="alert">
            {stale ? 'This entry was removed in another window.' : 'Remove some sites to make room.'}
          </div>
        )}
        <div className="ws-actions">
          <button type="button" className="ws-button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="ws-button main" disabled={!!disabled}>
            {editing ? 'Save' : 'Add'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export function ActiveSites({ profile }: { profile: Profile }) {
  const [editing, edit] = useState<string>()
  const [expanded, expand] = useState(false)
  const list = [...(profile.activeSites ?? [])].reverse()
  async function menu(e: MouseEvent<HTMLButtonElement>, site: string) {
    const box = e.currentTarget.getBoundingClientRect()
    const result = await request('menu', {
      point: { x: box.left, y: box.bottom + 2 },
      items: [
        { label: 'Edit', id: 'edit' },
        { label: 'Remove', id: 'remove' },
      ],
    })
    if (result === 'edit') edit(site)
    if (result === 'remove')
      editProfile(profile.id, (p) => {
        const rest = p.activeSites?.filter((s) => s !== site)
        if (rest?.length) p.activeSites = rest
        else delete p.activeSites
      })
  }
  function entry(name: string) {
    return (
      <div key={name} className="ws-active-row" role="listitem">
        <bdi className="ws-name truncate" title={name}>
          {name}
        </bdi>
        <button
          className="ws-round"
          title="More actions"
          aria-label={'More actions for ' + name}
          onClick={(e) => void menu(e, name)}
        >
          <EllipsisVertical size={18} />
        </button>
      </div>
    )
  }
  return (
    <>
      <Row label={heading} detail={summary}>
        <button
          className="ws-button"
          disabled={list.length >= maxActiveSites}
          aria-label={'Add to the "always keep these sites active" list'}
          onClick={() => edit('')}
        >
          Add
        </button>
      </Row>
      <div className="ws-active-sites">
        {list.length ? (
          <div role="list" aria-label={heading}>
            {list.slice(0, shown).map(entry)}
          </div>
        ) : (
          <div className="ws-detail">No sites added</div>
        )}
        {list.length > shown && (
          <>
            <button className="ws-row" aria-expanded={expanded} onClick={() => expand(!expanded)}>
              <span className="ws-name">Additional sites</span>
              <ChevronDown size={18} style={{ rotate: expanded ? '180deg' : '0deg' }} />
            </button>
            {expanded && (
              <div role="list" aria-label="Additional sites">
                {list.slice(shown).map(entry)}
              </div>
            )}
          </>
        )}
        {editing !== undefined && (
          <SiteDialog editing={editing} close={() => edit(undefined)} profile={profile} />
        )}
      </div>
    </>
  )
}
