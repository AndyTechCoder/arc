import { useLayoutEffect, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import type { ThemePanelModel, ThemePanelInput } from '../../shared/themePanel'
import { themeValues } from '../../shared/themes'
import { ThemeSurface } from './ThemeSurface'

declare global {
  interface Window {
    themePanel: {
      start(model: (initial: ThemePanelModel) => void, close: () => void): void
      send(input: ThemePanelInput): void
    }
  }
}

const { start, send } = window.themePanel

function Palette({ model, closing }: { model: ThemePanelModel; closing: boolean }) {
  const [theme, change] = useState(model.value)
  const [appearance, setAppearance] = useState(model.appearance)
  const [page, turn] = useState(model.page)
  const [leaving, finish] = useState(false)
  const dark = appearance === 'auto' ? model.systemDark : appearance === 'dark'
  const colors = themeValues(theme, dark, { systemDark: model.systemDark, surface: 'picker' })
  useLayoutEffect(() => {
    send({ kind: 'ready' })
  }, [])
  useLayoutEffect(() => {
    if (!model.mac) return
    const card = document.querySelector<HTMLElement>('.theme-editor')
    if (!card) return
    let frame = 0
    const sync = () => {
      const scale = card.getBoundingClientRect().width / card.offsetWidth
      send({ kind: 'glass', scale, dark })
      if (card.getAnimations().some((a) => a.playState === 'running'))
        frame = requestAnimationFrame(sync)
    }
    sync()
    return () => cancelAnimationFrame(frame)
  }, [dark, leaving, model.mac])
  return (
    <div
      className={[
        'app',
        'palette-window',
        model.mac ? 'mac' : '',
        dark ? 'dark' : '',
        model.animations ? '' : 'reduce-motion',
      ].join(' ')}
      style={colors.style as CSSProperties}
      onPointerOver={(e) => {
        const el = e.target instanceof Element && e.target.closest<HTMLElement>('[data-tip]')
        if (el && !el.title) el.title = el.dataset.tip ?? ''
      }}
    >
      <ThemeSurface
        value={theme}
        change={(value) => {
          change(value)
          send({ kind: 'theme', value })
        }}
        onClosing={() => finish(true)}
        onClose={() => send({ kind: 'done' })}
        x={0}
        y={model.y}
        navigating={closing}
        appearance={appearance}
        savedPage={page}
        dark={model.systemDark}
        animations={model.animations}
        appearanceChanged={(value) => {
          setAppearance(value)
          send({ kind: 'appearance', value })
        }}
        pageChanged={(value) => {
          turn(value)
          send({ kind: 'page', value })
        }}
        tick={() => send({ kind: 'tick' })}
        detached
        flip={model.flip}
      />
    </div>
  )
}

const root = createRoot(document.getElementById('root')!)
let initial: ThemePanelModel | undefined
start(
  (model) => {
    initial = model
    root.render(<Palette model={model} closing={false} />)
  },
  () => {
    if (initial) root.render(<Palette model={initial} closing />)
  },
)
