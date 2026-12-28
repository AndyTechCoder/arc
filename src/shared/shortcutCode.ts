// KeyboardEvent.code is a physical US key position. On AZERTY, KeyW
// produces Z, so treating it as W can close a page instead of undoing.
// Use the letter the layout produced. Keep the physical fallback for
// non-Latin layouts and Option symbols, as well as the shifted number row.
// The actual event and its code stay intact for pairing page key probes.
export function shortcutCode({ key, code }: { key: string; code: string }) {
  if (/^[A-Za-z]$/.test(key)) return 'Key' + key.toUpperCase()
  if (/^Key[A-Z]$/.test(code) && /^[\x20-\x7e]$/.test(key)) return ''
  return code
}
