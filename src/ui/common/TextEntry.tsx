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
  // A page can change its title while its row is being edited. Compare
  // with the initial selection, never with a later page title.
  const initial = useRef(value).current
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (text: string, escape = false) => {
    if (done.current) return
    done.current = true
    const next = text.trim()
    // Storing an unchanged display label would turn it into a permanent
    // custom name and prevent the sidebar from following the document.
    if (escape || next === initial.trim() || (!next && !allowEmpty)) cancel?.()
    else save(next)
    onFinish?.()
  }
  return (
    <input
      ref={ref}
      aria-label={label}
      className="line-edit"
      defaultValue={initial}
      spellCheck={false}
      maxLength={300}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter' || e.key === 'Escape') {
          // A rename can put the keys back on a button during this same
          // event. Return commits the edit without clicking that button.
          e.preventDefault()
          finish(e.currentTarget.value, e.key === 'Escape')
        }
      }}
    />
  )
}
