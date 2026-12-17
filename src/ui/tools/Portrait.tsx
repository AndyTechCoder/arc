import { useState } from 'react'
import type { Box } from '../../shared/capture'
import type { Page, Preferences } from '../../shared/types'
import { current, dismiss, notifyError, useUI } from '../store'
import { preference } from '../settings/Fields'
import { AppMark } from '../common/Icons'
import { IconButton, Popover } from '../common/Controls'
import { portraitColors, portraitImage, stops } from './captureImage'
import { copiedScreenshot, saveCapture } from './captureActions'
import { shutter } from '../common/sound'

export function Portrait({ source, frame, page }: { source: string; frame: Box; page: Page }) {
  const s = useUI()
  const { space, status } = current(s)
  const [busy, wait] = useState(false)
  const settings = s.data.settings.portrait
  const change = (val: Partial<Preferences['portrait']>) =>
    preference('portrait', { ...settings, ...val })
  const site = status?.color ?? space.theme.accent
  const colors = portraitColors(site, space.theme.colors, settings)
  const siteColors = portraitColors(site, space.theme.colors, { ...settings, mode: 'site' })
  const a = s.anchor
  const point = a
    ? { x: a.x + a.width / 2 - 143, y: a.y + a.height + 4 }
    : {
        x: frame.x > 300 ? frame.x - 290 : frame.x + (frame.width - 286) / 2,
        y: frame.y + (frame.height - 246) / 2,
      }
  async function capture() {
    wait(true)
    try {
      const result = await portraitImage(source, colors, settings.watermark)
      await saveCapture(result, page, { copy: true })
      shutter()
      dismiss()
      copiedScreenshot(result, page)
    } catch (e) {
      notifyError(e)
    } finally {
      wait(false)
    }
  }
  return (
    <Popover className="portrait" width={286} height={246} point={point}>
      <button className="portrait-copy" onClick={() => void capture()} disabled={busy}>
        {busy ? 'Copying…' : 'Capture in Portrait Mode'}
      </button>
      <div
        className="portrait-sample"
        style={{
          background:
            colors.length === 1 ? colors[0] : 'linear-gradient(95deg,' + colors.join(',') + ')',
        }}
      >
        <img alt="Preview" width={140} src={source} />
        <IconButton
          label="Watermark"
          aria-pressed={settings.watermark}
          onClick={() => change({ watermark: !settings.watermark })}
        >
          <AppMark size={23} />
        </IconButton>
      </div>
      <div className="portrait-controls">
        <button
          aria-label="Use Website Color"
          title="Use Website Color"
          aria-pressed={settings.mode === 'site'}
          style={{ background: siteColors[1] }}
          onClick={() => change({ mode: 'site' })}
        />
        <input
          type="range"
          min={0}
          max={1}
          step={0.005}
          aria-label="Portrait Color"
          value={settings.value}
          onPointerDown={() => change({ mode: 'color' })}
          onChange={(e) => change({ mode: 'color', value: Number(e.target.value) })}
          style={{ background: 'linear-gradient(to right,' + stops.join(',') + ')' }}
        />
        <button
          aria-label="Use Space Theme"
          title="Use Space Theme"
          aria-pressed={settings.mode === 'theme'}
          style={{ background: 'var(--gradient)' }}
          onClick={() => change({ mode: 'theme' })}
        />
      </div>
    </Popover>
  )
}
