import { useEffect, useState } from 'react'
import { ArrowRight, Check, FolderInput } from 'lucide-react'
import { Favicon, AppMark } from '../common/Icons'
import { Lights } from '../common/Controls'
import { THEMES, cloneTheme } from '../../shared/themes'
import { openTab, profileFor } from '../../shared/workspace'
import { get, present, update, useUI } from '../store'
import { welcomeMusic } from '../common/sound'

const favorites = [
  ['YouTube', 'https://www.youtube.com/'],
  ['Google Calendar', 'https://calendar.google.com/'],
  ['Gmail', 'https://mail.google.com/'],
] as const

export function Intro() {
  const [step, setStep] = useState(0)
  const [color, setColor] = useState(0)
  const [sites, setSites] = useState([true, true, false])
  const choices = Object.entries(THEMES).slice(0, 8)
  const sounds = useUI((s) => s.data.settings.sounds)
  useEffect(() => {
    if (sounds && !step) return welcomeMusic()
    return
  }, [sounds, step])
  function finish(skip = false) {
    update((d) => {
      const space = d.data.spaces[0]
      if (!skip) {
        space.theme = cloneTheme(choices[color][1])
        const profile = profileFor(d.data, space)
        favorites.forEach(([title, url], i) => {
          if (!sites[i] || profile.favorites.length >= 12) return
          const tab = openTab(d.data, url, { spaceId: space.id, zone: 'favorites' }, title, false)
          tab.sleeping = true
        })
      }
      d.intro = false
      d.data.onboarded = true
    })
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (get().panel || e.defaultPrevented || e.target instanceof HTMLButtonElement) return
      if (e.key === 'Enter') {
        if (step) finish()
        else setStep(1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className={'intro' + (step ? ' intro-options' : '')}>
      <div className="intro-mesh" />
      <div className="intro-grain" />
      <div className="intro-controls">
        <Lights custom />
        <button onClick={() => finish(true)} aria-label="Skip Setup">
          Skip
        </button>
      </div>
      {!step ? (
        <div className="meet-title">
          <h1>
            Meet the
            <br />
            internet again.
          </h1>
          <button className="welcome-next" aria-label="Continue" onClick={() => setStep(1)}>
            <ArrowRight size={22} strokeWidth={2.7} />
          </button>
        </div>
      ) : (
        <div className="setup">
          <AppMark size={52} />
          <h1>Make Arc yours.</h1>
          <p>Choose a color for your first Space.</p>
          <div className="setup-swatches">
            {choices.map(([name, theme], i) => (
              <button
                key={name}
                title={name}
                aria-label={name}
                aria-pressed={i === color}
                style={{
                  background:
                    'linear-gradient(135deg,' + [...theme.colors, theme.colors.at(-1)].join(',') + ')',
                }}
                onClick={() => setColor(i)}
              >
                {color === i && <Check size={19} strokeWidth={2.6} />}
              </button>
            ))}
          </div>
          <p>Pick a few Favorites to keep in your sidebar.</p>
          <div className="setup-favorites">
            {favorites.map(([name, url], i) => (
              <button
                key={name}
                aria-pressed={sites[i]}
                onClick={() => setSites(sites.map((v, j) => (i === j ? !v : v)))}
              >
                <Favicon url={url} size={19} />
                {name}
                {sites[i] && <Check size={13} />}
              </button>
            ))}
          </div>
          <button className="import-choice" onClick={() => present({ kind: 'import', setup: true })}>
            <FolderInput size={16} />
            Import Spaces or bookmarks…
          </button>
          <button className="primary" onClick={() => finish()}>
            Start Browsing
            <ArrowRight size={17} />
          </button>
          <small>Your data stays on this device. No account required.</small>
        </div>
      )}
    </div>
  )
}
