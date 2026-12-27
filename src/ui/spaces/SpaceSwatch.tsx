import type { CSSProperties } from 'react'
import { themeValues } from '../../shared/themes'
import type { Space, Theme } from '../../shared/types'
import { SymbolMark } from '../common/SymbolMark'
import { useUI } from '../store'

type Props = {
  space: Pick<Space, 'icon' | 'name'>
  theme: Theme
  className: string
  size?: number
}

export function SpaceSwatch({ space, theme, className, size = 14 }: Props) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const { style } = themeValues(theme, dark)
  return (
    <span className={'space-preview ' + className} style={style as CSSProperties} aria-hidden>
      {space.icon ? (
        <SymbolMark icon={space.icon} size={size} />
      ) : (
        <span>{Array.from(space.name)[0]}</span>
      )}
    </span>
  )
}
