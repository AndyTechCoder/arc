// Blink's desktop presets. The two fractional magnifications must not be
// rounded to the nearest percentage before they reach the page.
const levels = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
export function pageZoom(now: number, delta: number) {
  if (!delta) return 1
  return delta > 0
    ? (levels.find((n) => n > now + 0.001) ?? 5)
    : (levels.findLast((n) => n < now - 0.001) ?? 0.25)
}
export function zoomLabel(level: number) {
  return Math.round(level * 100) + '%'
}
