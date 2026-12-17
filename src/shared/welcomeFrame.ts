// Use the whole display for the 36-point inset, even when the Dock is
// visible. Cap the size at the larger signed reference window.
export function welcomeFrame(r: Electron.Rectangle, menuBarBottom: number) {
  const width = Math.min(1280, Math.max(590, r.width - 72))
  const height = Math.min(800, Math.max(360, r.height - 72))
  // In the full-display opening the panel sits higher as space
  // permits. Its top measured 31pt on 768pt and 70pt on 1080pt.
  const clearance = r.height - height
  const top = Math.max(clearance / 4, 31 + ((clearance - 72) * 3) / 16)
  return {
    width,
    height,
    x: r.x + Math.round((r.width - width) / 2),
    y: Math.max(menuBarBottom, r.y + Math.round(top)),
  }
}

export const shadeDuration = 6690
// Only the desktop surround fades. Match the 38/255 neutral hold
// and use zero-velocity endpoints when the mesh and the title appear.
export function shadeAlpha(time: number) {
  const smooth = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v))
  return 0.85 * smooth((time - 80) / 1400) * smooth((shadeDuration - time) / 2430)
}
