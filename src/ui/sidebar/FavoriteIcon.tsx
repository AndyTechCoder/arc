import { useEffect, useId, useState, useMemo, type CSSProperties } from 'react'
import type { Bookmark } from '../../shared/types'
import { hostOf, webURL } from '../../shared/urls'
import { favoriteImageTint, favoriteMark, type FavoriteTint } from '../../shared/favoriteColor'
import { sitePixels } from '../common/sitePixels'
import { ChatGlyph } from '../common/ChatGlyph'
import { Favicon, GithubMark } from '../common/Icons'
import { InactiveIcon } from './InactiveIcon'

function emojiTint(icon: string) {
  if (icon.length > 32 || !/[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(icon)) return
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  if (!context) return
  context.font = '26px "Apple Color Emoji","Noto Color Emoji",sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(icon, 16, 16, 32)
  return favoriteImageTint(context.getImageData(0, 0, 32, 32).data)
}

export function FavoriteSelection({ home, icon }: { home?: Bookmark; icon?: string }) {
  const mark = home && !icon ? favoriteMark(hostOf(home.url)) : undefined
  const image = icon ? undefined : mark === undefined ? home?.favicon : undefined
  const emoji = useMemo(() => (icon ? emojiTint(icon) : undefined), [icon])
  const [sample, update] = useState<{ src: string; tint?: FavoriteTint }>()
  useEffect(() => {
    let live = true
    if (image)
      void sitePixels(image)
        .then((pixels) => {
          if (live && pixels) update({ src: image, tint: favoriteImageTint(pixels) })
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [image])
  const tint = emoji ?? mark ?? (image && sample?.src === image ? sample.tint : undefined)
  return (
    <span className="favorite-surface" aria-hidden>
      <span
        className="favorite-selection"
        style={
          tint
            ? ({
                '--favorite-light-rim': tint.lightRim,
                '--favorite-dark-rim': tint.darkRim,
                '--favorite-dark-fill': tint.darkFill,
              } as CSSProperties)
            : undefined
        }
      />
    </span>
  )
}

// Favorites have a small set of service-specific drawings. A pinned tab,
// the address field and the library continue to show the site's favicon.
export function FavoriteIcon({
  home,
  icon,
  inactive,
}: {
  home: Bookmark
  icon?: string
  inactive?: boolean
}) {
  const host = hostOf(home.url)
  return (
    <span className="favorite-icon" aria-hidden>
      <InactiveIcon inactive={!!inactive} size={20}>
        {icon ? <Favicon {...home} icon={icon} /> : <TrayMark home={home} host={host} />}
      </InactiveIcon>
    </span>
  )
}

function TrayMark({ home, host }: { home: Bookmark; host: string }) {
  switch (host) {
    case 'chatgpt.com':
    case 'chat.openai.com':
      return (
        <span data-tray-icon="chatgpt" style={{ display: 'grid', color: 'rgb(var(--rgb))' }}>
          <ChatGlyph size={14} />
        </span>
      )
    case 'claude.ai':
      return (
        <svg data-tray-icon="claude" width="16" height="16" viewBox="0 0 280 280">
          <path
            fill="#d97757"
            d="M96 126 25 73 Q13 62 24 52 Q30 46 39 52 L112 103 66 19 Q60 7 73 2 Q85-2 91 9 L140 103 148 15 Q149 6 157 6 Q167 6 165 17 L158 96 217 27 Q225 17 235 25 Q245 34 235 44 L176 113 251 99 Q265 97 267 108 Q268 118 256 120 L185 136 265 151 Q277 153 276 163 Q274 173 262 171 L184 157 242 214 Q248 221 242 227 Q236 232 229 226 L173 173 208 234 Q215 244 206 249 Q196 256 189 244 L148 175 139 264 Q138 277 126 276 Q115 275 117 261 L128 176 73 245 Q67 252 59 246 Q52 240 59 231 L112 164 43 210 Q34 215 28 207 Q22 197 32 191 L103 147 11 141 Q1 141 1 133 Q1 125 11 125Z"
          />
        </svg>
      )
    case 'github.com':
      return (
        <span data-tray-icon="github">
          <GithubMark size={16} />
        </span>
      )
    case 'mail.google.com':
      return (
        <svg data-tray-icon="gmail" width="14.5" height="12" viewBox="0 0 32 24">
          <path d="M0 6 7 9v15H2.4A2.4 2.4 0 0 1 0 21.6Z" fill="#4285f4" />
          <path d="M32 6 25 9v15h4.6a2.4 2.4 0 0 0 2.4-2.4Z" fill="#34a853" />
          <path d="M7 1.7 16 8.5 25 1.7 27 6l-2 4.7-9 6.8-9-6.8L5 6Z" fill="#ea4335" />
          <path d="M0 5.5V3.8A3.8 3.8 0 0 1 6.1.8l.9.9v9Z" fill="#c5221f" />
          <path d="M32 5.5V3.8A3.8 3.8 0 0 0 25.9.8l-.9.9v9Z" fill="#fbbc04" />
        </svg>
      )
    case 'youtube.com':
      return (
        <svg data-tray-icon="youtube" width="20" height="14" viewBox="0 0 20 14">
          <path
            fill="#fc0d1b"
            d="M10 .03c3.8 0 6.13.09 7.47.43a2.85 2.85 0 0 1 2.04 2.05C19.88 3.9 20 5.48 20 7s-.12 3.1-.49 4.49a2.85 2.85 0 0 1-2.04 2.05c-1.34.34-3.67.43-7.47.43s-6.13-.09-7.47-.43a2.85 2.85 0 0 1-2.04-2.05C.12 10.1 0 8.52 0 7s.12-3.1.49-4.49A2.85 2.85 0 0 1 2.53.46C3.87.12 6.2.03 10 .03Z"
          />
          <path fill="white" d="M8 4v6l5.25-3Z" />
        </svg>
      )
    case 'open.spotify.com':
    case 'spotify.com':
      return (
        <svg data-tray-icon="spotify" width="16.5" height="16.5" viewBox="0 0 18 18">
          <circle cx="9" cy="9" r="9" fill="#00d14b" />
          <g fill="none" stroke="black" strokeLinecap="round">
            <path d="M3.5 6.2Q9 4.5 14.6 7" strokeWidth="1.73" />
            <path d="M4.25 9.05Q8.93 7.65 13.45 9.95" strokeWidth="1.45" />
            <path d="M4.86 11.74Q8.9 10.6 12.5 12.65" strokeWidth="1.2" />
          </g>
        </svg>
      )
    case 'twitter.com':
    case 'x.com':
      return (
        <svg data-tray-icon="x" width="15" height="14.5" viewBox="0 0 15 14.5">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M.1.2h4.7l3.66 4.85L12.76.2h2L9.4 6.25 15 14.3h-4.7l-4.06-5.4-4.65 5.4H0L5.37 7.7Zm2.55 1.35 8.4 11.38h1.38L4.06 1.55Z"
          />
        </svg>
      )
    case 'web.whatsapp.com':
      return <ChatMark />
    case 'nytimes.com':
      if (/^\/games\/wordle(?:\/|$)/.test(webURL(home.url)?.pathname ?? ''))
        return (
          <svg data-tray-icon="wordle" width="18" height="18" viewBox="0 0 18 18">
            <rect width="18" height="18" fill="#538d4e" rx="2" />
            <path
              d="M3.1 5h2.3l1.37 5.4L8.1 5h1.8l1.33 5.4L12.6 5h2.3l-2.37 8h-2.21L9 8.08 7.69 13H5.48Z"
              fill="white"
            />
          </svg>
        )
      break
    case 'calendar.google.com':
      return <CalendarMark />
  }
  if (host === 'slack.com' || host.endsWith('.slack.com')) return <SlackMark />
  return <Favicon placeholder {...home} />
}

function CalendarMark() {
  const [day, setDay] = useState(() => new Date().getDate())
  useEffect(() => {
    // Recalculate the local boundary after sleep or a time-zone change.
    let timer: number
    function refresh() {
      clearTimeout(timer)
      const now = new Date()
      setDay(now.getDate())
      timer = window.setTimeout(refresh, new Date(now).setHours(24, 0, 0, 30) - now.getTime())
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return (
    <svg data-tray-icon="calendar" width="14" height="14" viewBox="0 0 14 14">
      <rect width="14" height="14" rx="2.4" fill="#3479f9" />
      <path d="M0 7V2.4Q0 0 2.4 0h9.2Q14 0 14 2.4V7Z" fill="#346ef3" />
      <text
        x="7"
        y="10"
        textAnchor="middle"
        fill="white"
        fontSize="8.5"
        fontWeight="760"
        letterSpacing="-.36"
      >
        {day}
      </text>
    </svg>
  )
}

function SlackMark() {
  // Each arm ends beside the teardrop of the next quadrant.
  return (
    <svg data-tray-icon="slack" width="16" height="16" viewBox="0 0 16 16">
      {['#36c5f0', '#2eb67d', '#ecb22e', '#e01e5a'].map((fill, i) => (
        <g key={fill} fill={fill} transform={'rotate(' + 90 * i + ' 8 8)'}>
          <rect x="0" y="4.25" width="7.5" height="3.25" rx="1.625" />
          <path d="M7.5 3.25H5.875A1.625 1.625 0 1 1 7.5 1.625Z" />
        </g>
      ))}
    </svg>
  )
}

function ChatMark() {
  const id = useId()
  return (
    <svg data-tray-icon="whatsapp" width="17" height="17" viewBox="0 0 18 18">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="#58d265" />
          <stop offset="1" stopColor="#20b038" />
        </linearGradient>
      </defs>
      <path
        fill={'url(#' + id + ')'}
        stroke="white"
        strokeWidth="1.4"
        d="M1.18 16.87l1.12-4A7.85 7.85 0 1 1 5.16 15.8Z"
      />
      <path
        fill="white"
        d="M6.64 4.55c.28 0 .46.12.59.48l.91 2.1c.2.49-.04.7-.66 1.48-.1.11-.08.32 0 .43a6.6 6.6 0 0 0 2.91 2.47c.31.11.78-.76 1.1-1.12.15-.2.35-.21.63-.09l2.05.94c.33.18.29.52.24.8-.21 1.29-1.24 1.98-2.71 1.78C8.48 13.31 4.48 9.4 4.48 6.9c0-1.15.68-2.35 1.48-2.35Z"
      />
    </svg>
  )
}
