import type { ButtonHTMLAttributes } from 'react'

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
