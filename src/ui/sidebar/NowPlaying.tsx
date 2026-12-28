import { useLayoutEffect, useRef, useState } from 'react'
import { Mic, MicOff, Video, VideoOff } from 'lucide-react'
import type { ID, Page } from '../../shared/types'
import type { MediaStatus } from '../../shared/bridge'
import { maxPlayers, playerStack, type PlaybackAction } from '../../shared/nowPlaying'
import { findPage } from '../../shared/workspace'
import {
  current,
  get,
  liveViews,
  pageById,
  update,
  useUI,
  notifyError,
  request,
  type BrowserState,
} from '../store'
import { SystemSymbol } from '../common/SystemSymbol'
import { Favicon } from '../common/Icons'
import { IconButton } from '../common/Controls'
import { focusTab } from '../browser/navigation'

export function Speaker({
  volume = 1,
  muted = false,
  sidebar = false,
}: {
  volume?: number
  muted?: boolean
  sidebar?: boolean
}) {
  if (muted)
    return (
      <svg
        width={sidebar ? 14.5 : 16}
        height={sidebar ? 13 : 13.5}
        viewBox="0 0 16 14"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
        aria-hidden
      >
        <path d="M2.4 4.7H1.5Q.85 4.7.85 5.4V8.6Q.85 9.3 1.5 9.3H4L7.2 12Q8 12.7 8 11.55V9.7M5.65 3.28L7.2 2Q8 1.3 8 2.45V5.3" />
        <path d="M1.9.9L14.2 13.1" />
      </svg>
    )
  return (
    <svg
      width={sidebar ? 17.5 : 19}
      height={sidebar ? 11.5 : 13}
      viewBox="0 0 19 13"
      fill="none"
      stroke="currentColor"
      strokeWidth={sidebar ? 1.55 : 1.47}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {sidebar ? (
        <path d="M.8 4.95Q.8 4.3 1.5 4.3H3.5L6.9 1.4Q7.5.9 7.5 1.9V11.1Q7.5 12.1 6.9 11.6L3.5 8.7H1.5Q.8 8.7.8 8.05Z" />
      ) : (
        <path
          fill="currentColor"
          stroke="none"
          d="M.3 4.9Q.3 3.9 1.3 3.9H3.25L6.7 1.04Q8.1-.08 8.1 1.69V11.31Q8.1 13.08 6.7 11.96L3.25 9.1H1.3Q.3 9.1.3 8.1Z"
        />
      )}
      {volume > 0 && <path d="M10.35 4.64Q11.36 6.5 10.35 8.36" />}
      {volume >= 0.5 && <path d="M12.9 2.99Q15 6.5 12.9 10.01" />}
      {volume >= 0.75 && <path d="M15.45 1.12Q18.8 6.49 15.45 11.88" />}
    </svg>
  )
}

function Track({ back = false }: { back?: boolean }) {
  return (
    <svg
      width="13"
      height="11"
      viewBox="0 0 13 11"
      fill="currentColor"
      aria-hidden
      style={{ scale: back ? '-1 1' : undefined }}
    >
      <path d="M0 1.04Q0-.52 1.49.29L9.5 4.99V1Q9.5 0 10.5 0H12Q13 0 13 1V10Q13 11 12 11H10.5Q9.5 11 9.5 10V6.01L1.49 10.71Q0 11.52 0 9.96Z" />
    </svg>
  )
}
function Transport({ playing }: { playing: boolean }) {
  return (
    <svg width="11" height="13" viewBox="0 0 11 13" fill="currentColor" aria-hidden>
      {playing ? (
        <>
          <rect x="1.25" y="0.75" width="3.5" height="11.5" rx=".95" />
          <rect x="6.25" y="0.75" width="3.5" height="11.5" rx=".95" />
        </>
      ) : (
        <path d="M.93 1.49Q.93-.45 2.61.52L10.06 5.3Q11.68 6.47 10.06 7.62L2.61 12.44Q.93 13.42.93 11.52Z" />
      )}
    </svg>
  )
}

export interface Player {
  page: Page
  media: MediaStatus
  started: number
}
export function playersFor(s: BrowserState) {
  const { tab, profile } = current(s)
  const players: Player[] = []
  for (const [id, r] of Object.entries(s.awake)) {
    if (r.mediaStarted === undefined || r.waitingForPicture !== undefined) continue
    if (!r.media || r.media.pip || r.elsewhere || r.profileId !== profile.id || r.playerDismissed)
      continue
    if (tab?.pages.some((p) => p.id === id) || id === s.peek?.id) continue
    const page = pageById(s, id)
    if (page && findPage(s.data, id)) players.push({ page, media: r.media, started: r.mediaStarted })
  }
  return players.sort((a, b) => b.started - a.started).slice(0, maxPlayers)
}

function control(id: ID, action: PlaybackAction, value?: number) {
  void liveViews
    .get(id)
    ?.send('playback', action, value)
    .catch(() => {})
}
function setMuted(id: string, muted: boolean) {
  update((s) => {
    const page = pageById(s, id)
    if (!page) return
    if (muted) page.muted = true
    else delete page.muted
  })
}

function VolumeDrawer({ page, media }: { page: Page; media: MediaStatus }) {
  const [sliding, slide] = useState<number>()
  const value = sliding ?? (page.muted || media.muted ? 0 : (media.volume ?? 1))
  return (
    <div className="volume-drawer">
      <input
        type="range"
        aria-label="Tab Volume"
        min="0"
        max="1"
        step=".01"
        value={value}
        aria-valuetext={Math.round(value * 100) + '%'}
        style={{
          backgroundImage:
            'linear-gradient(to right,var(--level) ' +
            value * 100 +
            '%,var(--rest) ' +
            value * 100 +
            '%)',
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          slide(Number(e.currentTarget.value))
        }}
        onLostPointerCapture={() => slide(undefined)}
        onChange={(e) => {
          const volume = Number(e.currentTarget.value)
          if (sliding !== undefined) slide(volume)
          if (page.muted && volume > 0) setMuted(page.id, false)
          control(page.id, 'volume', volume)
        }}
      />
    </div>
  )
}

function PlaybackButtons({
  media: m,
  page,
  drawer,
  toggle,
}: {
  media: MediaStatus
  page: Page
  drawer: boolean
  toggle: () => void
}) {
  const { id } = page
  if (m.call) {
    const MicIcon = m.call.microphone ? Mic : MicOff
    const VideoIcon = m.call.camera ? Video : VideoOff
    return (
      <div className="call-buttons">
        <IconButton
          label="Toggle Microphone"
          aria-pressed={m.call.microphone}
          disabled={!m.call.canMicrophone}
          data-tip={m.call.canMicrophone ? 'Toggle Microphone' : undefined}
          onClick={() => control(id, 'togglemicrophone')}
        >
          <SystemSymbol name={m.call.microphone ? 'playerMicrophone' : 'playerMicrophoneOff'}>
            <MicIcon size={16} />
          </SystemSymbol>
        </IconButton>
        <IconButton
          label="Toggle Camera"
          aria-pressed={m.call.camera}
          disabled={!m.call.canCamera}
          data-tip={m.call.canCamera ? 'Toggle Camera' : undefined}
          onClick={() => control(id, 'togglecamera')}
        >
          <SystemSymbol name={m.call.camera ? 'playerCamera' : 'playerCameraOff'}>
            <VideoIcon size={17} fill={m.call.camera ? 'currentColor' : 'none'} />
          </SystemSymbol>
        </IconButton>
      </div>
    )
  }
  const muted = page.muted || m.muted
  const adjustable = m.volume !== undefined
  const level = m.volume ?? 1
  const volume = muted
    ? 'playerMuted'
    : level === 0
      ? 'playerSilent'
      : level < 0.5
        ? 'playerLow'
        : level < 0.75
          ? 'playerMedium'
          : 'playerHigh'
  return (
    <>
      <IconButton
        label="Previous Track"
        disabled={!m.previous}
        data-tip={m.previous ? 'Previous Track' : undefined}
        onClick={() => control(id, 'previoustrack')}
      >
        <SystemSymbol name="playerPrevious">
          <Track back />
        </SystemSymbol>
      </IconButton>
      <IconButton
        label={m.playing ? 'Pause' : 'Play'}
        disabled={!m.canToggle}
        data-tip={m.canToggle ? (m.playing ? 'Pause' : 'Play') : undefined}
        onClick={() => control(id, m.playing ? 'pause' : 'play')}
      >
        <SystemSymbol name={m.playing ? 'playerPause' : 'playerPlay'}>
          <Transport playing={m.playing} />
        </SystemSymbol>
      </IconButton>
      <IconButton
        label="Next Track"
        disabled={!m.next}
        data-tip={m.next ? 'Next Track' : undefined}
        onClick={() => control(id, 'nexttrack')}
      >
        <SystemSymbol name="playerNext">
          <Track />
        </SystemSymbol>
      </IconButton>
      <IconButton
        label={adjustable ? 'Adjust Tab Volume' : page.muted ? 'Unmute Tab' : 'Mute Tab'}
        aria-expanded={adjustable ? drawer : undefined}
        onClick={adjustable ? toggle : () => setMuted(id, !page.muted)}
      >
        <SystemSymbol name={volume}>
          <Speaker muted={muted} volume={m.volume} />
        </SystemSymbol>
      </IconButton>
    </>
  )
}

function TrackTitle({ open, title, show }: { open: boolean; title: string; show: () => void }) {
  const button = useRef<HTMLButtonElement>(null)
  const animate = useUI((s) => s.data.settings.animations)
  useLayoutEffect(() => {
    if (!open || !animate || !title) return
    const box = button.current!
    const label = box.querySelector('span')!
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let motion: Animation | undefined
    let edges: Animation | undefined
    let width = 0
    function reset() {
      motion?.cancel()
      edges?.cancel()
      motion = edges = undefined
      delete label.dataset.repeat
      label.style.removeProperty('--track-step')
    }
    function layout() {
      const available = box.getBoundingClientRect().width
      const natural = label.getBoundingClientRect().width
      if (reduce.matches || !available || natural <= available) return reset()
      // The stack changes width while it unfolds. A changing clip alone
      // shouldn't restart the title, or interrupt its initial pause.
      if (motion && width === natural) return
      reset()
      width = natural
      const rtl = getComputedStyle(box).direction === 'rtl'
      const distance = width + 28
      const rest = 1200
      const duration = rest + (1000 * distance) / 32
      label.dataset.repeat = title
      label.style.setProperty('--track-step', distance + 'px')
      const start = { transform: 'translateX(0px)' }
      motion = label.animate(
        [
          start,
          { ...start, offset: rest / duration },
          { transform: 'translateX(' + (rtl ? distance : -distance) + 'px)' },
        ],
        {
          duration,
          iterations: Infinity,
          id: 'media-title',
        },
      )
      // Keep the first character fully visible while the title rests.
      const clear = { maskPosition: rtl ? '0% 0, 0% 0' : '100% 0, 100% 0' }
      const both = { maskPosition: '0% 0, 100% 0' }
      edges = box.animate(
        [
          clear,
          { ...clear, offset: rest / duration },
          { ...both, offset: (rest + 250) / duration },
          { ...both, offset: 1 - 250 / duration },
          clear,
        ],
        { duration, iterations: Infinity, id: 'media-edges' },
      )
    }
    const observer = new ResizeObserver(layout)
    observer.observe(box)
    reduce.addEventListener('change', layout)
    layout()
    return () => {
      observer.disconnect()
      reduce.removeEventListener('change', layout)
      reset()
    }
  }, [open, animate, title])
  return (
    <button className="truncate" ref={button} dir="auto" aria-label={title} onClick={show}>
      <span>{title}</span>
    </button>
  )
}

export function NowPlaying({ players }: { players: Player[] }) {
  const [open, setOpen] = useState(false)
  const [drawer, setDrawer] = useState<ID>()
  const { height, frames } = playerStack(
    open,
    players.map((p) => p.page.id === drawer && !p.media.call && p.media.volume !== undefined),
  )
  const collapse = () => {
    setOpen(false)
    setDrawer(undefined)
  }
  return (
    <div
      className={'player-stack' + (open ? ' open' : '')}
      style={{ height }}
      role="group"
      aria-label="Now Playing"
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={(e) => {
        if (!e.buttons) collapse()
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.matches(':hover')) collapse()
      }}
      onFocus={(e) => {
        if (e.target.matches(':focus-visible')) setOpen(true)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(':hover')) collapse()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault()
          e.stopPropagation()
          if (drawer) setDrawer(undefined)
          else collapse()
        }
      }}
    >
      {players.map(({ page, media }, i) => {
        const { id } = page
        const volume = open && drawer === id && !media.call && media.volume !== undefined
        const show = () => {
          const match = findPage(get().data, id)
          if (match) focusTab(match.tab.id, id)
        }
        function close() {
          if (media.playing && !media.call && media.canToggle) control(id, 'pause')
          update((s) => {
            if (s.awake[id]) s.awake[id].playerDismissed = true
          })
          if (drawer === id) setDrawer(undefined)
        }
        return (
          <div
            key={id}
            className={'mini-player' + (volume ? ' adjusting' : '')}
            style={frames[i]}
            data-page={id}
          >
            <div className="track-title" inert={!open}>
              <TrackTitle open={open} title={page.title || media.title} show={show} />
              {media.video && !media.call && (
                <IconButton
                  label="Open Picture in Picture"
                  onClick={(event) => {
                    const state = get()
                    const guestId = state.awake[id]?.guestId
                    if (!guestId) return
                    const button = event.currentTarget.getBoundingClientRect()
                    const motion =
                      state.data.settings.animations &&
                      !matchMedia('(prefers-reduced-motion: reduce)').matches
                    void request('guest', {
                      id: guestId,
                      op: 'pictureInPicture',
                      playerOrigin: motion
                        ? {
                            x: button.x + button.width / 2,
                            y: button.y + button.height / 2,
                          }
                        : undefined,
                    }).catch(notifyError)
                  }}
                >
                  <SystemSymbol name="playerPip">
                    <svg
                      width="16"
                      height="14"
                      viewBox="0 0 16 14"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.15"
                      aria-hidden
                    >
                      <path d="M6.5 9.6H2.05A1.5 1.5 0 0 1 .55 8.1V2.2A1.5 1.5 0 0 1 2.05.7h8.5a1.5 1.5 0 0 1 1.5 1.5v3.5" />
                      <rect x="6.5" y="5.7" width="8.95" height="6.8" rx="1.4" />
                    </svg>
                  </SystemSymbol>
                </IconButton>
              )}
              <IconButton label="Close Mini Player" onClick={close}>
                <SystemSymbol name="playerClose">
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.52"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path d="m1.28 1.28 9.44 9.44m0-9.44-9.44 9.44" />
                  </svg>
                </SystemSymbol>
              </IconButton>
            </div>
            <div className={media.call ? 'playback-buttons' : 'playback-buttons transport'}>
              <IconButton label="Back to Tab" onClick={show}>
                <Favicon {...page} placeholder={!media.call} />
              </IconButton>
              <PlaybackButtons
                page={page}
                media={media}
                drawer={volume}
                toggle={() => setDrawer(volume ? undefined : id)}
              />
            </div>
            {volume && <VolumeDrawer page={page} media={media} />}
          </div>
        )
      })}
    </div>
  )
}
