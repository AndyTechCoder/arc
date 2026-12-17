import { useEffect, useState, useId, type CSSProperties, type KeyboardEvent } from 'react'
import { CircleHelp, Keyboard, Play, Pause, RotateCcw } from 'lucide-react'
import { keyFor, shortcutParts } from '../../../shared/commands'
import { isMac, useUI } from '../../store'
import { execute } from '../../browser/actions'
import { AppMark } from '../../common/Icons'
import { usePlayer } from './player'
import { lessons } from './timeline'
import './tour.css'

const content = {
  pin: [
    'Pin tabs to save for later',
    'Like a bookmarks bar, your Pinned Tabs keep the things you need within reach.',
    '#7954d4',
  ],
  spaces: [
    'Spaces for work and life',
    'Spaces give you separate sidebars for projects, work, life, and hobbies.',
    '#2676cf',
  ],
  split: [
    'Multitask with Split View',
    'Drag a tab from your sidebar into the middle of the screen to create a Split View.',
    '#e75b42',
  ],
  newTab: ['Open your first tab', 'Start browsing by clicking New Tab in your sidebar', '#19835e'],
}
function NewTabHint({ visible }: { visible: boolean }) {
  const mac = isMac()
  const binding = useUI((s) => keyFor('newTab', s.data.settings.shortcuts, mac))
  const parts = shortcutParts(binding, mac)
  const [pressed, set] = useState<string[]>([])
  useEffect(() => {
    if (!visible) {
      set([])
      return
    }
    const update = (event: globalThis.KeyboardEvent) => {
      const flags = [
        (mac ? event.metaKey : event.ctrlKey) && 'Mod',
        mac && event.ctrlKey && 'Ctrl',
        event.altKey && 'Alt',
        event.shiftKey && 'Shift',
      ]
      if (
        event.type === 'keydown' &&
        event.key.length === 1 &&
        event.key.toUpperCase() === binding.split('+').at(-1)
      )
        flags.push(event.key.toUpperCase())
      set(flags.filter(Boolean) as string[])
    }
    const clear = () => set([])
    window.addEventListener('keydown', update)
    window.addEventListener('keyup', update)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', update)
      window.removeEventListener('keyup', update)
      window.removeEventListener('blur', clear)
    }
  }, [mac, binding, visible])
  const held = shortcutParts(pressed.join('+'), mac)
  if (!parts.length) return <>.</>
  return (
    <>
      {' '}
      or typing{' '}
      <span className="lesson-keys">
        {parts.map((part, i) => (
          <kbd key={i} data-held={held.includes(part)}>
            {part}
          </kbd>
        ))}
      </span>
      .
    </>
  )
}

export function Tour({ visible, pageId }: { visible: boolean; pageId: string }) {
  const { ended, paused, toggle, choose, canvas, arc, index, resumed } = usePlayer(pageId, visible)
  const id = useId()
  const current = content[lessons[index]]
  function key(e: KeyboardEvent<HTMLButtonElement>, which: number) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const target = (
      { ArrowDown: (which + 1) % 4, ArrowUp: (which + 3) % 4, Home: 0, End: 3 } as Record<string, number>
    )[e.key]
    if (target === undefined) return
    e.preventDefault()
    e.currentTarget.parentElement?.querySelectorAll('button')[target].focus()
    choose(target)
  }
  const label = ended ? 'Restart Playlist' : paused ? 'Play' : 'Pause'
  return (
    <div className="internal arc-tour" data-resumed={resumed}>
      <div className="tour-scene">
        <header>
          <AppMark size={58} />
          <h1>Let’s settle in!</h1>
          <p>Here are the basics.</p>
        </header>
        <div className="tour-main">
          <div className="lesson-list" role="group" aria-label="Arc basics">
            {lessons.map((lesson, i) => {
              const [title, subtitle, color] = content[lesson]
              const active = index === i
              return (
                <button
                  key={lesson}
                  className="lesson"
                  type="button"
                  style={{ '--lesson': color, '--order': i } as CSSProperties}
                  aria-label={title}
                  aria-pressed={active}
                  aria-controls={id}
                  onClick={() => choose(i)}
                  onKeyDown={(e) => key(e, i)}
                >
                  <span className="lesson-number" aria-hidden="true">
                    {i + 1}
                    {active && (
                      <svg viewBox="0 0 32 32">
                        <circle ref={arc} cx="16" cy="16" r="14.5" pathLength="1" />
                      </svg>
                    )}
                  </span>
                  <span className="lesson-copy">
                    <strong>{title}</strong>
                    <span>
                      {subtitle}
                      {lesson === 'newTab' && <NewTabHint visible={visible && active} />}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            className="lesson-preview"
            id={id}
            aria-label={label + ' — ' + current[0]}
            data-state={ended ? 'ended' : paused ? 'paused' : 'playing'}
            onClick={toggle}
          >
            <canvas ref={canvas} aria-hidden="true" width={1536} height={960} />
            <span className="lesson-overlay">
              <span>
                {ended ? (
                  <RotateCcw size={21} />
                ) : paused ? (
                  <Play size={21} fill="currentColor" />
                ) : (
                  <Pause size={21} fill="currentColor" />
                )}
                {ended && label}
              </span>
            </span>
          </button>
        </div>
        <footer>
          <button onClick={() => execute('shortcuts')}>
            <Keyboard size={18} />
            Learn Essential Shortcuts
          </button>
          <button onClick={() => execute('helpCenter')}>
            <CircleHelp size={17} />
            Help &amp; Resources
          </button>
        </footer>
      </div>
    </div>
  )
}
