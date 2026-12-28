import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import {
  Apple,
  Award,
  CarFront,
  Coffee,
  Flag,
  Gift,
  Hash,
  Heart,
  Lightbulb,
  PawPrint,
  Search,
  Smile,
  Sun,
  Trash,
  Trash2,
  Trophy,
  Truck,
  X,
} from 'lucide-react'
import { catalog, emojiGroups, sameEmoji, searchEmoji, type EmojiEntry, type IconEntry } from './emoji'
import { useEmojiTones } from './EmojiTones'
import { useIconMotion } from './iconMotion'
import {
  folderSymbols,
  macSymbolName,
  spaceSymbols,
  symbolName,
  symbolTitle,
} from '../../shared/symbols'
import { PopoverSurface } from '../common/PopoverSurface'
import { SymbolMark } from '../common/SymbolMark'
import { dismiss, hidePanel, organize, useUI, type Anchor } from '../store'

const tabCategories = [Smile, PawPrint, Apple, Trophy, CarFront, Lightbulb, Hash, Flag]
const spaceCategories = [Smile, Sun, Coffee, Award, Truck, Gift, Heart, Flag]
// The Unicode data can be newer than the installed emoji font. Do this
// once when the picker is first used. Reject split sequences and fallback
// boxes without shipping a competing, platform-independent emoji font.
let supported: EmojiEntry[] | undefined
function supportedEmoji() {
  if (supported) return supported
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return catalog()
  context.font = '22px "Apple Color Emoji","Noto Color Emoji","Segoe UI Emoji",system-ui'
  const width = context.measureText('😀').width
  if (width < 12) return catalog()
  supported = catalog((unicode) => {
    const code = unicode.codePointAt(0) ?? 0
    if (unicode.includes('\u200d') && context.measureText(unicode).width > width * 1.3) return false
    if (code < 0x1fa70) return true
    context.clearRect(0, 0, 32, 32)
    context.fillText(unicode, 1, 25)
    const pixels = context.getImageData(0, 0, 32, 32).data
    for (let i = 0; i < pixels.length; i += 4) {
      if (
        pixels[i + 3] > 128 &&
        Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
          Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
          12
      )
        return true
    }
    return false
  })
  return supported
}
const cols = 8,
  pitch = 31
const topRow = (index: number) => Math.floor(Math.max(0, index) / cols)
const glyphs = (folder: boolean) =>
  (folder ? folderSymbols : spaceSymbols).map((key) => ({
    value: 'symbol:' + key,
    name: symbolTitle(key),
    group: -1,
  }))

interface Props {
  value: string
  anchor?: Anchor
  folder?: boolean
  space?: boolean
  onPick: (icon: string) => void
  close?: () => void
}

export function IconPicker({
  value,
  anchor,
  folder = false,
  space = false,
  onPick,
  close = dismiss,
}: Props) {
  const [symbols, change] = useState(folder || !!symbolName(value) || !!macSymbolName(value))
  const [query, search] = useState('')
  const [hot, select] = useState(-1)
  const [row, move] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const motion = useIconMotion()
  const tones = useEmojiTones(onPick, () => field.current?.focus(), space)
  const all = useMemo(() => (symbols ? [] : supportedEmoji()), [symbols])
  const items = useMemo<IconEntry[]>(
    () => (symbols ? glyphs(folder) : searchEmoji(all, query)),
    [query, symbols, folder, all],
  )
  const chosen = items.findIndex((e) => e.value === value || (e.tones && sameEmoji(e.value, value)))
  const shown = (item: IconEntry, i: number) => item.typed ?? (i === chosen ? value : item.value)
  const index = hot >= 0 ? hot : chosen >= 0 ? chosen : 0
  // A category can begin halfway across the first visible row.
  const category = items[Math.min(items.length - 1, (row + 1) * cols - 1)]?.group ?? 0
  const height = folder ? 144 : 272
  const w = 272
  const cx = anchor ? anchor.x + anchor.width / 2 : 50
  const left = Math.max(8, Math.min(cx - w / 2, innerWidth - w - 8))
  const below = (anchor ? anchor.y + anchor.height : 42) + 10
  const above = below + height > innerHeight - 8 && !!anchor && anchor.y >= height + 16
  const top = Math.max(8, Math.min(above ? anchor!.y - height - 10 : below, innerHeight - height - 8))
  const pivot = Math.max(18, Math.min(w - 18, cx - left))
  useLayoutEffect(() => {
    if (!symbols) field.current?.focus()
    else box.current?.focus()
  }, [symbols])
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    el.scrollTop = motion.scrollPosition(!symbols && !query ? topRow(chosen) * pitch : 0)
    move(Math.floor(el.scrollTop / pitch))
    select(-1)
    // Reveal the previous selection when entering a category or clearing
    // search. Picking a different icon must not move the grid under it.
  }, [symbols, query])

  function choose(i: number, tile?: HTMLElement | null, alternate = false) {
    const item = items[i]
    if (!item || tones.panel) return
    const mark = shown(item, i)
    if (item.tones && (alternate || (space && !item.typed))) {
      const button = tile ?? list.current?.querySelector<HTMLElement>('[data-cell="' + i + '"]')
      if (button) tones.show(button, item, mark)
      return
    }
    onPick(mark)
  }
  function key(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || tones.panel) return
    if ((e.altKey && e.key === 'ArrowDown') || e.key === 'ContextMenu') {
      const i = hot >= 0 ? hot : query ? 0 : index
      const tile = list.current?.querySelector<HTMLButtonElement>('[data-cell="' + i + '"]')
      if (tile && items[i]?.tones) {
        e.preventDefault()
        e.stopPropagation()
        tones.show(tile, items[i], shown(items[i], i))
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (query) {
        search('')
        field.current?.focus()
      } else close()
      return
    }
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      const i = hot >= 0 ? hot : query ? 0 : index
      choose(i)
      return
    }
    if (!items.length || e.shiftKey || e.metaKey || e.altKey || e.ctrlKey) return
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && hot < 0 && query) return
    const step = (
      { ArrowDown: cols, ArrowUp: -cols, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>
    )[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    const start = hot < 0 && chosen === -1 ? (step > 0 ? 0 : items.length - 1) : index + step
    const next = Math.max(0, Math.min(items.length - 1, start))
    select(next)
    const el = list.current
    const y = topRow(next) * pitch
    if (el && y < el.scrollTop) el.scrollTop = y
    else if (el && y + pitch > el.scrollTop + el.clientHeight) el.scrollTop = y + pitch - el.clientHeight
  }
  const start = symbols ? 0 : Math.max(0, row - 1) * cols
  const last = symbols ? items.length : (row + 7) * cols
  const style = { left, top, width: w, height, '--pivot': pivot + 'px' } as CSSProperties
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        ref={box}
        className={
          'icon-picker' +
          (above ? ' upward' : '') +
          (folder ? ' folder-only' : '') +
          (space ? ' space-icons' : '')
        }
        style={style}
        role="dialog"
        aria-label="Change Icon"
        tabIndex={-1}
        onKeyDown={key}
      >
        {space && (
          <PopoverSurface
            className="icon-surface"
            width={w}
            height={height}
            tip={pivot}
            above={above}
            radius={26}
          />
        )}
        <header>
          {folder ? (
            <h3>Icon</h3>
          ) : (
            <div role="tablist" aria-label="Icon type">
              {['Emoji', 'Icon'].map((name, i) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={symbols === !!i}
                  onMouseDown={space ? (e) => e.preventDefault() : undefined}
                  onClick={() => {
                    if (symbols === !!i) {
                      if (!symbols) field.current?.focus()
                      return
                    }
                    search((space ? motion.slide(!!i) : undefined) ?? '')
                    change(!!i)
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="remove-symbol"
            disabled={!value}
            aria-label="Remove Icon"
            title="Remove Icon"
            onClick={() => onPick('')}
          >
            {space ? <Trash size={16} /> : <Trash2 size={14} />}
          </button>
        </header>
        <div className="symbol-pages">
          <div ref={motion.page} className="symbol-page">
            {!symbols && (
              <div className="symbol-search">
                <Search size={13} />
                <input
                  type="text"
                  ref={field}
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  aria-label="Search emoji"
                  placeholder="Search"
                  maxLength={128}
                  onChange={(e) => search(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      search('')
                      field.current?.focus()
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            )}
            <div
              ref={list}
              className={'symbol-scroll ' + (symbols ? 'icon-list' : 'emoji-list')}
              onScroll={(e) => move(Math.floor(e.currentTarget.scrollTop / pitch))}
            >
              <div className="symbol-grid" style={{ height: Math.ceil(items.length / cols) * pitch }}>
                {items.slice(start, last).map((item, i) => {
                  const idx = start + i
                  const name = item.name
                  const mark = shown(item, idx)
                  return (
                    <button
                      type="button"
                      key={item.value}
                      data-cell={idx}
                      {...tones.props(item, mark)}
                      tabIndex={-1}
                      title={name}
                      aria-label={name}
                      aria-pressed={value === mark}
                      data-highlight={hot === idx || undefined}
                      onMouseMove={() => {
                        if (hot >= 0) select(-1)
                      }}
                      onClick={(e) => choose(idx, e.currentTarget, e.altKey)}
                      style={{ left: (idx % cols) * pitch, top: topRow(idx) * pitch }}
                    >
                      <SymbolMark icon={mark} size={space ? 15 : 18} />
                    </button>
                  )
                })}
              </div>
              {!items.length && <p>No results</p>}
            </div>
            {!symbols && (
              <div className="emoji-categories">
                {(space ? spaceCategories : tabCategories).map((Glyph, index) => (
                  <button
                    aria-label={emojiGroups[index]}
                    title={emojiGroups[index]}
                    type="button"
                    aria-pressed={!query && category === index}
                    key={index}
                    onClick={() => {
                      select(-1)
                      search('')
                      field.current?.focus()
                      const first = all.findIndex((e) => e.group === index)
                      requestAnimationFrame(() => {
                        if (list.current) {
                          list.current.scrollTop = topRow(first) * pitch
                          select(first)
                        }
                      })
                    }}
                  >
                    <Glyph size={15} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {tones.panel}
      </div>
    </div>
  )
}

export function ChooseIcon({ id, space }: { id: string; space?: boolean }) {
  const s = useUI()
  const selected = space ? s.data.spaces.find((v) => v.id === id) : s.data.items[id]
  const isFolder = !space && s.data.items[id]?.kind === 'folder'
  return (
    <IconPicker
      value={selected?.icon ?? ''}
      folder={isFolder}
      space={space}
      anchor={s.anchor}
      onPick={(icon) => {
        organize(space ? 'Change Space Icon' : 'Change Icon', (d) => {
          const item = space ? d.data.spaces.find((v) => v.id === id) : d.data.items[id]
          if (item) item.icon = icon
          // The existing Space is a live preview. The new-Space form
          // handles its own one-shot selection.
          if (!item || !icon || !space) hidePanel(d)
        })
      }}
    />
  )
}
