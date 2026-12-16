import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, Minus, Plus, X } from 'lucide-react'
import { keyFor, shortcutText } from '../../shared/commands'
import { dismiss, get, isMac, request, update, useUI } from '../store'
import { archiveLittle } from '../browser/navigation'

export function Keys({ action, keys }: { action?: string; keys?: string }) {
  const custom = useUI((s) => s.data.settings.shortcuts)
  const text = shortcutText(keys ?? keyFor(action!, custom), isMac())
  return text ? <kbd>{text}</kbd> : null
}

export function IconButton({
  label,
  action,
  children,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; action?: string }) {
  const [pos, setPos] = useState<DOMRect>()
  const timer = useRef<number>(0)
  const hide = () => {
    window.clearTimeout(timer.current)
    setPos(undefined)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <button
      type="button"
      aria-label={label}
      className={'icon-btn ' + className}
      onMouseEnter={(e) => {
        const target = e.currentTarget
        timer.current = window.setTimeout(() => {
          if (target.matches(':hover') && !get().drag) setPos(target.getBoundingClientRect())
        }, 610)
      }}
      onMouseLeave={hide}
      onMouseDown={hide}
      onBlur={hide}
      {...rest}
    >
      {children}
      {pos &&
        createPortal(
          <div
            className="tip"
            style={{
              left: Math.min(innerWidth - 75, Math.max(75, pos.x + pos.width / 2)),
              top: pos.bottom + 36 > innerHeight ? pos.top - 34 : pos.bottom + 6,
            }}
          >
            {label}
            {action && <Keys action={action} />}
          </div>,
          document.body,
        )}
    </button>
  )
}

export function Lights() {
  const full = useUI((s) => s.fullscreen)
  const mac = isMac()
  return (
    <div className={'lights' + (mac || full ? ' native' : '')} aria-hidden={mac || full}>
      {!mac && !full && (
        <>
          <button
            className="close-light"
            aria-label="Close Window"
            onClick={() => {
              if (get().options.mode === 'little') archiveLittle()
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
            onClick={(e) => void request('window', e.altKey ? 'fullscreen' : 'maximize')}
          >
            <Plus />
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
}: {
  children: ReactNode
  width?: number
  height?: number
  className?: string
  close?: () => void
  point?: { x: number; y: number }
}) {
  const anchor = useUI((s) => s.anchor)
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(height)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new ResizeObserver(() => setSize(el.offsetHeight))
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  const x = point?.x ?? anchor?.x ?? 12
  const y = point?.y ?? (anchor ? anchor.y + anchor.height + 6 : 48)
  const left = Math.min(Math.max(8, x), innerWidth - width - 8)
  const top = Math.max(8, Math.min(innerHeight - size - 10, y))
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div ref={ref} className={'popover ' + className} style={{ left, top, width }}>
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
  label: string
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
