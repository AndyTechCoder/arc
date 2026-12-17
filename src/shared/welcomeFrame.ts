// Use the whole display for the 36-point inset, even when the Dock is
// visible. Cap the size at the larger signed reference window.
export function welcomeFrame(r: Electron.Rectangle, menuBarBottom: number) {
  const width = Math.min(1280, Math.max(590, r.width - 72))
  const height = Math.min(800, Math.max(360, r.height - 72))
  return {
    width,
    height,
    x: r.x + Math.round((r.width - width) / 2),
    y: Math.max(menuBarBottom, r.y + Math.round((r.height - height) / 2) - 5),
  }
}
