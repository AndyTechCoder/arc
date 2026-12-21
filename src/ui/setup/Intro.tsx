import { useEffect, useState } from 'react'
import { Check, Volume2, VolumeX } from 'lucide-react'
import { WelcomeMesh } from './WelcomeMesh'
import { SignupNotice, WelcomeMark, WelcomeType, welcomeMotion } from './WelcomeType'
import { BrowserDemo } from './preview/BrowserDemo'
import { Favicon, AppMark } from '../common/Icons'
import { Lights } from '../common/Controls'
import { THEMES, cloneTheme } from '../../shared/themes'
import { openTab, profileFor } from '../../shared/workspace'
import { get, present, update, useUI, request } from '../store'
import { welcomeMusic } from '../common/sound'

const favorites = [
  ['YouTube', 'https://www.youtube.com/'],
  ['Google Calendar', 'https://calendar.google.com/'],
  ['Gmail', 'https://mail.google.com/'],
] as const

export function Intro() {
  const [step, setStep] = useState(0)
  const [skipMotion, settle] = useState(
    () => !get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    if (get().platform !== 'darwin') return
    const done = () => void request('endDim', undefined)
    if (skipMotion || step) {
      done()
      return
    }
    const timer = setTimeout(done, 6800)
    return () => clearTimeout(timer)
  }, [skipMotion, step])
  const [color, setColor] = useState(0)
  const [sites, setSites] = useState([true, true, false])
  const choices = Object.entries(THEMES).slice(0, 8)
  const mac = useUI((s) => s.platform === 'darwin')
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
      if (get().panel || e.defaultPrevented || e.repeat) return
      if (e.key === 'Escape' && step === 2) {
        e.preventDefault()
        e.stopPropagation()
        setStep(1)
        return
      }
      if (e.key === 'Escape' && !step && !skipMotion) {
        e.preventDefault()
        e.stopPropagation()
        settle(true)
        return
      }
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        if (step) finish()
        else setStep(1)
      }
    }
    window.addEventListener('keydown', onKey, true)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const changed = () => {
      if (reduce.matches) settle(true)
    }
    reduce.addEventListener('change', changed)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      reduce.removeEventListener('change', changed)
    }
  })
  return (
    <div
      className={
        'intro' + (step ? ' intro-options' : '') + (skipMotion || step ? ' settled' : ' starting')
      }
      onClick={(e) => {
        if (!(e.target as Element).closest('button') && !step) settle(true)
      }}
    >
      <WelcomeMesh />
      <div className="intro-controls">
        <Lights custom />
        <button
          className="sound-switch"
          aria-label={sounds ? 'Mute sound' : 'Enable sound'}
          onClick={() =>
            update((d) => {
              d.data.settings.sounds = !d.data.settings.sounds
            })
          }
        >
          {sounds ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <button onClick={() => finish(true)} aria-label="Skip Setup">
          Skip
        </button>
      </div>
      {!step ? (
        <>
          <WelcomeMark />
          <div className="meet-title" style={welcomeMotion}>
            <WelcomeType />
            <button className="welcome-next" aria-label="Continue" onClick={() => setStep(1)}>
              <svg
                viewBox="0 0 18 16"
                width="18"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2 8.5H15M10 3.3L15.2 8.5L10 13.7" />
              </svg>
            </button>
          </div>
        </>
      ) : (
        <>
          <BrowserDemo />
          <div className="setup">
            <div className="setup-content" key={step}>
              <WelcomeMark compact />
              {step === 1 ? (
                <>
                  <SignupNotice />
                  <p>
                    Arc Rebuilt works without an account. Your data stays on this{' '}
                    {mac ? 'Mac' : 'device'}.{' '}
                    <button onClick={() => setStep(2)}>Pick a theme and Favorites</button> or start with
                    the defaults.
                  </p>
                </>
              ) : (
                <>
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
                            'linear-gradient(135deg,' +
                            [...theme.colors, theme.colors.at(-1)].join(',') +
                            ')',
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
                </>
              )}
              <button className="setup-start" onClick={() => finish()}>
                <span>
                  <AppMark size={17} />
                </span>
                Start Browsing
              </button>
              {step === 1 ? (
                <div className="setup-sources">
                  <button className="import-choice" onClick={() => present({ kind: 'switchArc' })}>
                    Switch from Arc…
                  </button>
                  <button
                    className="import-choice"
                    onClick={() => present({ kind: 'import', setup: true })}
                  >
                    Import Spaces or bookmarks…
                  </button>
                </div>
              ) : (
                <button className="import-choice" onClick={() => setStep(1)}>
                  Back
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
