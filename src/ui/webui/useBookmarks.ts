import { useCallback, useEffect, useRef, useState } from 'react'
import type { BookmarkOperation, BookmarkSnapshot } from '../../shared/bookmarks'
import { request } from '../store'

type Message = { text: string; undo?: number }
export function useBookmarks(profileId: string, enabled: boolean, reload?: number) {
  const [data, setData] = useState<BookmarkSnapshot>()
  const [message, setMessage] = useState<Message>()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const revision = useRef(-1)
  const accept = useCallback((snapshot: BookmarkSnapshot) => {
    if (revision.current > snapshot.revision) return
    revision.current = snapshot.revision
    setData(snapshot)
    setFailure('')
    setMessage((value) =>
      value?.undo !== undefined && value.undo !== snapshot.revision ? undefined : value,
    )
  }, [])
  const refresh = useCallback(async () => {
    try {
      const answer = await request('bookmarks', { profileId, op: { kind: 'read' } })
      if (answer.snapshot) accept(answer.snapshot)
    } catch {
      setFailure('Open this Profile in a regular window to view its bookmarks.')
    }
  }, [profileId, accept])
  useEffect(() => {
    if (!enabled) return
    let frame: number | undefined
    let requested = -1
    const off = window.arc.on('bookmarksChanged', (event) => {
      if (event.profileId !== profileId) return
      requested = Math.max(requested, event.revision)
      if (frame !== undefined) return
      // An extension may add many records in a single frame.
      frame = requestAnimationFrame(() => {
        frame = undefined
        if (requested > revision.current) void refresh()
      })
    })
    void refresh()
    return () => {
      off()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [enabled, reload, profileId, refresh])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(undefined), message.undo !== undefined ? 10000 : 4000)
    return () => clearTimeout(timer)
  }, [message])
  const perform = async (op: BookmarkOperation, text?: string) => {
    if (pending.current || !enabled) return
    pending.current = true
    setBusy(true)
    try {
      const reply = await request('bookmarks', { profileId, op })
      if (reply.canceled) return
      if (reply.snapshot) accept(reply.snapshot)
      const undo =
        'revision' in op &&
        reply.snapshot &&
        op.revision !== reply.snapshot.revision &&
        op.kind !== 'undo'
          ? reply.snapshot.revision
          : undefined
      if (reply.imported !== undefined)
        text =
          'Bookmarks imported.' +
          (reply.skipped ? ' Skipped ' + reply.skipped + ' unsupported links.' : '')
      setMessage(text ? { text, undo } : undefined)
      return reply
    } catch (error) {
      await refresh()
      const text = error instanceof Error ? error.message.split('Error: ').at(-1) : undefined
      setMessage({ text: text || 'Could not update bookmarks.' })
      return undefined
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return { data, message, setMessage, failure, busy, perform, refresh }
}
