import type { CSSProperties } from 'react'
import { themeValues } from '../../shared/themes'
import type { Appearance, Space, Theme } from '../../shared/types'
import { SymbolMark } from '../common/SymbolMark'
import { isMac, useUI } from '../store'

type Props = {
  space: Pick<Space, 'icon' | 'name'>
  theme: Theme
  className: string
  size?: number
  appearance?: Appearance
}

export function SpaceSwatch({ space, theme, className, size = 14, appearance }: Props) {
  // The pending Switch choice changes only these swatches. Applying the
  // native appearance would immediately change all windows and websites.
  const mode = useUI((s) => appearance ?? s.data.settings.appearance)
  const systemDark = useUI((s) => s.systemDark)
  const dark = mode === 'auto' ? systemDark : mode === 'dark'
  const { style } = themeValues(theme, dark, {
    systemDark: !isMac() && appearance ? dark : systemDark,
    surface: 'preview',
  })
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
