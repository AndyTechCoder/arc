import { createElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  chooseSize,
  fontPresets,
  fontSizes,
  minimumSizes,
  fontSlots,
  pageFonts,
  scriptFonts,
  type FontField,
} from '../../shared/pageFonts'
import { notifyError, request, useUI } from '../store'
import { editProfile, Jump, Row, type SectionProps } from './Rows'
import { useExtensions } from '../browser/Utility'
import { openURL } from '../browser/navigation'
import { extensionsURL } from '../../shared/webUI'

function setSize(id: string, value: number) {
  editProfile(id, (p) => {
    p.pageFonts = { ...p.pageFonts, ...chooseSize(value) }
  })
}

export function FontOptions({ profile, go }: SectionProps) {
  const size = pageFonts(
    profile.pageFonts,
    useUI((s) => s.platform === 'darwin'),
  ).size
  return (
    <>
      <Row label="Font size">
        <select
          aria-label="Font size"
          value={size}
          onChange={(e) => setSize(profile.id, Number(e.currentTarget.value))}
        >
          {fontPresets.map(([n, label]) => (
            <option key={n} value={n}>
              {label}
            </option>
          ))}
          {!fontPresets.some(([n]) => n === size) && <option value={size}>Custom ({size})</option>}
        </select>
      </Row>
      <Jump label="Customize fonts" action={() => go('fonts')} />
    </>
  )
}

// Keep intermediate drag values local to this pane. A keyboard adjustment
// changes one tick at a time and persists immediately.
function Size({
  label,
  choices,
  initial,
  value,
  preview,
  commit,
}: {
  label: string
  choices: number[]
  initial: number
  value: number
  preview: (value: number | undefined) => void
  commit: (value: number) => void
}) {
  const drag = useRef<number | null>(null)
  const ticks = choices.includes(initial) ? choices : [...choices, initial].sort((a, b) => a - b)
  const index = ticks.indexOf(value)
  const ratio = index / (ticks.length - 1)
  return (
    <div className="ws-font-size">
      <span>Tiny</span>
      <div style={{ '--value': ratio } as React.CSSProperties}>
        <input
          type="range"
          min={0}
          step={1}
          max={ticks.length - 1}
          value={index}
          aria-label={label}
          aria-valuetext={value + ' px'}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = e.pointerId
          }}
          onChange={(e) => {
            const n = ticks[e.currentTarget.valueAsNumber]
            if (drag.current === null) commit(n)
            else preview(n)
          }}
          onLostPointerCapture={(e) => {
            if (drag.current !== e.pointerId) return
            drag.current = null
            const n = ticks[e.currentTarget.valueAsNumber]
            if (n !== initial) commit(n)
            preview(undefined)
          }}
          onPointerCancel={() => {
            drag.current = null
            preview(undefined)
          }}
        />
        <span aria-hidden="true">{value}</span>
      </div>
      <span>Huge</span>
    </div>
  )
}

// Use MathML so Chromium exercises the actual font's OpenType MATH table,
// including stretching the radical and positioning the limits.
function m(tag: string, ...children: ReactNode[]) {
  return createElement(tag, null, ...children)
}
const mathSample = createElement(
  'math',
  { displaystyle: 'true', style: { font: 'inherit' } },
  m(
    'msqrt',
    m('munderover', m('mo', '∑'), m('mrow', m('mi', 'n'), m('mo', '='), m('mn', '1')), m('mo', '∞')),
    m('mfrac', m('mn', '10'), m('msup', m('mi', 'n'), m('mn', '4'))),
  ),
  m('mo', '='),
  m('msubsup', m('mo', '∫'), m('mn', '0'), m('mo', '∞')),
  m(
    'mfrac',
    m('mrow', m('mn', '2'), m('mi', 'x'), m('mi', 'd'), m('mi', 'x')),
    m('mrow', m('msup', m('mi', 'e'), m('mi', 'x')), m('mo', '−'), m('mn', '1')),
  ),
  m('mo', '='),
  m('mfrac', m('msup', m('mi', 'π'), m('mn', '2')), m('mn', '3')),
  m('mo', '∊'),
  m('mi', 'ℝ'),
)
function Sample({ name, size, math }: { name: string; size: number; math?: boolean }) {
  return (
    <div className="ws-font-sample" style={{ fontSize: size, fontFamily: '"' + name + '"' }}>
      {size}: {math ? mathSample : 'The quick brown fox jumps over the lazy dog'}
    </div>
  )
}

const scriptNames = new Intl.DisplayNames('en', { type: 'script', fallback: 'none' })
const systemFields = [...fontSlots, ['cursive', 'Cursive font'], ['fantasy', 'Fantasy font']] as const

function WritingSystems({
  profile,
  installed,
  options,
}: {
  profile: SectionProps['profile']
  installed: string[]
  options: ReactNode
}) {
  const [selected, select] = useState<string>()
  const systems = useMemo(
    () =>
      scriptFonts(profile.pageFonts)
        .map((row) => ({ ...row, label: scriptNames.of(row.script) ?? row.script }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [profile.pageFonts],
  )
  const active = systems.find((s) => s.script === selected) ?? systems[0]
  if (!active) return null
  const { script, label, families, available } = active
  function update(field: FontField, name: string) {
    editProfile(profile.id, (p) => {
      const scripts = p.pageFonts?.scripts
      const choices = scripts?.[script]
      if (!choices || !scripts) return
      if (name) choices[field] = name
      else {
        delete choices[field]
        if (!Object.keys(choices).length) delete scripts[script]
        if (!Object.keys(scripts).length) delete p.pageFonts!.scripts
      }
    })
  }
  return (
    <section className="ws-writing-systems ws-expanded" aria-label="Fonts by writing system">
      <Row
        label="Writing system"
        detail={
          available
            ? 'Use these fonts on pages in this writing system. Changes apply to new tabs.'
            : 'Your Profile keeps these choices. This version can’t apply them to web pages.'
        }
      >
        <select
          aria-label="Writing system"
          value={script}
          onChange={(e) => select(e.currentTarget.value)}
        >
          {systems.map(({ label, script }) => (
            <option key={script} value={script}>
              {label}
            </option>
          ))}
        </select>
      </Row>
      {systemFields.map(([key, title]) => {
        const name = families[key]
        if (!name) return null
        const field = label + ' ' + title.toLowerCase()
        const missing = installed.length > 0 && !installed.includes(name)
        return (
          <Row
            key={key}
            label={title}
            detail={
              !available ? name : missing ? 'This font is unavailable on this computer.' : undefined
            }
          >
            {available ? (
              <select
                aria-label={field}
                value={name}
                onChange={(e) => update(key, e.currentTarget.value)}
              >
                <option value="">Use browser default</option>
                {options}
              </select>
            ) : (
              <button
                className="ws-button"
                aria-label={'Remove ' + field}
                onClick={() => update(key, '')}
              >
                Remove
              </button>
            )}
          </Row>
        )
      })}
    </section>
  )
}

export function Fonts({ profile }: SectionProps) {
  const mac = useUI((s) => s.platform === 'darwin')
  const [installed, setInstalled] = useState<string[]>([])
  const { items } = useExtensions(profile.id, true, true)
  const overrides = items.filter(
    (item) => !item.disabled && item.fontSettingsAccess && item.fontSettingCount,
  )
  const [size, setPreviewSize] = useState<number>()
  const [minimum, setMinimum] = useState<number>()
  useEffect(() => {
    void request('fontFamilies', undefined).then(setInstalled, notifyError)
  }, [])
  const fonts = pageFonts(profile.pageFonts, mac)
  const current = size === undefined ? fonts : chooseSize(size)
  const lower = minimum ?? fonts.minimum
  // Don't rebuild hundreds of font options on every slider tick.
  const options = useMemo(() => {
    const names = new Set([
      ...installed,
      ...Object.values(pageFonts(undefined, mac).families),
      ...Object.values(pageFonts(profile.pageFonts, mac).families),
      ...scriptFonts(profile.pageFonts).flatMap((row) => Object.values(row.families)),
    ])
    return [...names]
      .sort(new Intl.Collator(undefined, { numeric: true }).compare)
      .map((name) => <option key={name}>{name}</option>)
  }, [installed, mac, profile.pageFonts])
  return (
    <div className="ws-fonts">
      <Row label="Font size">
        <Size
          label="Font size"
          initial={fonts.size}
          value={current.size}
          choices={fontSizes}
          preview={setPreviewSize}
          commit={(n) => setSize(profile.id, n)}
        />
      </Row>
      <Row label="Minimum font size">
        <div className="ws-font-minimum">
          <Size
            label="Minimum font size"
            initial={fonts.minimum}
            value={lower}
            choices={minimumSizes}
            preview={setMinimum}
            commit={(n) =>
              editProfile(profile.id, (p) => {
                p.pageFonts = { ...p.pageFonts, minimum: n }
              })
            }
          />
          {lower > 0 && <Sample name={fonts.families.standard} size={lower} />}
        </div>
      </Row>
      <div className="ws-explanation">
        {overrides.length
          ? 'These are your saved defaults. An extension can override them in new tabs.'
          : 'New tabs use these settings. Reopen an existing tab to apply changes.'}
      </div>
      {overrides.map((item) => (
        <Jump
          key={item.id}
          label={'Manage font settings for ' + item.name}
          detail="Turn off font access in extension details to remove its changes."
          action={() => openURL(extensionsURL(item.id))}
        />
      ))}
      {fontSlots.map(([key, label]) => (
        <div className="ws-font" key={key}>
          <h2>{label}</h2>
          <select
            aria-label={label}
            value={fonts.families[key]}
            onChange={(e) => {
              const name = e.currentTarget.value
              editProfile(profile.id, (p) => {
                const settings = (p.pageFonts ??= {})
                settings.families = { ...settings.families, [key]: name }
              })
            }}
          >
            {options}
          </select>
          <Sample
            name={fonts.families[key]}
            size={key === 'monospace' ? current.fixed : current.size}
            math={key === 'math'}
          />
        </div>
      ))}
      <WritingSystems key={profile.id} profile={profile} installed={installed} options={options} />
    </div>
  )
}
