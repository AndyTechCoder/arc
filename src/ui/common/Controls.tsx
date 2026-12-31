import { TextEntry } from './TextEntry'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
  type RefObject,
} from 'react'
import { Check, Minus, Plus, X } from 'lucide-react'
import { keyFor, shortcutText } from '../../shared/commands'
import { dismiss, isMac, request, update, useUI } from '../store'

export function Keys({ action, keys }: { action?: string; keys?: string }) {
  const custom = useUI((s) => s.data.settings.shortcuts)
  const text = shortcutText(keys ?? keyFor(action!, custom, isMac()), isMac())
  return text ? <kbd>{text}</kbd> : null
}

export { IconButton } from './IconButton'

export function Lights({ custom = false }: { custom?: boolean } = {}) {
  const full = useUI((s) => s.fullscreen)
  const mac = isMac() && !custom
  const little = useUI((s) => s.options.mode === 'little')
  return (
    <div className={'lights' + (mac || full ? ' native' : '')} aria-hidden={mac || full}>
      {mac && !full && (
        <>
          <span />
          <span />
          <span />
        </>
      )}
      {!mac && !full && (
        <>
          <button
            className="close-light"
            aria-label="Close Window"
            onClick={() => {
              void request('window', 'close')
            }}
          >
            <X />
          </button>
          <button
            className="min-light"
            aria-label="Minimize Window"
            onClick={() => void request('window', 'minimize')}
          >
            <Minus />
          </button>
          <button
            className="zoom-light"
            aria-label="Zoom Window"
            onClick={(e) => void request('window', e.altKey !== isMac() ? 'fullscreen' : 'maximize')}
          >
            {little ? (
              <svg viewBox="0 0 12 12" fill="currentColor" aria-hidden>
                <path d="M1 9V2Q1 1 2 1H9ZM11 3V10Q11 11 10 11H3Z" />
              </svg>
            ) : (
              <Plus />
            )}
          </button>
        </>
      )}
    </div>
  )
}

export function Modal({
  children,
  className = '',
  label,
  close = dismiss,
  style,
}: {
  children: ReactNode
  className?: string
  label: string
  close?: () => void
  style?: CSSProperties
}) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-label={label}
        aria-modal="true"
        className={'dialog ' + className}
        style={style}
      >
        {children}
      </div>
    </div>
  )
}

export function Popover({
  children,
  width = 244,
  height = 300,
  className = '',
  close = dismiss,
  point,
  arrow = false,
  inset = 8,
  focusOnOpen,
  frame,
}: {
  children: ReactNode
  width?: number
  height?: number
  className?: string
  close?: () => void
  point?: { x: number; y: number }
  arrow?: boolean
  inset?: number
  focusOnOpen?: RefObject<HTMLElement | null>
  frame?: (width: number, height: number, tip?: number) => ReactNode
}) {
  const anchor = useUI((s) => s.anchor)
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(height)
  // Let the compositor present the modal mouse shield before making a
  // menu over a webview interactive. Measuring while hidden also prevents
  // the first row from jumping after ResizeObserver reports its size.
  const [ready, show] = useState(
    () => !document.querySelector('.page-frame.visible webview') || className.includes('edit-pin'),
  )
  useEffect(() => {
    if (ready) return
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => show(true))
    })
    return () => cancelAnimationFrame(id)
  }, [ready])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setSize(el.offsetHeight)
    if (frame) measure()
    const obs = new ResizeObserver(measure)
    obs.observe(el)
    return () => obs.disconnect()
  }, [frame])
  useLayoutEffect(() => {
    // A keyboard-driven dialog must receive an immediate Arrow key even
    // while the mouse shield is waiting for its first composited frame.
    focusOnOpen?.current?.focus({ preventScroll: true })
  }, [focusOnOpen])
  const x = point?.x ?? anchor?.x ?? 12
  const y = point?.y ?? (anchor ? anchor.y + anchor.height + 6 : 48)
  const left = Math.min(Math.max(inset, x), innerWidth - width - inset)
  const top = Math.max(8, Math.min(innerHeight - size - 10, y))
  const tip =
    arrow && anchor && y <= top + 1
      ? Math.max(23, Math.min(width - 23, anchor.x + anchor.width / 2 - left))
      : undefined
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        ref={ref}
        className={'popover ' + className}
        style={{
          left,
          top,
          width,
          visibility: ready || focusOnOpen ? undefined : 'hidden',
          opacity: ready || !focusOnOpen ? undefined : 0,
          pointerEvents: ready || !focusOnOpen ? undefined : 'none',
          animationPlayState: ready ? undefined : 'paused',
          transformOrigin: frame && tip !== undefined ? `${tip}px -11px` : undefined,
        }}
      >
        {frame
          ? frame(width, size, tip)
          : tip !== undefined && <i className="popover-tip" aria-hidden style={{ left: tip }} />}
        {children}
      </div>
    </div>
  )
}

export { Toggle } from './TextEntry'

export function CheckBox({
  disabled,
  label,
  checked,
  onChange,
}: {
  label: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      className="checkbox"
      disabled={disabled}
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <i>{checked && <Check size={11} strokeWidth={3} />}</i>
      {label}
    </button>
  )
}

export function LineEdit(props: Omit<Parameters<typeof TextEntry>[0], 'onFinish'>) {
  return (
    <TextEntry
      {...props}
      onFinish={() =>
        update((s) => {
          s.editing = undefined
        })
      }
    />
  )
}
