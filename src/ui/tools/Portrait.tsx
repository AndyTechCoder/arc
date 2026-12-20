import { useEffect, useRef, useState } from 'react'
import type { Box } from '../../shared/capture'
import type { Page, Preferences } from '../../shared/types'
import { current, dismiss, isMac, notifyError, request, useUI } from '../store'
import { preference } from '../settings/Fields'
import { AppMark } from '../common/Icons'
import { IconButton, Popover } from '../common/Controls'
import { portraitColors, portraitImage, renderColor, stops } from './captureImage'
import { copiedScreenshot } from './captureActions'
import { shutter } from '../common/sound'
import { loadImage } from './easelDrawing'

function useDesktopPicture(enabled: boolean) {
  const [picture, show] = useState<HTMLImageElement | null>()
  useEffect(() => {
    if (!enabled) {
      show(undefined)
      return
    }
    let url: string | undefined
    let canceled = false
    void request('desktopPicture', undefined)
      .then(async (bytes) => {
        if (canceled) return
        if (!bytes) return show(null)
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
        const image = await loadImage(url)
        if (!canceled) show(image)
      })
      .catch(() => {
        if (!canceled) show(null)
      })
    return () => {
      canceled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [enabled])
  return enabled ? picture : undefined
}

export function Portrait({ source, frame, page }: { source: HTMLImageElement; frame: Box; page: Page }) {
  const s = useUI()
  const { space, status } = current(s)
  const [busy, wait] = useState(false)
  const running = useRef<AbortController | undefined>(undefined)
  useEffect(() => {
    wait(false)
    return () => {
      running.current?.abort()
      running.current = undefined
    }
  }, [source])
  const settings = s.data.settings.portrait
  const change = (val: Partial<Preferences['portrait']>) =>
    preference('portrait', { ...settings, ...val })
  const site = status?.color ?? space.theme.accent
  const colors = portraitColors(site, space.theme.colors, settings)
  const desktop = isMac() && settings.mode === 'wallpaper'
  const picture = useDesktopPicture(desktop)
  const loading = desktop && picture === undefined
  const label = isMac() ? 'Use Desktop Wallpaper' : 'Use Space Theme'
  const paper = picture ? 'center/cover url("' + picture.src + '")' : undefined
  const gradient = colors.length === 1 ? colors[0] : 'linear-gradient(95deg,' + colors.join(',') + ')'
  const a = s.anchor
  const beside = !a && frame.x >= 278
  const point = a
    ? { x: a.x + a.width / 2 - 130, y: a.y + a.height + 10 }
    : {
        x: beside ? frame.x - 270 : frame.x + (frame.width - 260) / 2,
        y: frame.y + (frame.height - 220) / 2,
      }
  async function capture() {
    if (running.current) return
    const job = new AbortController()
    running.current = job
    wait(true)
    try {
      const result = await portraitImage(
        source,
        colors,
        settings.watermark,
        picture || undefined,
        job.signal,
      )
      const bytes = new Uint8Array(await result.arrayBuffer())
      if (job.signal.aborted) return
      await request('copyPortrait', bytes)
      if (job.signal.aborted) return
      shutter()
      dismiss()
      copiedScreenshot(result, page)
    } catch (e) {
      if (!job.signal.aborted) notifyError(e)
    } finally {
      if (running.current === job) {
        running.current = undefined
        wait(false)
      }
    }
  }
  return (
    <Popover className="portrait" width={260} height={220} point={point} arrow={!!a}>
      {beside && <i className="popover-tip side" aria-hidden />}
      <button className="portrait-copy" onClick={() => void capture()} disabled={busy || loading}>
        {busy ? 'Copying…' : 'Capture in Portrait Mode'}
      </button>
      <div className="portrait-sample" style={{ background: paper || gradient }}>
        <img alt="Preview" width={140} src={source.src} />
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
          style={{ background: renderColor(site) }}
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
          aria-label={label}
          title={picture === null ? 'Desktop image unavailable. Using the Space theme.' : label}
          aria-pressed={settings.mode === 'theme' || settings.mode === 'wallpaper'}
          style={{ background: paper || 'var(--gradient)' }}
          onClick={() => change({ mode: isMac() ? 'wallpaper' : 'theme' })}
        />
      </div>
    </Popover>
  )
}
