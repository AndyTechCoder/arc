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
