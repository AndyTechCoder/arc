import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  draftStyleOrigin,
  scriptOrigin,
  hasBoostEdits,
  originalBoostEdits,
  shuffleBoost,
} from '../../shared/boost'
import { editorMenu, validBrush, type EditorModel, type EditorAction } from '../../shared/boostPanel'
import { hostOf } from '../../shared/urls'
import { uid } from '../../shared/workspace'
import { themeValues } from '../../shared/themes'
import { current, dismiss, get, notifyError, request, showToast, toast, update, useUI } from '../store'
import { confirm, escape, execute } from '../browser/actions'
import { guestAction } from '../browser/navigation'
import { useBoostHistory } from './boostHistory'
import { BoostSurface, SelectorHelp } from './BoostSurface'

// The browser keeps the single undo stack, including Zaps made directly
// on the page. A floating palette never gets a workspace or guest handle.
export function BoostEditor({ id, fresh = false }: { id: string; fresh?: boolean }) {
  const s = useUI()
  const { page, profile, space } = current(s)
  const boost = s.data.boosts.find((b) => b.id === id)
  const { edit, canUndo, undo, startGesture } = useBoostHistory(boost)
  const [token] = useState(uid)
  const [inline, fallback] = useState(!s.floatingBoost)
  const [sequence, ack] = useState(0)
  const valid = !!boost && !!page && hostOf(page.url) === boost.host && profile.id === boost.profileId
  const origin = scriptOrigin(boost, page?.url ?? '')
  const styleOrigin = draftStyleOrigin(boost, page?.url ?? '')
  const { appearance, animations } = s.data.settings
  const dark = useMemo(
    () =>
      themeValues(space.theme, appearance === 'auto' ? s.dark : appearance === 'dark', {
        systemDark: s.systemDark,
      }).dark,
    [space.theme, appearance, s.dark, s.systemDark],
  )
  const model = useMemo<EditorModel | undefined>(
    () =>
      valid && boost
        ? {
            boost,
            canUndo,
            origin,
            styleOrigin,
            fresh,
            animations,
            dark,
            editingZap: !!s.editingZap,
            selector: s.pickedSelector,
            picker: !!s.picker,
          }
        : undefined,
    [
      boost,
      canUndo,
      origin,
      styleOrigin,
      fresh,
      animations,
      dark,
      s.editingZap,
      s.pickedSelector,
      s.picker,
      valid,
    ],
  )
  const send = (action: EditorAction) => {
    const state = get()
    const { page, profile } = current(state)
    const b = state.data.boosts.find((b) => b.id === id)
    if (
      !b ||
      state.panel?.kind !== 'boost' ||
      state.panel.id !== id ||
      !page ||
      hostOf(page.url) !== b.host ||
      profile.id !== b.profileId
    )
      return
    const resize = (size: number) => {
      if (size !== b.size) showToast({ message: size + '%', click: 'dismiss' })
    }
    if (action.kind === 'edit') {
      if (validBrush(action.patch) && !(b.styleDraft && action.patch.css !== undefined)) {
        edit(action.patch, action.single)
        if (action.patch.size !== undefined) resize(action.patch.size)
      }
      return
    }
    if (action.kind === 'script' || action.kind === 'style') {
      // A confirmation can outlive a navigation, even within this host.
      if (
        action.origin &&
        action.origin ===
          (action.kind === 'script' ? scriptOrigin(b, page.url) : draftStyleOrigin(b, page.url)) &&
        typeof action.text === 'string' &&
        action.text.trim() &&
        action.text.length <= 2_000_000
      )
        edit(
          action.kind === 'style'
            ? { css: action.text, cssOrigin: action.origin, styleDraft: undefined }
            : { js: action.text, jsEnabled: true, jsOrigin: action.origin, scriptDraft: undefined },
        )
      return
    }
    const command = action.command
    switch (command) {
      case 'done':
        return dismiss()
      case 'escape':
        return escape()
      case 'undo':
        return undo()
      case 'redo':
        return undo(true)
      case 'gesture':
        return startGesture()
      case 'list':
        return execute('boosts')
      case 'delete':
        return confirm(
          'Delete this Boost?',
          'This will remove your edits from ' + b.host + '.',
          'Delete Boost',
          'boost',
          id,
        )
      case 'random':
      case 'reset': {
        if (command === 'reset' && !hasBoostEdits(b)) return
        const part = command === 'random' ? shuffleBoost() : originalBoostEdits()
        edit(part)
        return resize(part.size)
      }
      case 'zap':
      case 'pick':
        return update((d) => {
          d.editingZap = !d.editingZap
          d.picker = d.editingZap && command === 'pick'
          d.pickedSelector = undefined
        })
      case 'clearStyleDraft':
        return edit({ styleDraft: undefined })
      case 'clearScript':
        return edit({ js: '', jsEnabled: false, jsOrigin: undefined, scriptDraft: undefined })
      case 'disableScript':
        return edit({ jsEnabled: false })
      case 'devtools':
      case 'reload':
        return void guestAction(command)
      case 'saved':
        return toast('Boost saved')
      case 'copy':
      case 'copyRelated':
      case 'zapRelated':
      case 'hide': {
        const { path, related } = state.pickedSelector ?? {}
        if (command === 'zapRelated' && related && !b.hidden.includes(related))
          edit({ hidden: [...b.hidden, related] })
        const text = command === 'copy' ? path : command === 'copyRelated' ? related : undefined
        if (text) void request('clipboard', { text }).then(() => toast('Selector copied'), notifyError)
        return update((s) => {
          s.pickedSelector = undefined
        })
      }
    }
  }
  const receive = useRef(send)
  receive.current = send
  const initial = useRef(model)
  const peekTools = s.peek
    ? s.libraryPreview || s.peek.url.startsWith('arc://easel/')
      ? 2
      : 3
    : undefined
  useEffect(() => {
    if (!valid) dismiss()
  }, [valid])
  useLayoutEffect(() => {
    if (inline || !initial.current) return
    let mounted = true
    const unsubscribe = window.arc.on('boostPanel', (event) => {
      if (event.token !== token) return
      receive.current(event.action)
      ack(event.sequence)
    })
    void request('boostPanel', { kind: 'open', token, model: initial.current, peekTools }).then(
      (ok) => {
        if (mounted && !ok) fallback(true)
      },
      () => {
        if (mounted) fallback(true)
      },
    )
    return () => {
      mounted = false
      unsubscribe()
      void request('boostPanel', { kind: 'dispose', token }).catch(() => {})
    }
  }, [token, inline, peekTools])
  useLayoutEffect(() => {
    if (!inline && model && (sequence || model !== initial.current))
      void request('boostPanel', { kind: 'update', token, model, sequence }).catch(() => {})
  }, [inline, model, sequence, token])
  if (!model) return null
  if (!inline) return model.picker ? <SelectorHelp /> : null
  return (
    <BoostSurface
      model={model}
      overPeek={peekTools}
      masks={s.systemMasks}
      send={send}
      menu={(saved, edited) => request('menu', { items: editorMenu(saved, edited) })}
    />
  )
}
