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
        img.data[p++] = (sample(palette, ((x + 0.5) * 8) / w, ((y + 0.5) * 6) / h, c) - 4.59) / 0.964
      img.data[p++] = 255
    }
  ctx.putImageData(img, 0, 0)
}
function grain(element: HTMLDivElement) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const n = (canvas.width = canvas.height = 152)
  const img = ctx.createImageData(n, n)
  let seed = 113842
  for (let i = 0; i < img.data.length;) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    img.data[i++] = seed & 255
    img.data[i++] = (seed >>> 9) & 255
    img.data[i++] = (seed >>> 19) & 255
    img.data[i++] = 255
  }
  ctx.putImageData(img, 0, 0)
  element.style.backgroundImage = 'url(' + canvas.toDataURL() + ')'
  element.style.backgroundSize = n / window.devicePixelRatio + 'px'
}

export function WelcomeMesh() {
  const mesh = useRef<HTMLCanvasElement>(null)
  const texture = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const canvas = mesh.current
    if (!canvas) return
    let current = -1
    const redraw = () => {
      const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      const position = Math.min(1, Math.max(0, (ratio - 952 / 696) / (1280 / 800 - 952 / 696)))
      const quantized = Math.round(position * 24)
      if (quantized === current) return
      current = quantized
      paint(canvas, current / 24)
    }
    redraw()
    if (texture.current) grain(texture.current)
    const observer = new ResizeObserver(redraw)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <div className="opening-glow">
        <div />
      </div>
      <div className="intro-mesh">
        <canvas ref={mesh} />
        <div className="intro-grain" ref={texture} />
      </div>
    </>
  )
}
