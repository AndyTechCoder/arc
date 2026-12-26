import { useEffect, useRef } from 'react'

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

export function TextEntry({
  onFinish,
  value,
  allowEmpty,
  save,
  cancel,
  label,
}: {
  onFinish?: () => void
  value: string
  allowEmpty?: boolean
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
    else save(allowEmpty ? text.trim() : text.trim() || value)
    onFinish?.()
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
