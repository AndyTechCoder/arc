export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
export interface ActionDetails {
  popup?: string
  text?: string
  color?: string | number[]
  iconModified?: number
}
export interface ExtensionAction extends ActionDetails {
  id: string
  tabs: Record<number, ActionDetails>
}
export function tabAction(action: ExtensionAction, tabId?: number): ActionDetails {
  const { text, color, popup, iconModified } = action
  return { text, color, popup, iconModified, ...(tabId !== undefined ? action.tabs[tabId] : undefined) }
}

export function extensionPosition(
  parent: Rect,
  screen: Rect,
  size: Pick<Rect, 'width' | 'height'>,
  anchor?: Rect,
  moved?: Pick<Rect, 'x' | 'y'>,
) {
  const left = anchor ? anchor.x + anchor.width / 2 : 0
  // A popup opened from the keyboard lives over the upper left corner,
  // independently of the sidebar. Prefer the space under a button.
  const x =
    moved?.x ??
    parent.x +
      (anchor ? (left < parent.width / 2 ? anchor.x : anchor.x + anchor.width - size.width) : 40)
  const y = moved?.y ?? parent.y + (anchor ? anchor.y + anchor.height + 5 : 10)
  const fit = (min: number, max: number, point: number) =>
    Math.round(Math.max(min, Math.min(max, point)))
  return {
    x: fit(screen.x, screen.x + screen.width - size.width, x),
    y: fit(screen.y, screen.y + screen.height - size.height, y),
  }
}

// The badge is part of the icon. Reserve seven points for a single digit
// and centre labels as soon as they outgrow the right half of the icon.
export function extensionBadge(label: string, size: number) {
  const text = Array.from(label).slice(0, 4).join('')
  const n = Array.from(text).length
  const width = Math.min(16, Math.max(7, 2 + n * 3))
  return { text, width, left: width >= 10 ? (size - width) / 2 : size - 1 - width, top: size - 8 }
}

export function actionColor(input: ActionDetails['color']) {
  if (typeof input === 'string') return input.length <= 60 ? input : undefined
  if (
    !Array.isArray(input) ||
    input.length < 3 ||
    input.length > 4 ||
    input.some((c) => !Number.isFinite(c))
  )
    return
  const [r, g, b, a = 255] = input.map((v) => Math.max(0, Math.min(255, Math.round(v))))
  return 'rgba(' + r + ',' + g + ',' + b + ',' + a / 255 + ')'
}
