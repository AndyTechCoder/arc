import type { ReactNode } from 'react'
import { systemSymbols, type SystemSymbolName } from '../../shared/systemSymbols'
export function NativeMask({
  name,
  image,
  children,
}: {
  name: SystemSymbolName
  image?: string
  children: ReactNode
}) {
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
