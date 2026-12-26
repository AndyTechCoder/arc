import { type CSSProperties, useEffect, useState } from 'react'
import { execute, settings } from '../browser/actions'
import { SystemSymbol } from '../common/SystemSymbol'
import { archivePeriod } from '../../shared/workspace'
import { springTiming } from '../../shared/spring'
import { Check, Gift, Gauge, X } from 'lucide-react'
import type { BuildNotice } from '../../shared/updates'
import { request, useUI, notifyError, patchWorkspace, update, current, present } from '../store'
import { useBlockers } from '../common/Blockers'
import { blockerCombination } from '../../shared/contentBlocking'

const motion = {
  '--offer-open': springTiming(0.352, 0.716, 0.44),
  '--offer-close': springTiming(0.226, 0.897, 0.22),
  '--offer-press': springTiming(0.21, 0.65, 0.24),
} as CSSProperties

export function BuildBanner() {
  const notice = useUI((s) => s.buildNotice)
  const education = useUI((s) => s.archiveEducation)
  const exists = useUI((s) => !!education && s.data.profiles.some((p) => p.id === education.profileId))
  const regular = useUI((s) => s.options.mode === 'browser' && !s.intro)
  if (education && exists) {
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
  if (!notice) return regular ? <BlockerOffer /> : null
  return <BuildOffer key={notice.kind + '-' + notice.number} notice={notice} />
}

function BlockerOffer() {
  const profile = useUI((s) => current(s).profile)
  const prefs = useUI((s) => s.data.settings)
  const { id, name, useExtensionBlocker } = profile
  const items = useBlockers([id])[id] ?? []
  const combination = blockerCombination(prefs, useExtensionBlocker, items)
  if (!combination || combination === profile.dismissedBlockers) return null
  return (
    <div className="build-banner build-offer blocker-offer" style={motion}>
      <button
        className="blocker-message"
        onClick={() =>
          present({ kind: 'blockers', row: { profile: { id, name, useExtensionBlocker }, items } })
        }
      >
        <span className="blocker-gauge" aria-hidden>
          <SystemSymbol name="blockerGauge">
            <Gauge size={17} strokeWidth={1.7} />
          </SystemSymbol>
        </span>
        <span>
          <strong className="truncate">Speed up Arc</strong>
          <small className="truncate">Takes ten seconds</small>
        </span>
      </button>
      <button
        className="build-close"
        aria-label="Dismiss ad blocker suggestion"
        onClick={() =>
          patchWorkspace((data) => {
            const target = data.profiles.find((p) => p.id === id)
            if (target) target.dismissedBlockers = combination
          })
        }
      >
        <SystemSymbol name="emptyFavoriteDismiss">
          <X size={12} strokeWidth={2.35} />
        </SystemSymbol>
      </button>
    </div>
  )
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
      <SystemSymbol name="emptyFavoriteDismiss">
        <X size={12} strokeWidth={2.35} />
      </SystemSymbol>
    </button>
  )
  if (installed)
    return (
      <div className="build-banner build-offer open build-installed" role="status" style={motion}>
        <div className="build-caption">Update Complete!</div>
        {dismiss}
        <button className="build-summary" onClick={() => perform('open')}>
          <span aria-hidden>
            <SystemSymbol name="buildHeart">
              <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0Zm0 12.2c.4-.2 4.5-2.8 4.5-5.3 0-2.7-3.1-3.4-4.5-1.4-1.4-2-4.5-1.3-4.5 1.4 0 2.5 4.1 5.1 4.5 5.3Z"
                />
              </svg>
            </SystemSymbol>
          </span>
          <span className="truncate">See What’s New</span>
        </button>
        <button className="build-gift" onClick={() => execute('shareArc')}>
          <span aria-hidden>
            <SystemSymbol name="buildGift">
              <Gift size={14} strokeWidth={1.6} />
            </SystemSymbol>
          </span>
          <span className="truncate">Gift Arc</span>
        </button>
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
          <span className="build-face">
            <span>View Build {notice.number}</span>
          </span>
        </button>
      </div>
      {dismiss}
    </div>
  )
}
