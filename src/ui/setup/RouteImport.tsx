import { useState } from 'react'
import { ArrowRight, Route } from 'lucide-react'
import {
  importRoutes,
  profileRouteOptions,
  routeChoice,
  suggestRoutes,
  type RoutePlan,
} from '../../shared/arcRoutes'
import { textIcon } from '../../shared/symbols'
import { dismiss, hidePanel, notifyError, organize, toast, useUI } from '../store'
import { Modal } from '../common/Controls'

// Keep even a large import from building a menu for every Space times
// every route at once. Choices are indexed in the original file order.
const pageSize = 20

export function RouteImport({
  file,
  plan,
  choose,
}: {
  file: string
  plan: RoutePlan
  choose: () => void
}) {
  const spaces = useUI((s) => s.data.spaces)
  const profiles = useUI((s) => s.data.profiles)
  const suggestions = suggestRoutes(plan, spaces)
  const [values, setValues] = useState(suggestions)
  const [start, setStart] = useState(0)
  const names = new Map(profiles.map((p) => [p.id, p.name]))
  const options = spaces.map((space) => ({
    id: space.id,
    label:
      [textIcon(space.icon), space.name].filter(Boolean).join(' ') + ' · ' + names.get(space.profileId),
  }))
  const unique = new Set<string>()
  const repeated = new Set<string>()
  for (const { label } of options) {
    if (unique.has(label)) repeated.add(label)
    unique.add(label)
  }
  for (const [i, option] of options.entries())
    if (repeated.has(option.label)) option.label += ' (' + (i + 1) + ')'
  const labels = new Map(options.map((o) => [o.id, o.label]))
  for (const { id, label } of options) labels.set(routeChoice(id, true), 'Little Arc · ' + label)
  const targets = new Set(['little', 'current', ...labels.keys()])
  const regularProfiles = profileRouteOptions(profiles, spaces, false)
  const littleProfiles = profileRouteOptions(profiles, spaces, true)
  for (const option of [...regularProfiles, ...littleProfiles])
    if (!option.disabled) targets.add(option.value)
  const choices = values.map((v) => (targets.has(v) ? v : ''))
  const chosen = choices.filter(Boolean).length
  const hasDefault = plan.entries.at(-1)?.match === 'default'
  const total = plan.entries.length - (hasDefault ? 1 : 0)
  const end = Math.min(total, start + pageSize)
  function renderRow(i: number) {
    const rule = plan.entries[i]
    const fallback = rule.match === 'default'
    const title = fallback ? 'Default destination' : rule.pattern
    const original =
      typeof rule.target === 'object'
        ? (labels.get(suggestions[i]) ??
          (rule.target.inLittleArc ? 'Little Arc · ' : '') +
            ('directory' in rule.target
              ? rule.target.directory
              : 'Arc Space ' + rule.target.space.slice(0, 8)))
        : rule.target === 'little'
          ? 'Little Arc'
          : 'Most Recent Space'
    return (
      <div className="import-summary-row" key={i}>
        <span className="import-name">
          <small>
            {fallback
              ? 'Links from other apps'
              : rule.match === 'contains'
                ? 'URL contains'
                : 'URL is equal to'}
          </small>
          <bdi dir="ltr">{title}</bdi>
          <small>Arc → {original}</small>
        </span>
        <ArrowRight aria-hidden size={14} />
        <select
          aria-label={'Destination for ' + title}
          value={choices[i]}
          onChange={(e) => {
            const value = e.currentTarget.value
            setValues((before) => before.map((v, j) => (j === i ? value : v)))
          }}
        >
          <option value="">Skip</option>
          <option value="current">Most Recent Space</option>
          <optgroup label="Open in Space">
            {options.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </optgroup>
          <option value="little">Little Arc</option>
          {typeof rule.target === 'object' && 'directory' in rule.target && (
            <optgroup label={rule.target.inLittleArc ? 'Little Arc with Profile' : 'Open in Profile'}>
              {(rule.target.inLittleArc ? littleProfiles : regularProfiles).map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          )}
          {typeof rule.target === 'object' && rule.target.inLittleArc && (
            <optgroup label="Little Arc using the Profile in">
              {options.map(({ id, label }) => (
                <option key={id} value={routeChoice(id, true)}>
                  Little Arc · {label}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
    )
  }
  function apply() {
    if (!chosen) return
    try {
      let count = 0
      organize('Import Routes', (d) => {
        count = importRoutes(d.data, plan, choices)
        hidePanel(d)
      })
      toast(count === 1 ? 'Imported 1 route' : 'Imported ' + count + ' routes')
    } catch (e) {
      notifyError(e)
    }
  }
  return (
    <Modal label="Import Routes" className="import routes-import">
      <Route size={30} />
      <h2>Import Air Traffic Control routes</h2>
      <div className="row source-label">
        <b className="truncate">{file}</b>
        {plan.skipped > 0 && <span>{plan.skipped} unsupported</span>}
      </div>
      {plan.entries.length ? (
        <>
          <p>Check each destination. Choose Skip to leave a route out.</p>
          {total > 0 && (
            <div className="import-summary" key={start}>
              {plan.entries.slice(start, end).map((_, row) => renderRow(start + row))}
            </div>
          )}
          {hasDefault && <div className="route-fallback">{renderRow(total)}</div>}
          {total > pageSize && (
            <div className="row route-pages">
              <button
                className="secondary"
                disabled={start === 0}
                onClick={() => setStart(start - pageSize)}
              >
                Previous
              </button>
              <span aria-live="polite">
                {start + 1}–{end} of {total}
              </span>
              <button className="secondary" disabled={end === total} onClick={() => setStart(end)}>
                Next
              </button>
            </div>
          )}
          <p className="import-tip">
            The first match wins. Imported routes go above existing routes.{' '}
            {hasDefault && 'Skip the default to keep your current one.'}
          </p>
        </>
      ) : (
        <p>This file has no supported Air Traffic Control routes.</p>
      )}
      <div className="actions">
        <button className="secondary" onClick={dismiss}>
          Cancel
        </button>
        {plan.entries.length ? (
          <button className="primary" disabled={!chosen} onClick={apply}>
            Import {chosen || ''} {chosen === 1 ? 'Route' : 'Routes'}
          </button>
        ) : (
          <button className="primary" onClick={choose}>
            Choose Another File…
          </button>
        )}
      </div>
    </Modal>
  )
}
