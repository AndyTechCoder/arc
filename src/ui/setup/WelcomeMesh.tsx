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
  '367ee7 3787e9 4496f9 4c98fb 4e95fb 498bf8 4076f1 3858e7 323edf 3135de 3338e6 353cee 3740f2 3a40f4 463ff1',
  '3787f6 3f90f7 4897f8 4e99f9 5095f9 4c8bf6 4375ef 3a57e5 3640dd 3438dc 343be2 3541ea 3744ef 3745f1 3642f2',
  '3a8df9 4293f8 4998f8 4f98f9 5194f9 4d89f6 4571ef 3c53e5 363ede 3439dd 333de1 3242e7 3245eb 3346ed 3043ee',
  '3d90fa 4494f8 4b94f9 5092f8 518ef8 4f82f6 486cf0 4151e8 3b41e1 363cdf 333ee0 3142e4 3044e7 3044e7 2d40e8',
  '418df9 488bf7 4c85f8 4f80f8 4f7cf7 4e72f6 4b63f3 4753ef 4248e9 3c42e4 373fe1 323fe1 303fe2 303fe2 2e3ce2',
  '4482f7 497af5 4a6ff5 4c68f6 4d65f6 4c60f6 4c5af5 4b55f4 4950f0 4349eb 3c42e4 353cdf 3238dd 3138dc 2d35dd',
  '426df2 4564f0 465af0 4956f3 4b57f5 4c57f6 4c56f6 4c55f6 4b53f4 484ff1 4145e8 383bdf 3335da 3233d9 2e30da',
  '3d53eb 3f4ee7 4049e8 444bed 4850f2 4b54f5 4c55f6 4c55f6 4c55f6 4a51f3 4449ec 3b3ee2 3535db 3232d8 2e2fd9',
  '3a41e6 3c40e3 3c3ee3 3f42e7 454bee 4950f3 4b53f6 4b54f6 4b54f6 4a53f5 474ef0 4045e7 393bdf 3435dd 3030dc',
  '3b3ae5 3b3be2 3939e2 3a3ce3 3f44e9 454cef 4951f4 4b54f6 4b55f6 4c55f5 4c56f2 4850ed 4046e6 3a3ce3 3335e1',
  '3636e4 3836e3 3334e2 3335e2 373ae6 3e44ec 454cf3 4751f7 4952f8 4b56f7 4e5af4 4d5af1 464fec 3d42e8 3638e7',
])
const wide = colors([
  '3982f5 388af7 4597f9 4e98fb 4f95fb 4c8ef8 4076f2 3752e5 3236db 3131da 3137e2 343fec 3542f2 3543f3 363af2',
  '3585f8 3c8ef7 4899f8 5099f9 5296f9 4f8ff7 4476f0 394fe3 3538da 3336da 323ce1 3343ea 3447ef 3447f0 3145f1',
  '368bf9 3f93f8 4a99f8 5198f9 5295f9 508ff7 4873f0 3c4be3 3638db 3338dc 313ee1 3044e7 3047eb 3045eb 2e43eb',
  '388df8 4294f8 4c95f8 5192f8 5290f8 5186f7 4c6bf2 434de9 3b3ee0 363ade 323ee0 3043e4 2f44e6 2f42e6 2c3fe6',
  '3c8bf8 468df7 4d84f8 4f7ff8 507df8 4f71f6 4d60f4 4952f0 4449eb 3d41e4 353de0 313ee1 303ee2 303de1 2d3be2',
  '4387f7 4a80f7 4c6df7 4c63f7 4d62f6 4c5df6 4d58f5 4c55f4 4b52f2 454aec 3b40e3 3439dd 3136dc 3136db 2e34dd',
  '447bf5 476ef2 475af1 4954f4 4b56f6 4c55f6 4c55f6 4d55f6 4c54f5 4a50f2 4145e8 3637dc 3232d8 3231d8 2f2ed9',
  '3e62ef 3f55ea 3f48e8 454bee 4a52f4 4b54f6 4c55f6 4c55f6 4c55f6 4b52f4 4448eb 3838de 3231d7 3130d7 2f2cd7',
  '3b48e9 3c42e4 3b3ce2 3f43e8 474ef2 4b53f6 4b54f7 4b54f6 4b54f6 4b53f5 464cef 3b3de2 3333da 3130d9 2f2dda',
  '3c3ce6 3d3ce3 3b39e1 3c3de3 444aee 4a51f4 4b54f6 4b54f6 4b54f6 4b53f6 4950f2 4145e8 3638e0 3232dd 2f2ede',
  '3938e5 3b39e4 3837e2 3737e2 3e42eb 464df4 4851f7 4952f8 4952f8 4951f8 4851f6 454aef 393be6 3132e2 2e2ee2',
])

const lastX = compact[0].length - 1
const lastY = compact.length - 1

function curve(a: number, b: number, c: number, d: number, f: number) {
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}
function sample(palette: typeof compact, x: number, y: number, channel: number) {
  const j = Math.min(Math.floor(y), lastY - 1),
    i = Math.min(Math.floor(x), lastX - 1)
  function row(k: number) {
    const stops = palette[k]
    return curve(
      stops[Math.max(i - 1, 0)][channel],
      stops[i][channel],
      stops[i + 1][channel],
      stops[Math.min(lastX, i + 2)][channel],
      x - i,
    )
  }
  return curve(row(Math.max(0, j - 1)), row(j), row(j + 1), row(Math.min(j + 2, lastY)), y - j)
}
// Compensate for the grain layer so the control points describe the
// colors the user sees after compositing.
const grainAlpha = 20 / 255
// Give blue more headroom. The lightest blue is brighter than
// the result of laying neutral grain over a solid 255 channel.
const grainMean = [164, 164, 205]
// In the settled 8-bit compositor, loss grows with the channel value
// (roughly 0.1 red, 0.2 green and 0.7 blue on flat patches).
const gain = 1 + 0.65 / 255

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
          (sample(palette, ((x + 0.5) * lastX) / w, ((y + 0.5) * lastY) / h, c) * gain -
            grainMean[c] * grainAlpha) /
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
      img.data[p++] = grainMean[c] + (35.9 + f * 2.8) * (z - 0.076 * (z * z - 1))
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
