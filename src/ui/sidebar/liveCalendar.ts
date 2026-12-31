import { useEffect, useSyncExternalStore } from 'react'
import { lastFetch } from './lastFetch'
import { previewTarget } from '../../shared/appPreview'
import {
  nextMeeting,
  showJoin,
  type CalendarEvent,
  type CalendarResult,
  type LinkLead,
} from '../../shared/calendar'
import { tabById } from '../../shared/workspace'
import type { NativeMenuItem } from '../../shared/bridge'
import { current, dismiss, get, organize, request, toast, useUI, type BrowserState } from '../store'
import { openURL } from '../browser/navigation'

// A renderer owns just the current Space's live display. Replacing a tab,
// navigating, changing Profile or clearing browsing data discards its result.
// Nothing from these snapshots enters the history, sidebar file or backups.
type Entry = CalendarResult & { key: string; updated: number }
const cards = new Map<string, Entry>()
const pending = new Map<string, { key: string; job: Promise<void> }>()
const listeners = new Set<() => void>()
let clock = { now: Date.now() }
function notify() {
  // An immutable snapshot allows a refresh in the same millisecond and
  // follows the system clock when it moves backwards.
  clock = { now: Date.now() }
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function target(s: BrowserState, id: string) {
  if (s.options.mode !== 'browser') return
  const profileId = current(s).profile.id
  const pinned = previewTarget(s.data, s.spaceId, { id, profileId })
  const tab = tabById(s.data, id)
  if (!tab || pinned?.source.kind !== 'calendar' || tab.calendar?.enabled === false) return
  const { source, page } = pinned
  const status = s.awake[page.id]
  return {
    profileId,
    ready: !!status?.guestId && !status.loading,
    key: JSON.stringify([
      profileId,
      s.spaceId,
      id,
      page.id,
      // Invalidate both completed and in-flight reads at local midnight,
      // including when the computer wakes in a different time zone.
      new Date().setHours(0, 0, 0, 0),
      source.base,
      page.url,
      status?.guestId,
      status?.loadStart,
      status?.loading,
    ]),
  }
}
function cached(id: string, s = get()) {
  if (!s.focused) return
  const item = cards.get(id)
  return item && item.key === target(s, id)?.key ? item : undefined
}
function valid(id: string, key: string) {
  const s = get()
  return s.focused && target(s, id)?.key === key
}
export async function refreshCalendar(id: string, age = 0) {
  const s = get(),
    item = target(s, id)
  if (!item || !s.focused) return
  const { key, profileId } = item
  const data = cached(id)
  if (data && Date.now() >= data.updated && Date.now() - data.updated < age) return
  const old = pending.get(id)
  if (old?.key === key) return old.job
  const job = request('calendarPreview', { id, profileId })
    .catch(() => ({ error: 'open' as const }))
    .then((result) => {
      if (pending.get(id)?.job !== job) return
      pending.delete(id)
      if (!valid(id, key)) return
      if (result.error === 'unavailable') cards.delete(id)
      else cards.set(id, { ...result, key, updated: Date.now() })
      notify()
    })
  pending.set(id, { key, job })
  return job
}
function sync() {
  const state = get()
  let changed = false
  for (const [id, item] of cards)
    if (!valid(id, item.key)) {
      cards.delete(id)
      changed = true
    }
  for (const [id, item] of pending) if (!valid(id, item.key)) pending.delete(id)
  if (changed) notify()
  if (state.options.mode !== 'browser' || !state.focused) return
  for (const id of current(state).profile.favorites) {
    const item = target(state, id)
    if (item?.ready) void refreshCalendar(id, cards.get(id)?.error ? 15000 : 300000)
  }
  if (state.panel?.kind === 'appPreview' && target(state, state.panel.id))
    void refreshCalendar(state.panel.id, 60000)
}

export function useLiveCalendars() {
  const s = useUI()
  const { profile } = current(s)
  const preview = s.panel?.kind === 'appPreview' ? s.panel.id : ''
  const key =
    s.options.mode === 'browser' && s.focused
      ? JSON.stringify([...profile.favorites, preview].map((id) => id && target(s, id)?.key))
      : ''
  useEffect(() => {
    sync()
  }, [key, s.focused, s.spaceId])
  useEffect(() => {
    const stop = window.arc.on('historyChanged', (id) => {
      if (id !== current().profile.id) return
      cards.clear()
      pending.clear()
      notify()
    })
    return () => {
      stop()
      cards.clear()
      pending.clear()
    }
  }, [])
  useEffect(() => {
    if (
      !s.focused ||
      s.options.mode !== 'browser' ||
      (!preview && !profile.favorites.some((id) => target(s, id)))
    )
      return
    let last = 0
    let day = 0
    const timer = window.setInterval(() => {
      const now = Date.now()
      const today = new Date(now).setHours(0, 0, 0, 0)
      if (now < last || now - last >= 15000 || today !== day) {
        last = now
        day = today
        sync()
      }
      if (cards.size) notify()
    }, 1000)
    return () => clearInterval(timer)
  }, [key])
}

function useClock() {
  return useSyncExternalStore(subscribe, () => clock).now
}
export function useCalendar(id: string) {
  const now = useClock()
  return { now, card: cached(id) }
}

function callCandidates(s: BrowserState, now: number, automatic: boolean) {
  const calls: CalendarEvent[] = []
  for (const id of current(s).profile.favorites) {
    const card = cached(id, s)
    if (!card?.events) continue
    const lead = tabById(s.data, id)?.calendar?.lead
    for (const event of card.events) {
      if (!automatic || showJoin(event, lead, now)) calls.push(event)
    }
  }
  return nextMeeting(calls, now, true)
}
export function useJoinMeeting() {
  const now = useClock()
  const s = useUI()
  return { now, event: callCandidates(s, now, true) }
}
// The manual command also works before the link reminder, or with
// reminders turned off. Publish only its availability. The event stays
// in this window and a clock tick needn't re-rank an unchanged list.
function meetingActionAvailable() {
  return cards.size > 0 && !!callCandidates(get(), clock.now, false)
}
export function useMeetingAction() {
  return useSyncExternalStore(subscribe, meetingActionAvailable)
}
export async function joinMeeting() {
  dismiss()
  const s = get()
  if (s.options.mode !== 'browser') return
  const { profile } = current(s)
  await Promise.all(profile.favorites.map((id) => refreshCalendar(id, 60000)))
  if (!get().focused || s.spaceId !== get().spaceId || profile.id !== current().profile.id) return
  const event = callCandidates(get(), Date.now(), false)
  if (event?.meeting) openURL(event.meeting)
  else toast('No upcoming meetings with a video link.')
}

const leads: [LinkLead, string][] = [
  [-1, 'Never'],
  [0, 'On Start'],
  [2, 'Two Minutes Before'],
  [5, 'Five Minutes Before'],
  [10, 'Ten Minutes Before'],
]
export function liveMenu(id: string, gear = false): NativeMenuItem[] {
  const s = get()
  if (s.options.mode !== 'browser') return []
  const query = { id, profileId: current(s).profile.id }
  const source = previewTarget(s.data, s.spaceId, query)?.source
  if (source?.kind !== 'calendar') return []
  const options = tabById(s.data, id)?.calendar
  if (options?.enabled === false) return [{ label: 'Enable Live Calendar', id: 'calendar:enable' }, {}]
  const card = cached(id)
  const last = lastFetch(card?.updated, !!card?.error)
  const status: NativeMenuItem[] = [
    { label: last, disabled: true },
    { label: 'Refresh', id: 'calendar:refresh' },
    {},
  ]
  if (gear) return [...status, { label: 'Disable Live Calendar', id: 'calendar:disable' }]
  return [
    {
      label: 'Live Calendar',
      submenu: [
        ...status,
        { label: 'Show Hover Preview', id: 'calendar:hover', checked: options?.hover !== false },
        {
          label: 'Show Time to Next Meeting',
          id: 'calendar:countdown',
          checked: options?.countdown !== false,
        },
        {
          label: 'Show Next Meeting Link',
          submenu: leads.map(([lead, label]) => ({
            label,
            id: 'calendar:' + lead,
            checked: (options?.lead ?? 2) === lead,
          })),
        },
      ],
    },
    {},
  ]
}

export function chooseCalendar(id: string, action: string) {
  if (action === 'calendar:refresh') {
    void refreshCalendar(id)
    return
  }
  organize('Change Calendar', (s) => {
    const tab = tabById(s.data, id)
    if (!tab) return
    const prefs = (tab.calendar ??= {})
    if (action === 'calendar:disable') prefs.enabled = false
    if (action === 'calendar:enable') prefs.enabled = true
    if (action === 'calendar:hover') prefs.hover = prefs.hover === false
    if (action === 'calendar:countdown') prefs.countdown = prefs.countdown === false
    for (const [lead] of leads) if (action === 'calendar:' + lead) prefs.lead = lead
  })
  if (action === 'calendar:disable' && get().panel?.kind === 'appPreview') dismiss()
}
