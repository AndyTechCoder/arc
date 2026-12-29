import { useLayoutEffect, useRef, useState } from 'react'
import {
  defaultDescription,
  keywordText,
  type KeywordScope,
  type DescriptionRun,
  type KeywordDisposition,
  type KeywordSuggestion,
  type KeywordInput,
} from '../../shared/extensionOmnibox'
import type { Result } from '../../shared/ranking'
import { dismiss, request, toast } from '../store'

type Response = { query: string; rows: KeywordSuggestion[] }
export function useKeyword(
  profileId: string,
  scope: KeywordScope | undefined,
  text: string,
  committed: string,
) {
  const [base, setBase] = useState<DescriptionRun[]>()
  const [matches, setMatches] = useState<Response>()
  const revision = useRef(0)
  const session = useRef<string>(undefined)
  const last = useRef('')
  function send(input: KeywordInput) {
    function fail() {
      if (session.current !== input.key) return
      dismiss()
      toast('This extension shortcut is no longer available.')
    }
    void request('keywordInput', input).then((ok) => {
      if (!ok) fail()
    }, fail)
  }

  useLayoutEffect(() => {
    revision.current = 0
    last.current = ''
    setBase(undefined)
    setMatches(undefined)
    if (!scope) return
    if (scope.profileId !== profileId) {
      dismiss()
      return
    }
    const { id, key, keyword, path, version } = scope
    session.current = key
    const off = window.arc.on('keywordUpdate', (event) => {
      if (event.key !== key || session.current !== key) return
      if (event.op === 'end') dismiss()
      else if (event.op === 'default') setBase(event.runs)
      else if (event.revision === revision.current)
        setMatches({ query: last.current, rows: event.suggestions })
    })
    send({ op: 'start', id, key, profileId, keyword, path, version })
    return () => {
      off()
      if (session.current === key) {
        session.current = undefined
        void request('keywordInput', { key, op: 'cancel' }).catch(() => {})
      }
    }
  }, [scope, profileId])

  useLayoutEffect(() => {
    if (!scope || session.current !== scope.key) return
    // An arrow preview changes only the rendered value. A second request
    // for the preview would overwrite the user's own query and selection.
    setMatches(undefined)
    if (!keywordText(committed)) return
    last.current = committed
    send({ key: scope.key, op: 'change', revision: ++revision.current, text: committed })
  }, [scope, committed])

  const results: Result[] = []
  if (scope && scope.profileId === profileId && keywordText(text)) {
    const runs = base ? defaultDescription(base, text) : []
    const title = runs.map((part) => part.text).join('') || text
    if (title) results.push({ kind: 'keyword', item: scope, title, runs })
    if (matches?.query === text)
      for (const row of matches.rows)
        results.push({
          kind: 'keyword',
          item: scope,
          title: row.runs.map((run) => run.text).join(''),
          ...row,
        })
  }
  function forget(content: string) {
    const key = session.current
    if (!key) return
    setMatches(
      (current) =>
        current && { ...current, rows: current.rows.filter((row) => row.content !== content) },
    )
    send({ key, op: 'delete', revision: revision.current, content })
  }
  function enter(disposition: KeywordDisposition, content?: string) {
    const key = session.current
    if (!key) return false
    if (!keywordText(text)) {
      toast('Use up to 2,048 characters on one line.')
      return false
    }
    if (!(content ?? text).trim()) return false
    session.current = undefined
    void request('keywordInput', {
      key,
      op: 'enter',
      revision: revision.current,
      disposition,
      content,
    }).then(
      (ok) => {
        if (!ok) toast('This extension result is no longer available.')
      },
      () => toast('Unable to run this extension shortcut.'),
    )
    return true
  }
  return { results, forget, enter }
}
