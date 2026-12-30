import { useMemo, useRef, useState } from 'react'
import { Pipette, X } from 'lucide-react'
import type { Profile } from '../../shared/types'
import {
  hueColor,
  seedHue,
  profileColors,
  profileColorIndex,
  profilePalette,
  type ProfileColor,
  type SeedColor,
} from '../../shared/profileColor'
import { useProfileDark } from '../common/ProfileAvatar'
import { editProfile } from './Rows'
import { SettingsDialog } from './SettingsDialog'

function CheckMark() {
  return (
    <svg className="ws-swatch-check" viewBox="0 0 48 48" width={20} height={20} aria-hidden="true">
      <circle cx="24" cy="24" r="24" fill="var(--ws-accent)" />
      <path fill="var(--ws-card)" d="M20 34 10 24l2.83-2.83L20 28.34l15.17-15.17L38 16Z" />
    </svg>
  )
}

export function ProfileColorPicker({ profile, pageId }: { profile: Profile; pageId: string }) {
  const dark = useProfileDark()
  const swatches = useMemo(
    () => profileColors.map(({ name, color }) => ({ name, color, ...profilePalette(color, dark) })),
    [dark],
  )
  const [hue, slide] = useState<number>()
  const anchor = useRef<HTMLSpanElement>(null)
  const selected = profileColorIndex(profile.profileColor)
  const [previous, remember] = useState<SeedColor>()
  const active =
    selected < 0 && typeof profile.profileColor === 'object' ? profile.profileColor : previous
  function open() {
    slide(active ? seedHue(active) : 0)
  }
  const custom = active ? profilePalette(active, dark) : undefined
  const group = 'profile-color-' + pageId
  function choose(color: ProfileColor) {
    if (active && active !== previous) remember(active)
    editProfile(profile.id, (p) => {
      p.profileColor = color
      delete p.avatarColors
    })
  }
  function close() {
    slide(undefined)
  }
  function selectHue(value: number) {
    // Green, Orange and Fuchsia also occur on the slider. Do not lose the
    // current drag position when the chosen color matches a preset exactly.
    slide(value)
    const next = hueColor(value)
    choose(next)
    remember(next)
  }
  return (
    <section className="ws-profile-section">
      <h3 id={group}>Pick a theme color</h3>
      <div className="ws-profile-swatches" role="radiogroup" aria-labelledby={group}>
        {swatches.map(({ name, color, top, left, right }, i) => (
          <label key={name} title={name}>
            <input
              type="radio"
              name={group}
              aria-label={name}
              checked={selected === i}
              onChange={() => choose(color)}
            />
            <svg
              className="ws-palette-sample"
              width={65}
              height={65}
              viewBox="0 0 50 50"
              aria-hidden="true"
            >
              <rect width="50" height="50" fill={top} />
              <rect width="50" height="25" y="25" fill={left} />
              <rect width="25" height="25" x="25" y="25" fill={right} />
            </svg>
            <CheckMark />
          </label>
        ))}
        <label title="Custom color">
          <input
            type="radio"
            name={group}
            aria-label="Custom color"
            aria-haspopup="dialog"
            checked={selected < 0}
            onChange={open}
            onClick={open}
          />
          <span
            className="ws-palette-custom"
            style={{ background: custom && (dark ? custom.top : custom.right) }}
          >
            <span ref={anchor}>
              <Pipette size={15} strokeWidth={2.25} />
            </span>
          </span>
          <CheckMark />
        </label>
      </div>
      {hue !== undefined && anchor.current && (
        <SettingsDialog
          title="Color picker"
          className="ws-profile-hue"
          anchor={anchor.current}
          close={close}
        >
          <header>
            <h2>Color picker</h2>
            <button className="ws-round" aria-label="Close" onClick={close}>
              <X size={16} />
            </button>
          </header>
          <div className="ws-profile-slider">
            <input
              type="range"
              min={0}
              max={359}
              step={1}
              aria-label="Hue slider from 0 to 359"
              aria-valuetext={hue + '°'}
              data-initial-focus
              value={hue}
              onChange={(e) => selectHue(e.currentTarget.valueAsNumber)}
              style={{ color: 'hsl(' + hue + ' 100% 50%)' }}
            />
          </div>
        </SettingsDialog>
      )}
    </section>
  )
}
