import { ArrowUp, Heart, X } from 'lucide-react'
import { request, useUI, notifyError } from '../store'

export function BuildBanner() {
  const notice = useUI((s) => s.buildNotice)
  if (!notice) return null
  const installed = notice.kind === 'updated'
  const title = installed
    ? 'Updated!'
    : notice.kind === 'available'
      ? 'New Arc Version Available'
      : 'Latest Desktop Build'
  const perform = (action: 'open' | 'dismiss') => {
    void request('buildAction', { ...notice, action }).catch(notifyError)
  }
  return (
    <div className="build-banner" role="status">
      <button className="build-message" onClick={() => perform('open')} title={title}>
        <span className={installed ? 'build-heart' : ''} aria-hidden>
          {installed ? (
            <Heart size={14} strokeWidth={1.3} fill="currentColor" />
          ) : (
            <ArrowUp size={16} strokeWidth={2.6} />
          )}
        </span>
        <div>
          <strong className="truncate">{title}</strong>
          <small>{installed ? 'See What’s New' : 'View Build ' + notice.number}</small>
        </div>
      </button>
      <button className="build-close" aria-label="Dismiss update" onClick={() => perform('dismiss')}>
        <X size={13} strokeWidth={2.4} />
      </button>
    </div>
  )
}
