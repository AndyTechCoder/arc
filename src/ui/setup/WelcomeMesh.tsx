import { useLayoutEffect, useRef } from 'react'

// A continuous, blue-on-blue mesh with independent channel grain. Resolve
// the smooth part at low frequency, then add texture at the display scale.
const palette = [
  '3585f7 4394f9 4e97fc 4787f6 3859e7 3235de 353bea 3740f4 373ff4',
  '398bfa 4897f8 5297f9 4c85f5 3c55e6 3439dd 3340e6 3445ee 3143f1',
  '3f90fa 4a91f8 528cf8 4e79f5 4453ea 3b40e1 3341e2 3044e6 2e40e7',
  '4482f7 4a72f5 4d67f7 4c5ff6 4b56f4 454ced 393fe1 3239dd 2e34dd',
  '3f5dee 424feb 4851f1 4c56f6 4c57f6 4a53f4 3f43e7 3433da 2d2fd9',
  '3b3ee6 3c3de3 4144e9 4950f3 4b55f7 4b56f6 474dee 3a3de1 3132de',
  '3736e5 3534e3 3538e4 4146ee 4852f7 4b56f7 4e5bf3 444cec 3639e8',
].map((row) => row.split(' ').map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))))

function curve(a: number, b: number, c: number, d: number, f: number) {
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}
function sample(x: number, y: number, channel: number) {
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
function paint(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const w = (canvas.width = 320),
    h = (canvas.height = 240)
  const img = ctx.createImageData(w, h)
  for (let y = 0, p = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++)
        img.data[p++] = (sample(((x + 0.5) * 8) / w, ((y + 0.5) * 6) / h, c) - 4.59) / 0.964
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
    if (mesh.current) paint(mesh.current)
    if (texture.current) grain(texture.current)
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
