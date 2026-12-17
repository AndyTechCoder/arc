import { General } from './General'
import { useEffect } from 'react'
import { Advanced } from './Advanced'
import { Max } from './Max'
import { ToolbarGlyph } from './ToolbarGlyph'
import { request, useUI } from '../store'
import { Lights } from '../common/Controls'
import { settings } from '../browser/actions'
import { Card, preference } from './Fields'
import { Account } from './Account'
import { Profiles } from './Profiles'
import { Shortcuts } from './Shortcuts'
import { Links } from './Links'

function Icon() {
  const selected = useUI((s) => s.data.settings.icon)
  return (
    <>
      <p>Choose an icon for Arc in your Dock.</p>
      <Card className="icons-list">
        {['The Original Arc', 'Candy', 'Hologram', 'Neon', 'Fluted Glass', 'Schoolbook', 'Colorful'].map(
          (title, i) => (
            <button
              role="radio"
              aria-checked={selected === i}
              className="app-icon-choice"
              key={title}
              onClick={() => preference('icon', i)}
            >
              <i />
              <img width={64} height={64} alt="" src={i ? './icon-' + i + '.png' : './icon.png'} />
              <span>
                {title}
                {selected === i && <small>CURRENT ICON</small>}
              </span>
            </button>
          ),
        )}
      </Card>
    </>
  )
}

const sections = [
  ['Account', Account],
  ['General', General],
  ['Profiles', Profiles],
  ['Max', Max],
  ['Links', Links],
  ['Shortcuts', Shortcuts],
  ['Icon', Icon],
  ['Advanced', Advanced],
] as const

export function Settings() {
  const section = useUI((s) => s.settingsSection)
  const name = useUI((s) => s.data.settings.accountName)
  const display = name.split(' ')[0] || 'Account'
  const [selected, Pane] = sections.find(([id]) => id === section.split('/')[0]) ?? sections[0]
  useEffect(() => {
    void request('setTitle', selected === 'Account' ? display : selected)
  }, [selected, display])
  return (
    <section className="settings-window">
      <header>
        <Lights />
        {selected === 'Account' ? display : selected}
      </header>
      <div role="tablist" aria-label="Settings">
        {sections.map(([id], i) => (
          <button
            role="tab"
            aria-selected={selected === id}
            key={id}
            id={'pref-' + id}
            tabIndex={selected === id ? 0 : -1}
            aria-controls="pref-pane"
            onKeyDown={(e) => {
              if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
              const n = sections.length
              const next = (
                { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<
                  string,
                  number
                >
              )[e.key]
              if (!Number.isInteger(next)) return
              e.preventDefault()
              const to = sections[next][0]
              settings(to)
              document.getElementById('pref-' + to)?.focus()
            }}
            onClick={() => settings(id)}
          >
            <ToolbarGlyph name={id} />
            <span>{id === 'Account' ? display : id}</span>
          </button>
        ))}
      </div>
      <section
        className={'settings-body ' + selected.toLowerCase() + '-settings'}
        key={selected}
        role="tabpanel"
        id="pref-pane"
        aria-labelledby={'pref-' + selected}
        onScroll={(e) => e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollTop > 0)}
      >
        <Pane />
      </section>
    </section>
  )
}
