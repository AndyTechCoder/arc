import { type CSSProperties, useEffect, useState } from 'react'
import { settings } from '../browser/actions'
import { archivePeriod } from '../../shared/workspace'
import { springTiming } from '../../shared/spring'
import { Check, Heart, X } from 'lucide-react'
import type { BuildNotice } from '../../shared/updates'
import { request, useUI, notifyError, patchWorkspace, update } from '../store'

const motion = {
  '--offer-open': springTiming(0.352, 0.716, 0.44),
  '--offer-close': springTiming(0.226, 0.897, 0.22),
} as CSSProperties

export function BuildBanner() {
  const notice = useUI((s) => s.buildNotice)
  const education = useUI((s) => s.archiveEducation)
  const present = useUI((s) => !!education && s.data.profiles.some((p) => p.id === education.profileId))
  if (education && present) {
    const dismiss = () =>
      update((s) => {
        s.archiveEducation = undefined
      })
    return (
      <div className="build-banner build-offer open archive-education" style={motion} role="status">
        <strong>Auto-Archive</strong>
        <p>
          Arc archives tabs that you haven’t used in the past{' '}
          <span>{archivePeriod(education.hours)}</span>. You can adjust this in{' '}
          <button
            className="archive-settings"
            onClick={() => {
              dismiss()
              settings('Profiles/Profile/' + education.profileId)
            }}
          >
            Settings
          </button>
          .
        </p>
        <button className="archive-done" onClick={dismiss}>
          Got It
        </button>
      </div>
    )
  }
  if (!notice) return null
  return <BuildOffer key={notice.kind + '-' + notice.number} notice={notice} />
}

function BuildOffer({ notice }: { notice: BuildNotice }) {
  const installed = notice.kind === 'updated'
  const [pointing, point] = useState(false)
  const [expanded, expand] = useState(false)
  const [keyboard, focus] = useState(false)
  const enabled = useUI((s) => s.data.settings.autoCheckUpdates)
  useEffect(() => {
    if (!pointing) {
      expand(false)
      return
    }
    const timer = setTimeout(() => expand(true), 300)
    return () => clearTimeout(timer)
  }, [pointing])
  const open = expanded || keyboard
  function perform(action: 'open' | 'dismiss') {
    void request('buildAction', { ...notice, action }).catch(notifyError)
  }
  const dismiss = (
    <button className="build-close" aria-label="Dismiss update" onClick={() => perform('dismiss')}>
      <X size={13} strokeWidth={2.4} />
    </button>
  )
  if (installed)
    return (
      <div className="build-banner build-installed" role="status">
        <button className="build-summary" onClick={() => perform('open')}>
          <span className="build-heart" aria-hidden>
            <Heart size={14} strokeWidth={1.3} fill="currentColor" />
          </span>
          <div>
            <strong>Updated!</strong>
            <small>See What’s New</small>
          </div>
        </button>
        {dismiss}
      </div>
    )
  const name = notice.kind === 'available' ? 'New Arc Version Available' : 'Latest Desktop Build'
  return (
    <div
      className={'build-banner build-offer' + (open ? ' open' : '')}
      role="status"
      style={motion}
      onMouseEnter={() => point(true)}
      onMouseLeave={() => point(false)}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) focus(true)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          e.currentTarget.querySelector<HTMLButtonElement>('.build-message')?.focus()
          focus(false)
          expand(false)
        }
      }}
    >
      <button className="build-message" aria-expanded={open} onClick={() => perform('open')}>
        <span className="truncate">{name}</span>
      </button>
      <div className="build-offer-options" inert={!open}>
        <label>
          <input
            type="checkbox"
            checked={!!enabled}
            onChange={(event) => {
              const checked = event.target.checked
              patchWorkspace((d) => {
                d.settings.autoCheckUpdates = checked
              })
            }}
          />
          <Check size={10} strokeWidth={3.2} aria-hidden />
          Automatic Checks
        </label>
        <button className="build-view" onClick={() => perform('open')}>
          <span>View Build {notice.number}</span>
        </button>
      </div>
      {dismiss}
    </div>
  )
}
