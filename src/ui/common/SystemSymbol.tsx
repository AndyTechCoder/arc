import { NativeMask } from './NativeMask'
import type { ReactNode } from 'react'
import type { SystemSymbolName } from '../../shared/systemSymbols'
import { useUI } from '../store'

// Keep a vector fallback for platforms and OS versions without the named symbol.
export function SystemSymbol({ name, children }: { name: SystemSymbolName; children: ReactNode }) {
  const image = useUI((s) => s.systemMasks?.[name])
  return (
    <NativeMask name={name} image={image}>
      {children}
    </NativeMask>
  )
}
