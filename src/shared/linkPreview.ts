export interface LinkKeys {
  primary: boolean
  commandOnly?: boolean
  option: boolean
  shift: boolean
}

export interface LinkBehavior {
  shiftPeek: boolean
  optionLittle: boolean
  peekPage: boolean
  little: boolean
}

// Use the same modifier priority on a normal tab, a pin and a Peek.
// Ordinary navigations (including target and pin handling) stay with the caller.
export function modifiedClick(keys: LinkKeys, behavior: LinkBehavior, middle = false) {
  const { primary, option, shift } = keys
  if (primary && option && shift && !behavior.little) return 'split'
  if (primary && option && behavior.optionLittle) return 'little'
  if (behavior.little) {
    // Arc 1.178 changed Shift-click in Little Arc to open a regular
    // browser window. Other modifiers stay in the current window.
    if (shift) return 'window'
    if (primary || middle || option) return 'current'
    return
  }
  if (primary || middle) return shift ? 'foreground' : 'background'
  if (shift && behavior.peekPage) return 'window'
  if (shift && behavior.shiftPeek) return 'peek'
  if (option) return 'split'
  return
}

const actions = {
  little: 'in Little Arc',
  foreground: 'in a new tab and focus it',
  background: 'in a new tab',
  split: 'in Split View',
  peek: 'in Peek',
  window: 'in a new window',
  current: '',
}
export function previewText(link: URL, keys: LinkKeys | undefined, behavior: LinkBehavior) {
  const address = link.host + link.pathname.replace(/\/$/, '') + link.search + link.hash
  // Arc displays the bare address for IP literals even with a modifier held.
  const action = keys && modifiedClick(keys, behavior)
  if (!action || !actions[action] || /^(?:\[|\d+\.\d+\.\d+\.\d+$)/.test(link.hostname))
    return { address }
  return {
    address: link.pathname === '/' && !link.search && !link.hash ? link.origin : link.href,
    // Arc 1.178 uses the focused-tab wording for all three modifiers
    // over a Peek even though the destination opens in a split.
    suffix:
      behavior.peekPage && action === 'split' && keys?.primary && keys.shift
        ? actions.foreground
        : actions[action],
  }
}
