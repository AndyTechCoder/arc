// The values in the extension API are lower case, including "grey".
export const groupColors = {
  grey: '#80868b',
  blue: '#4285f4',
  red: '#ea4335',
  yellow: '#fbbc04',
  green: '#34a853',
  pink: '#f882ad',
  purple: '#a142f4',
  cyan: '#24c1e0',
  orange: '#fa903e',
} satisfies Record<chrome.tabGroups.ColorEnum, string>

export function groupColor(value: unknown): value is chrome.tabGroups.ColorEnum {
  return typeof value === 'string' && Object.hasOwn(groupColors, value)
}

const order: chrome.tabGroups.ColorEnum[] = [
  'blue',
  'purple',
  'pink',
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'grey',
]

export function nextGroupColor(colors: Iterable<chrome.tabGroups.ColorEnum>) {
  const count = new Map(order.map((color) => [color, 0]))
  for (const color of colors) count.set(color, (count.get(color) ?? 0) + 1)
  return order.reduce((first, color) => (count.get(color)! < count.get(first)! ? color : first))
}
