// Chromium's default transparent surface needs the same backing color as
// the page's UA controls. A meta tag can supply the scheme before CSS loads.
export const desktopScheme = matchMedia('(prefers-color-scheme: dark)')

export function darkCanvas() {
  if (!document.documentElement) return false
  const scheme = getComputedStyle(document.documentElement).colorScheme
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme" i]')?.content
  const tokens = (scheme === 'normal' ? (meta ?? '') : scheme).toLowerCase().split(/\s+/)
  return tokens.includes('dark') && (!tokens.includes('light') || desktopScheme.matches)
}
