import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react'
import { PopoverSurface } from '../common/PopoverSurface'
import { toneChoices, toneNames, type IconEntry } from './emoji'

interface Choice {
  name: string
  icons: string[]
  selected: number
  x: number
  y: number
}

// The chooser belongs to the popover, outside its scrolling, virtualized grid.
export function useEmojiTones(pick: (icon: string) => void, restore: () => void, space: boolean) {
  const [choice, setChoice] = useState<Choice>()
  const menu = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const cancel = () => clearTimeout(timer.current)
  useEffect(() => cancel, [])
  useLayoutEffect(() => {
    if (choice)
      menu.current
        ?.querySelector<HTMLButtonElement>('[aria-checked=true]')
        ?.focus({ preventScroll: true })
  }, [choice])

  function show(button: HTMLElement, entry: IconEntry, selected: string) {
    cancel()
    const picker = button.closest<HTMLElement>('.icon-picker')
    if (!entry.tones || !picker) return
    const box = picker.getBoundingClientRect()
    const cell = button.getBoundingClientRect()
    const scale = box.width / picker.offsetWidth
    const icons = toneChoices(entry.value)
    setChoice({
      name: entry.name,
      icons,
      selected: Math.max(0, icons.indexOf(selected)),
      x: (cell.left + cell.width / 2 - box.left) / scale,
      y: (cell.top - box.top) / scale,
    })
  }

  function close() {
    cancel()
    setChoice(undefined)
    restore()
  }

  function props(entry: IconEntry, selected: string): React.ButtonHTMLAttributes<HTMLButtonElement> {
    if (!entry.tones) return {}
    // Pointer capture stays with the original tile through the hold. Hit
    // test at release so the gesture can end on one of the six choices.
    function under(event: PointerEvent<HTMLButtonElement>) {
      const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('button')
      return button && menu.current?.contains(button) ? button : undefined
    }
    return {
      'aria-haspopup': 'menu',
      'aria-expanded': choice?.name === entry.name,
      'aria-keyshortcuts': 'Alt+ArrowDown',
      onContextMenu: (event) => {
        event.preventDefault()
        event.stopPropagation()
        show(event.currentTarget, entry, selected)
      },
      onPointerDown: (event) => {
        if (!event.isPrimary || event.button !== 0) return
        cancel()
        const { currentTarget: button, pointerId } = event
        timer.current = window.setTimeout(() => {
          if (!button.isConnected || !button.matches(':active')) return
          button.setPointerCapture(pointerId)
          show(button, entry, selected)
        }, 360)
      },
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      onPointerMove: (event) => {
        if (menu.current) under(event)?.focus({ preventScroll: true })
      },
      onPointerUp: (event) => {
        cancel()
        if (menu.current) under(event)?.click()
      },
    }
  }

  const left = choice ? Math.max(0, Math.min(76, choice.x - 98)) : 0
  const above = !!choice && choice.y + 43 + 38 > 267
  const panel = choice && (
    <div
      className="tone-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault()
          close()
        }
      }}
    >
      <div
        ref={menu}
        className={'emoji-tones' + (above ? ' above' : '')}
        style={
          { left, top: choice.y + (above ? -49 : 43), '--tip': choice.x - left + 'px' } as CSSProperties
        }
        role="menu"
        aria-label={'Skin tone for ' + choice.name}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape' || e.key === 'Tab') {
            e.preventDefault()
            close()
            return
          }
          const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
          const index = buttons.indexOf(e.target as HTMLButtonElement)
          const next: Record<string, number> = {
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
            ArrowUp: index - 1,
            ArrowDown: index + 1,
            Home: 0,
            End: buttons.length - 1,
          }
          if (Object.hasOwn(next, e.key)) {
            e.preventDefault()
            buttons[(next[e.key] + buttons.length) % buttons.length].focus({ preventScroll: true })
          }
        }}
      >
        {space && (
          <PopoverSurface
            className="tone-surface"
            width={196}
            height={37}
            tip={choice.x - left}
            above={above}
            radius={18.5}
          />
        )}
        {choice.icons.map((icon, i) => (
          <button
            key={icon}
            type="button"
            role="menuitemradio"
            tabIndex={-1}
            aria-label={toneNames[i] + ' skin tone'}
            aria-checked={i === choice.selected}
            onPointerMove={(e) => {
              if (e.currentTarget !== document.activeElement)
                e.currentTarget.focus({ preventScroll: true })
            }}
            onClick={() => {
              close()
              pick(icon)
            }}
          >
            {icon}
          </button>
        ))}
      </div>
    </div>
  )

  return { panel, props, show, close }
}
