import { memoryLevels, sleepDelay, type MemorySaver } from '../../shared/memorySaver'
import { patchWorkspace, useUI } from '../store'
import { Switch } from './Rows'

export function MemorySaverOptions() {
  const prefs = useUI((s) => s.data.settings)
  const enabled = !!sleepDelay(prefs)
  const level = prefs.memorySaver?.level ?? 'timer'
  function change(selection: MemorySaver['level'], on = true, timer?: number) {
    patchWorkspace((d) => {
      d.settings.memorySaver = { level: selection, enabled: on }
      if (selection === 'timer' && on) d.settings.sleepMinutes = timer ?? (d.settings.sleepMinutes || 30)
    })
  }
  return (
    <>
      <Switch
        label="Memory Saver"
        detail="Pause background tabs with sustained high CPU use and put inactive tabs to sleep to free up memory. Calls, playback, edited forms and some work and messaging apps stay active."
        value={enabled}
        change={(on) => change(level, on)}
      />
      {enabled && (
        <div
          className="ws-shortcut-keys ws-memory-options"
          role="radiogroup"
          aria-label="Memory saver options"
        >
          {([0, 1, 2] as const).map((index) => {
            const option = memoryLevels[index]
            const title = index === 1 ? 'Balanced (recommended)' : option.title
            return (
              <label className="ws-row" key={index}>
                <input
                  type="radio"
                  name="memory"
                  aria-label={title}
                  aria-describedby={'saver-' + index}
                  checked={level === index}
                  onChange={() => change(index)}
                />
                <span className="ws-name">
                  {title}
                  <span className="ws-detail" id={'saver-' + index}>
                    {option.description}
                  </span>
                </span>
              </label>
            )
          })}
          <div className="ws-row">
            <label className="ws-timer">
              <input
                type="radio"
                name="memory"
                checked={level === 'timer'}
                onChange={() => change('timer')}
              />
              Custom timer
            </label>
            {level === 'timer' && (
              <select
                aria-label="Put inactive tabs to sleep after"
                value={prefs.sleepMinutes}
                onChange={(event) => change('timer', true, Number(event.target.value))}
              >
                {[5, 15, 30, 60, 120, 240, 360].map((n) => (
                  <option key={n} value={n}>
                    {n < 60 ? n + ' minutes' : n === 60 ? '1 hour' : n / 60 + ' hours'}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}
    </>
  )
}
