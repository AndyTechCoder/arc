import { useLayoutEffect, useRef } from 'react'

// A continuous, blue-on-blue mesh with independent channel grain. Resolve
// the smooth part at low frequency, then add texture at the display scale.
// At a wider aspect ratio the brightest patch shifts upwards, while
// the violet sweep near the foot moves towards the middle. Interpolate
// the control colors, so intermediate sizes remain continuous.
function colors(rows: string[]) {
  return rows.map((row) =>
    row.split(' ').map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))),
  )
}
const compact = colors([
  '3685f7 4494f7 4f96fa 4887f6 395ae7 3438dc 363de8 3a42f3 3941f1',
  '398cf8 4797f8 5197f9 4b86f5 3a53e4 3438dc 3340e4 3446ed 3244ef',
  '3e91f9 4a91f8 508cf8 4e7af5 4251ea 393ee0 323fe1 3043e5 2e40e5',
  '4583f6 4a71f6 4d66f6 4d5ef5 4b55f4 454ced 383de1 3239dc 2f36dd',
  '3f5cec 414ee9 4750f2 4c55f6 4c54f6 4a52f4 3e42e5 3433d9 2f30d9',
  '3c3ee4 3b3ce1 4044e8 4951f3 4b54f6 4c54f5 464ded 393ce0 3233de',
  '3a39e4 3636e2 3537e2 4147ed 4852f7 4b55f6 505cf3 454deb 3638e6',
])
const wide = colors([
  '347ff6 4495f7 5198fa 4a8bf6 3955e6 3433d9 343ee7 3846f3 3547f4',
  '368af8 4799f8 5298f9 4f8df7 3c4ee3 3436d9 3243e6 3248ed 3045ec',
  '3a8ff7 4b92f8 528ef8 517df6 4650ec 3a3ee0 3241e3 3044e6 2d3fe4',
  '468cf7 4d72f7 4d63f7 4d5df5 4d55f5 494eef 373de0 3238db 3035dd',
  '426df1 4351eb 4950f4 4d56f6 4c55f5 4c54f5 3e40e4 3230d6 312fd9',
  '3d44e8 3c3be1 4348ec 4c54f7 4c54f6 4c54f6 4448ea 3434db 3130db',
  '3c3be7 3938e3 3a3de7 4850f6 4952f7 4a52f8 4951f3 393be5 2e30e3',
])

function curve(a: number, b: number, c: number, d: number, f: number) {
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}
function sample(palette: typeof compact, x: number, y: number, channel: number) {
  const j = Math.min(Math.floor(y), 5),
    i = Math.min(Math.floor(x), 7)
  function row(k: number) {
    const stops = palette[k]
    return curve(
      stops[Math.max(i - 1, 0)][channel],
      stops[i][channel],
      stops[i + 1][channel],
      stops[Math.min(8, i + 2)][channel],
      x - i,
    )
  }
  return curve(row(Math.max(0, j - 1)), row(j), row(j + 1), row(Math.min(j + 2, 6)), y - j)
}
// Compensate for the grain layer so the control points describe the
// colors the user sees after compositing.
const grainAlpha = 20 / 255
const grainMean = 164

function paint(canvas: HTMLCanvasElement, f: number) {
  const palette = compact.map((row, j) =>
    row.map((rgb, i) => rgb.map((c, k) => c + (wide[j][i][k] - c) * f)),
  )
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const w = (canvas.width = 320),
    h = (canvas.height = 240)
  const img = ctx.createImageData(w, h)
  for (let y = 0, p = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++)
        img.data[p++] =
          (sample(palette, ((x + 0.5) * 8) / w, ((y + 0.5) * 6) / h, c) - grainMean * grainAlpha) /
          (1 - grainAlpha)
      img.data[p++] = 255
    }
  ctx.putImageData(img, 0, 0)
}
// The wide frame has a little more vertical texture than the compact one.
// Work in physical pixels. Keep the same specks in place as the view grows.
function grain(f: number) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const n = (canvas.width = canvas.height = 256)
  const img = ctx.createImageData(n, n)
  const stride = 3 * n
  const raw = new Float32Array((n + 2) * stride)
  const x1 = 0.16 - 0.03 * f
  const x2 = -0.035 - 0.035 * f
  const y1 = 0.16 + 0.29 * f
  const y2 = -0.04 * (1 - f)
  const weight = Math.sqrt((1 + x1 * x1 + x2 * x2) * (1 + y1 * y1 + y2 * y2))
  let seed = 113842
  // The sum of four uniform bytes has a mean of 510 and a deviation of 148.
  // Apply a short filter first across each color channel, then down the rows.
  const previous = [0, 0, 0]
  const before = [0, 0, 0]
  for (let i = 0; i < raw.length; i++) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    const sum = (seed & 255) + ((seed >>> 8) & 255) + ((seed >>> 16) & 255) + (seed >>> 24)
    const value = (sum - 510) / 148
    const c = i % 3
    raw[i] = value + x1 * previous[c] + x2 * before[c]
    before[c] = previous[c]
    previous[c] = value
  }
  for (let i = 2 * stride, p = 0; i < raw.length;) {
    for (let c = 0; c < 3; c++, i++) {
      const z = (raw[i] + y1 * raw[i - stride] + y2 * raw[i - 2 * stride]) / weight
      // The dark tail extends further from the base color than the highlights.
      img.data[p++] = grainMean + 37.8 * (z - 0.076 * (z * z - 1))
    }
    img.data[p++] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

// Drawing different portions of the same swatch avoids a visible grid when
// repeating the texture. Start each row with its own seed so adding columns
// during a resize leaves the existing portion of the frame unchanged.
function textureLayer(canvas: HTMLCanvasElement, swatch: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const scale = Math.min(
    window.devicePixelRatio,
    4096 / Math.max(1, canvas.clientHeight, canvas.clientWidth),
  )
  const width = Math.round(canvas.clientWidth * scale)
  const height = Math.round(canvas.clientHeight * scale)
  if (width !== canvas.width) canvas.width = width
  if (height !== canvas.height) canvas.height = height
  for (let y = 0; y < height; y += 128) {
    let seed = 3727 + y
    for (let x = 0; x < width; x += 128) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      ctx.drawImage(swatch, seed >>> 25, (seed >>> 16) & 127, 128, 128, x, y, 128, 128)
    }
  }
}

// Paint the soft asymmetric outline only once. Rotating the finished
// surface keeps its edge and texture stable without a live blur per frame.
function paintGlow(canvas: HTMLCanvasElement, swatch: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const side = 640
  const scale = Math.min(2, window.devicePixelRatio)
  canvas.width = canvas.height = Math.round(side * scale)
  ctx.save()
  ctx.scale(scale, scale)
  ctx.translate(104, 104)
  ctx.fillStyle = '#2d64ff'
  ctx.filter = 'blur(' + scale * 47 + 'px)'
  ctx.fill(
    new Path2D(
      'M396.9 216C399.8 247.6 407.6 284.4 397.1 320.6 386.7 356.7 348.3 379.7 309.7 378.3 271.2 377 242.2 366 216 366 189.8 366 161.6 365.5 136.8 353.1 112.1 340.7 88.9 324 67.4 301.8 45.9 279.6 32.9 246.8 39.8 216 46.6 185.2 66.8 160.6 83.8 139.7 100.9 118.8 117.3 99.7 137.8 80.5 158.2 61.3 184.4 40.8 216 35.1 247.6 29.3 280.1 42.9 304.8 62.1 329.6 81.3 352.2 101.5 370 127.1 387.8 152.7 394 184.4 396.9 216Z',
    ),
  )
  ctx.restore()
  const pattern = ctx.createPattern(swatch, 'repeat')
  if (!pattern) return
  ctx.globalCompositeOperation = 'source-atop'
  ctx.globalAlpha = 0.066
  ctx.fillStyle = pattern
  ctx.fillRect(0, 0, canvas.width, canvas.height)
}

export function WelcomeMesh() {
  const light = useRef<HTMLCanvasElement>(null)
  const mesh = useRef<HTMLCanvasElement>(null)
  const texture = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = mesh.current
    if (!canvas) return
    let glowReady = false
    let current = -1
    let grainStep = -1
    let swatch: HTMLCanvasElement | undefined
    const redraw = () => {
      const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      const position = Math.min(1, Math.max(0, (ratio - 952 / 696) / (1280 / 800 - 952 / 696)))
      const quantized = Math.round(position * 24)
      const step = Math.round(position * 4)
      if (grainStep !== step) {
        grainStep = step
        swatch = grain(step / 4)
      }
      if (!glowReady && swatch && light.current?.closest('.starting')) {
        paintGlow(light.current, swatch)
        glowReady = true
      }
      if (texture.current && swatch) textureLayer(texture.current, swatch)
      if (quantized === current) return
      current = quantized
      paint(canvas, current / 24)
    }
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas, { box: 'device-pixel-content-box' })
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <div className="opening-glow">
        <canvas ref={light} aria-hidden="true" />
      </div>
      <div className="intro-mesh">
        <canvas ref={mesh} />
        <canvas ref={texture} style={{ opacity: grainAlpha }} />
      </div>
    </>
  )
}
