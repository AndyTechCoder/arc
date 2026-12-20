import type { ReactNode } from 'react'
import { systemSymbols, type SystemSymbolName } from '../../shared/systemSymbols'
import { useUI } from '../store'

// Keep a vector fallback for platforms and OS versions without the named symbol.
export function SystemSymbol({ name, children }: { name: SystemSymbolName; children: ReactNode }) {
  const image = useUI((s) => s.systemMasks?.[name])
  if (!image) return <>{children}</>
  const [, , , width, height] = systemSymbols[name]
  return (
    <span
      aria-hidden
      data-system-symbol={name}
      style={{
        display: 'inline-block',
        flex: 'none',
        backgroundColor: 'currentColor',
        width,
        height,
        maskImage: 'url("' + image + '")',
        maskSize: '100% 100%',
      }}
    />
  )
}
