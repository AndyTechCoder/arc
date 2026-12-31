import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

interface Option<T> {
  value: T
  label: string
  detail?: string
  more?: string
  explanation: ReactNode
}

// Reading an explanation is independent of selecting the radio. A new
// selection closes the other explanations and opens just the chosen one.
export function RadioChoices<T extends string | boolean>({
  label,
  selected,
  disabled,
  choose,
  choices,
  initiallyOpen = true,
}: {
  label: string
  selected?: T
  disabled?: boolean
  choose: (value: T) => void
  choices: Option<T>[]
  initiallyOpen?: boolean
}) {
  const group = useId()
  const previous = useRef(selected)
  const [open, expand] = useState<T[]>(() => (selected !== undefined && initiallyOpen ? [selected] : []))
  useLayoutEffect(() => {
    if (previous.current === selected) return
    previous.current = selected
    expand(selected === undefined ? [] : [selected])
  }, [selected])
  if (selected === undefined) return null
  return (
    <div className="ws-radio-options" role="radiogroup" aria-label={label}>
      {choices.map(({ value, label, detail, more, explanation }) => {
        const expanded = open.includes(value)
        const id = group + '-' + value
        return (
          <div key={id} className="ws-radio-option">
            <div className="ws-radio-control">
              <label>
                <input
                  type="radio"
                  name={group}
                  aria-label={label}
                  checked={selected === value}
                  disabled={disabled}
                  onChange={() => choose(value)}
                />
                {detail ? (
                  <span className="ws-name">
                    {label}
                    <span className="ws-detail">{detail}</span>
                  </span>
                ) : (
                  label
                )}
              </label>
              <button
                type="button"
                className="ws-radio-chevron"
                aria-label={more ?? 'Learn more about “' + label + '”'}
                aria-controls={id}
                aria-expanded={expanded}
                onClick={() => expand(expanded ? open.filter((v) => v !== value) : [...open, value])}
              >
                <ChevronDown size={16} strokeWidth={2.25} />
              </button>
            </div>
            <div id={id} className="ws-radio-explanation" aria-hidden={!expanded}>
              {explanation}
            </div>
          </div>
        )
      })}
    </div>
  )
}
