import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { Check, Minus, Plus, X } from 'lucide-react'
import { keyFor, shortcutText } from '../../shared/commands'
import { dismiss, isMac, request, update, useUI } from '../store'

export function Keys({ action, keys }: { action?: string; keys?: string }) {
  const custom = useUI((s) => s.data.settings.shortcuts)
  const text = shortcutText(keys ?? keyFor(action!, custom, isMac()), isMac())
  return text ? <kbd>{text}</kbd> : null
}

export function IconButton({
  label,
  action,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; action?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-tip-action={action}
      className={'icon-btn ' + className}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Lights({ custom = false }: { custom?: boolean } = {}) {
  const full = useUI((s) => s.fullscreen)
  const mac = isMac() && !custom
  const little = useUI((s) => s.options.mode === 'little')
  return (
    <div className={'lights' + (mac || full ? ' native' : '')} aria-hidden={mac || full}>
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
  frame,
}: {
  children: ReactNode
  width?: number
  height?: number
  className?: string
  close?: () => void
  point?: { x: number; y: number }
  arrow?: boolean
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
  const x = point?.x ?? anchor?.x ?? 12
  const y = point?.y ?? (anchor ? anchor.y + anchor.height + 6 : 48)
  const left = Math.min(Math.max(8, x), innerWidth - width - 8)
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
          visibility: ready ? undefined : 'hidden',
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

export function Toggle({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      className="toggle"
      disabled={disabled}
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  )
}

export function CheckBox({
  label,
  checked,
  onChange,
}: {
  label: ReactNode
  checked: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      className="checkbox"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <i>{checked && <Check size={11} strokeWidth={3} />}</i>
      {label}
    </button>
  )
}

export function LineEdit({
  value,
  save,
  cancel,
  label,
}: {
  value: string
  save: (value: string) => void
  cancel?: () => void
  label: string
}) {
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (text: string, escape = false) => {
    if (done.current) return
    done.current = true
    if (escape && cancel) cancel()
    else save(text.trim() || value)
    update((s) => {
      s.editing = undefined
    })
  }
  return (
    <input
      ref={ref}
      aria-label={label}
      className="line-edit"
      defaultValue={value}
      spellCheck={false}
      maxLength={300}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') finish(e.currentTarget.value)
        if (e.key === 'Escape') finish(value, true)
      }}
    />
  )
}
