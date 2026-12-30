import { type CSSProperties, useEffect, useState } from 'react'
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
import { sidebarPull, type PullDetails } from '../../shared/pulls'
import { tabById } from '../../shared/workspace'
import { current, dismiss, get, request, useUI } from '../store'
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
  const pull = sidebarPull(s.data, tabById(s.data, id), current(s).profile.id)
  const saved = pull && 'folderId' in pull ? pull : undefined
  const [remote, result] = useState<PullDetails | null>()
  const info = saved ? undefined : remote
  const [allFailures, showAll] = useState(false)
  useEffect(() => {
    if (!pull) {
      if (get().panel?.kind === 'pull') dismiss()
      return
    }
    let canceled = false
    result(undefined)
    showAll(false)
    if (saved) return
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
  }, [id, pull, saved])
  if (!pull || !s.anchor) return null
  const state = saved?.state ?? info?.state ?? (pull.draft ? 'draft' : 'open')
  const stats = saved?.stats ?? info
  const disposition = saved?.decision
  const mine = saved?.myDecision
  const opinion = disposition
    ? opinions[disposition === 'changesRequested' ? 'changes' : disposition]
    : undefined
  const Icon = state === 'merged' ? GitMerge : state === 'closed' ? GitPullRequestClosed : GitPullRequest
  const failures: { name: string; run?: number }[] =
    saved?.checks?.failures.map((name) => ({ name })) ??
    info?.checks?.filter((v) => v.result === 'failure') ??
    []
  const failed = saved?.checks?.failed ?? failures.length
  const passed = saved?.checks?.passed ?? info?.checks?.filter((v) => v.result === 'success').length ?? 0
  const total = saved?.checks ? passed + failed + saved.checks.waiting : (info?.checks?.length ?? 0)
  // With only the first page, neither the denominator nor an all-clear is known.
  const partial = info?.moreChecks
  const waiting = partial || total > passed + failed
  const status = failed
    ? failed + (partial ? '+' : '') + ' failed'
    : partial
      ? 'More checks'
      : waiting
        ? 'Checks running'
        : 'Checks passed'
  const count = info?.comments ?? ('comments' in pull ? pull.comments : undefined)
  const sidebar =
    document.querySelector('.sidebar')?.getBoundingClientRect().right ?? s.layout.sidebarWidth
  const width = Math.min(308, innerWidth - 16)
  return (
    <div
      className="tab-preview pull-preview"
      role="dialog"
      aria-label="Pull request"
      style={
        {
          width,
          left: Math.min(innerWidth - width - 8, sidebar + 3),
          '--anchor-top': s.anchor.y + s.anchor.height / 2 - 85 + 'px',
        } as CSSProperties
      }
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
          {count !== undefined ? (
            <button
              className="row pull-comments"
              aria-label={'Show comments, ' + count}
              onClick={() => openURL(pull.url + '#discussion_bucket')}
            >
              <MessageSquare size={12} />
              {count}
            </button>
          ) : (
            <span
              className="pull-comments pull-saved"
              title="Saved in Arc. Reconnect this folder to refresh."
            >
              Saved
            </span>
          )}
        </div>
        {saved?.stackSize && (
          <small className="draft">Part of a stack of {saved.stackSize} pull requests</small>
        )}
        {opinion && <small className={opinion[1]}>{opinion[0]}</small>}
        {mine && (
          <small className={mine === 'approved' ? 'open' : mine === 'commented' ? 'draft' : 'closed'}>
            {mine === 'approved'
              ? 'You approved'
              : mine === 'commented'
                ? 'You commented'
                : 'You requested changes'}
          </small>
        )}
        {saved?.unresolved && <small>Unresolved conversations</small>}
        {pull.review &&
          (state === 'open' || state === 'draft') &&
          info?.reviews[0]?.state !== 'requested' && <small>Review requested</small>}
        {stats ? (
          <button className="pull-stats row" onClick={() => openURL(pull.url + '/files')}>
            <b className={state}>{state}</b>
            <span>
              {stats.files} file{stats.files === 1 ? '' : 's'}
            </span>
            <span className="spacer" />
            <span className="open">+{stats.additions}</span>
            <span className="closed">−{stats.deletions}</span>
          </button>
        ) : saved ? (
          <small className={state}>{state}</small>
        ) : null}
        {info && <Reviews info={info} url={pull.url} />}
        {(saved?.conflicts || info?.conflicts) && (
          <button className="row" onClick={() => openURL(pull.url + '/conflicts')}>
            <span className="waiting">Resolve conflicts on GitHub</span>
          </button>
        )}
        {total || partial ? (
          <button
            className="pull-checks row"
            aria-label={`${partial ? '' : passed + ' of ' + total + ' passed. '}${status}. View Checks`}
            onClick={() => openURL(pull.url + '/checks')}
          >
            {failed ? (
              <X className="closed" size={14} />
            ) : waiting ? (
              <CircleDot size={14} className="waiting" />
            ) : (
              <Check size={14} className="open" />
            )}
            {!partial && (
              <b>
                {passed}/{total}
              </b>
            )}
            <span>{status}</span>
            <span>View Checks</span>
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
