import type { PageLocation } from '../../shared/nativePage'

// A single control normally clips only a narrow part of the native page.
// Copy that strip plus its rounded edge. During a card animation or when
// several sides are covered the entire page can become visible.
function strip(visible: DOMRectReadOnly, page?: PageLocation) {
  const { x, y, width, height } = visible
  if (!page?.remaining) return { x, y, width, height }
  const { left, top, bottom } = page.remaining
  if ([left, top, bottom].filter(Boolean).length !== 1) return { x, y, width, height }
  const pad = Math.max(32, page.radius + 2)
  // Both offsets must be even for 4:2:0 chroma.
  const extent = (n: number, size: number, pixels: number) =>
    Math.min(pixels, 2 * Math.ceil(((n + pad) * pixels) / size / 2))
  if (left) return { x, y, width: extent(left, page.width, width), height }
  const h = extent(top || bottom, page.height, height)
  const offset = bottom ? 2 * Math.floor((height - h) / 2) : 0
  return { x, y: y + offset, width, height: bottom ? height - offset : h }
}

// Chromium 156's software CopyOutputResult converts RGB bitmaps with
// libyuv's Rec.601 coefficients. FrameSinkVideoCapturer labels them as
// Rec.709, the matrix used by Skia on a GPU. This creates a visible seam
// between a native tab and the strip of that tab under a floating control.
// Retag only the shell's temporary software surface, never the site video.
export function softwarePage(
  video: HTMLVideoElement,
  signal: AbortSignal,
  region: () => PageLocation | undefined,
) {
  const canvas = document.createElement('canvas')
  canvas.className = 'page-layer painted'
  canvas.setAttribute('aria-hidden', 'true')
  const paint = canvas.getContext('2d', { alpha: false })
  if (!paint) return
  let storage: ArrayBuffer | undefined
  let pending: number | undefined
  function stop() {
    if (pending !== undefined) video.cancelVideoFrameCallback(pending)
    video.removeEventListener('timeupdate', catchUp)
    canvas.remove()
    storage = undefined
    signal.removeEventListener('abort', stop)
  }
  let copying = false
  const draw = async () => {
    pending = undefined
    if (signal.aborted || copying) return
    copying = true
    try {
      // Listen before copying. A newer frame can arrive while copyTo is
      // reading the shared buffer and be the final one on a static page.
      pending = video.requestVideoFrameCallback(draw)
      seen = video.getVideoPlaybackQuality().totalVideoFrames
      const frame = new VideoFrame(video)
      try {
        const { format, visibleRect, colorSpace, timestamp } = frame
        if (
          !visibleRect ||
          format !== 'I420' ||
          colorSpace.matrix !== 'bt709' ||
          colorSpace.fullRange !== false
        )
          return stop()
        const rect = strip(visibleRect, region())
        const { width, height } = rect
        const bytes = frame.allocationSize({ rect })
        if (storage?.byteLength !== bytes) storage = new ArrayBuffer(bytes)
        // Reuse the plane buffer. The VideoFrame constructor copies it,
        // so the next callback cannot mutate a frame being composited.
        const layout = await frame.copyTo(storage, { rect })
        if (signal.aborted) return
        const corrected = new VideoFrame(storage, {
          format,
          timestamp,
          codedWidth: width,
          codedHeight: height,
          layout,
          colorSpace: { ...colorSpace.toJSON(), matrix: 'smpte170m' },
        })
        try {
          if (canvas.width !== width) canvas.width = width
          if (canvas.height !== height) canvas.height = height
          canvas.style.width = (width / visibleRect.width) * 100 + '%'
          canvas.style.height = (height / visibleRect.height) * 100 + '%'
          canvas.style.top = ((rect.y - visibleRect.y) / visibleRect.height) * 100 + '%'
          paint.drawImage(corrected, 0, 0)
          if (!canvas.isConnected) video.after(canvas)
        } finally {
          corrected.close()
        }
      } finally {
        frame.close()
      }
    } catch {
      // Keep playing the original surface if a frame becomes unavailable.
      return stop()
    } finally {
      copying = false
    }
    // A callback during the copy cleared pending. Take the newest frame
    // now, without racing two conversions or queuing intermediate ones.
    if (pending === undefined) void draw()
  }
  // A single change to an otherwise static tab can be its last frame.
  // If Chromium skipped its presentation callback, timeupdate can still
  // tell us the video advanced. Avoid copying unchanged pixels or starting
  // a second callback chain while catching up.
  let seen = -1
  function catchUp() {
    if (copying || signal.aborted || seen === video.getVideoPlaybackQuality().totalVideoFrames) return
    if (pending !== undefined) video.cancelVideoFrameCallback(pending)
    void draw()
  }
  video.addEventListener('timeupdate', catchUp)
  signal.addEventListener('abort', stop, { once: true })
  void draw()
}
