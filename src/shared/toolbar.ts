// Classic scrollbars consume part of the viewport. The native capture API
// uses logical points but Chromium reports CSS pixels at the site's zoom.
export function toolbarStrip(inner: number, content: number, zoom: number) {
  if (![inner, content, zoom].every(Number.isFinite) || zoom <= 0) return
  const right = Math.round(Math.min(inner, content) * zoom)
  if (right < 2 || right > 100000) return
  return { x: right - 2, y: 0, width: 2, height: 12 }
}

// Electron's macOS and Linux bitmaps store premultiplied BGRA bytes.
export function stripColor(bytes: Uint8Array, dark = false): string | undefined {
  if (!bytes.length || bytes.length % 4 !== 0) return
  const sum = [0, 0, 0]
  let alpha = 0
  for (let i = 0; i < bytes.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) sum[channel] += bytes[i + 2 - channel]
    alpha += bytes[i + 3]
  }
  // Chrome can leave the base transparent, e.g. for an unstyled page.
  // Composite that portion over the same canvas as the live webview.
  const count = bytes.length / 4
  const behind = (dark ? 18 : 255) * (count - alpha / 255)
  return (
    '#' +
    sum
      .map((value) =>
        Math.min(255, Math.round((value + behind) / count))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

export function toolbarPalette(value?: string, darkCanvas = false) {
  const fill = value && /^#[a-f\d]{6}$/i.test(value) ? value : darkCanvas ? '#000000' : '#ffffff'
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(fill.slice(i, i + 2), 16))
  const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 153
  return { fill, dark }
}
