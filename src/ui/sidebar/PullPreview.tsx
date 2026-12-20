import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CircleDot,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  MessageSquare,
  X,
} from 'lucide-react'
import { previewAge } from '../../shared/preview'
import type { PullDetails } from '../../shared/pulls'
import { tabById } from '../../shared/workspace'
import { dismiss, get, request, useUI } from '../store'
import { focusTab, openURL } from '../browser/navigation'

const opinions = {
  approved: ['Approved', 'open'],
  changes: ['Changes requested', 'closed'],
  requested: ['Review requested', 'waiting'],
  commented: ['Commented', 'draft'],
} as const

function Reviews({ info, url }: { info: PullDetails; url: string }) {
  const [expanded, toggle] = useState(false)
  const reviews = info.reviews
  if (!reviews.length && !info.moreReviews) return null
  const decisions = reviews[0]?.state
  const [label, tone] = decisions ? opinions[decisions] : ['View all reviews', 'draft']
  if (info.moreReviews)
    return (
      <button className="row" onClick={() => openURL(url)}>
        View all reviews on GitHub
      </button>
    )
  return (
    <>
      <button className="row pull-disclosure" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <span className={tone}>{label}</span>
        <span className="spacer" />
        {reviews.length} reviewer{reviews.length === 1 ? '' : 's'}
        <ChevronDown size={13} />
      </button>
      {expanded && (
        <div className="review-list">
          {reviews.map((entry) => (
            <button
              key={entry.name}
              className="row"
              onClick={() => openURL(entry.id ? url + '#pullrequestreview-' + entry.id : url)}
            >
              <span className="truncate">{entry.name.replace(/^team\//, '')}</span>
              <span className="spacer" />
              <span className={opinions[entry.state][1]}>{opinions[entry.state][0]}</span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

export function PullPreview({ id }: { id: string }) {
  const s = useUI()
  const pull = tabById(s.data, id)?.pull
  const [info, result] = useState<PullDetails | null>()
  const [allFailures, showAll] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const anchor = s.anchor
  useLayoutEffect(() => {
    const el = panel.current
    if (!anchor || !el) return
    // Move up only as the expanded card approaches the window edge.
    function place() {
      if (el && anchor)
        el.style.top =
          Math.max(8, Math.min(anchor.y + anchor.height / 2 - 85, innerHeight - el.offsetHeight - 8)) +
          'px'
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  }, [anchor])
  useEffect(() => {
    if (!pull) {
      if (get().panel?.kind === 'pull') dismiss()
      return
    }
    let canceled = false
    result(undefined)
    showAll(false)
    void request('pullDetails', id)
      .then((v) => {
        if (!canceled) result(v)
      })
      .catch(() => {
        if (!canceled) result(null)
      })
    return () => {
      canceled = true
    }
  }, [id, pull])
  if (!pull || !s.anchor) return null
  const state = info?.state ?? (pull.draft ? 'draft' : 'open')
  const Icon = state === 'merged' ? GitMerge : state === 'closed' ? GitPullRequestClosed : GitPullRequest
  const failures = info?.checks?.filter((v) => v.result === 'failure') ?? []
  const waiting = info?.checks?.some((v) => v.result === 'waiting')
  const count = info?.comments ?? pull.comments
  const sidebar =
    document.querySelector('.sidebar')?.getBoundingClientRect().right ?? s.layout.sidebarWidth
  const width = Math.min(308, innerWidth - 16)
  return (
    <div
      ref={panel}
      className="tab-preview pull-preview"
      role="dialog"
      aria-label="Pull request"
      style={{
        width,
        left: Math.min(innerWidth - width - 8, sidebar + 3),
      }}
    >
      <div className="pull-content">
        <div className="pull-heading">
          <button className="pull-summary" onClick={() => focusTab(id)}>
            <div className="row">
              <Icon size={14} className={state} />
              <span className="truncate">
                {pull.repo} <b>#{pull.number}</b>
              </span>
            </div>
            <strong>{pull.title}</strong>
            <div className="row">
              <span className="truncate">{pull.author}</span>
              <span>·</span>
              {previewAge(pull.updated)}
              <i className="spacer" />
            </div>
          </button>
          <button
            className="row pull-comments"
            aria-label={'Show comments, ' + count}
            onClick={() => openURL(pull.url + '#discussion_bucket')}
          >
            <MessageSquare size={12} />
            {count}
          </button>
        </div>
        {pull.review &&
          (state === 'open' || state === 'draft') &&
          info?.reviews[0]?.state !== 'requested' && <small>Review requested</small>}
        {info && (
          <button className="pull-stats row" onClick={() => openURL(pull.url + '/files')}>
            <b className={state}>{state}</b>
            <span>
              {info.files} file{info.files === 1 ? '' : 's'}
            </span>
            <span className="spacer" />
            <span className="open">+{info.additions}</span>
            <span className="closed">−{info.deletions}</span>
          </button>
        )}
        {info && <Reviews info={info} url={pull.url} />}
        {info?.conflicts && (
          <button className="row" onClick={() => openURL(pull.url + '/conflicts')}>
            <span className="waiting">Resolve conflicts on GitHub</span>
          </button>
        )}
        {info?.checks?.length || info?.moreChecks ? (
          <button className="pull-checks row" onClick={() => openURL(pull.url + '/checks')}>
            {failures.length ? (
              <X className="closed" size={14} />
            ) : waiting || info.moreChecks ? (
              <CircleDot size={14} />
            ) : (
              <Check size={14} className="open" />
            )}
            {failures.length
              ? failures.length + (info.moreChecks ? '+' : '') + ' failed'
              : info.moreChecks
                ? 'More checks'
                : waiting
                  ? 'Checks running'
                  : 'Checks passed'}
            <i className="spacer" />
            View Checks
          </button>
        ) : null}
        {failures.length > 2 && (
          <button
            aria-expanded={allFailures}
            className="row pull-disclosure"
            onClick={() => showAll(!allFailures)}
          >
            {allFailures ? 'Show fewer failures' : 'Show all ' + failures.length + ' failures'}{' '}
            <ChevronDown size={13} />
          </button>
        )}
        {failures.slice(0, allFailures ? failures.length : 2).map((check, i) => (
          <button
            key={i}
            className="pull-failure truncate"
            onClick={() =>
              openURL(
                check.run
                  ? 'https://github.com/' + pull.repo + '/runs/' + check.run
                  : pull.url + '/checks',
              )
            }
          >
            {check.name}
          </button>
        ))}
      </div>
    </div>
  )
}
