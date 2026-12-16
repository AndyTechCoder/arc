import { useEffect, useState } from 'react'
import { Check, CircleDot, GitMerge, GitPullRequest, MessageSquare, X } from 'lucide-react'
import { previewAge } from '../../shared/preview'
import type { PullDetails } from '../../shared/pulls'
import { tabById } from '../../shared/workspace'
import { dismiss, get, request, useUI } from '../store'
import { focusTab, openURL } from '../browser/navigation'

export function PullPreview({ id }: { id: string }) {
  const s = useUI()
  const pull = tabById(s.data, id)?.pull
  const [info, result] = useState<PullDetails | null>()
  useEffect(() => {
    if (!pull) {
      if (get().panel?.kind === 'pull') dismiss()
      return
    }
    let canceled = false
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
  const Icon = state === 'merged' ? GitMerge : GitPullRequest
  const failures = info?.checks?.filter((v) => v.result === 'failure') ?? []
  const waiting = info?.checks?.some((v) => v.result === 'waiting')
  const center = s.anchor.y + s.anchor.height / 2
  const sidebar =
    document.querySelector('.sidebar')?.getBoundingClientRect().right ?? s.layout.sidebarWidth
  const width = Math.min(308, innerWidth - 16)
  return (
    <div
      className="tab-preview pull-preview"
      role="dialog"
      aria-label="Pull request"
      style={{
        width,
        left: Math.min(innerWidth - width - 8, sidebar + 3),
        top: Math.max(8, Math.min(center - 85, innerHeight - 274)),
      }}
    >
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
          <MessageSquare size={12} />
          {pull.comments}
        </div>
      </button>
      {pull.review && <small>Review requested</small>}
      {info && (
        <div className="pull-stats row">
          <b className={state}>{state}</b>
          <span>
            {info.files} file{info.files === 1 ? '' : 's'}
          </span>
          <span className="spacer" />
          <span className="open">+{info.additions}</span>
          <span className="closed">−{info.deletions}</span>
        </div>
      )}
      {info?.conflicts && <small>Merge conflicts</small>}
      {info?.checks?.length ? (
        <button className="pull-checks row" onClick={() => openURL(pull.url + '/checks')}>
          {failures.length ? (
            <X className="closed" size={14} />
          ) : waiting ? (
            <CircleDot size={14} />
          ) : (
            <Check size={14} className="open" />
          )}
          {failures.length ? failures.length + ' failed' : waiting ? 'Checks running' : 'Checks passed'}
          <i className="spacer" />
          View Checks
        </button>
      ) : null}
      {failures.slice(0, 2).map((check, i) => (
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
  )
}
