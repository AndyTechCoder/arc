import { ipcRenderer } from 'electron'
import { type FormField, fieldNames, isAddress } from '../shared/formFields'

// Keep just the node clicked by the person using the browser. No form scan,
// input listener or site-provided value participates in this operation.
function fieldType(input: HTMLInputElement): FormField | undefined {
  const autocomplete = input.autocomplete.toLowerCase().split(/\s+/).filter(Boolean).at(-1)
  if (
    input.type === 'password' &&
    (!autocomplete ||
      autocomplete === 'current-password' ||
      autocomplete === 'on' ||
      autocomplete === 'off')
  )
    return 'password'
  if (autocomplete && isAddress(autocomplete) && ['text', 'tel', 'email'].includes(input.type))
    return autocomplete
  if (autocomplete === 'username' && (input.type === 'email' || input.type === 'text')) return 'username'
  if (
    autocomplete?.startsWith('cc-') &&
    Object.hasOwn(fieldNames, autocomplete) &&
    (input.type === 'text' || input.type === 'tel' || input.type === 'number')
  )
    return autocomplete as FormField
  return
}

function usable(input: HTMLInputElement) {
  if (
    !input.isConnected ||
    input.ownerDocument !== document ||
    document.visibilityState !== 'visible' ||
    input.disabled ||
    input.readOnly ||
    input.matches(':disabled') ||
    input.closest('[inert]') ||
    !input.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
      contentVisibilityAuto: true,
    })
  )
    return false
  const bounds = input.getBoundingClientRect()
  if (bounds.width < 18 || bounds.height < 10) return false
  const center = document.elementFromPoint(
    bounds.left + bounds.width / 2,
    bounds.top + bounds.height / 2,
  )
  if (center !== input) return false
  try {
    // Do not send form data to a cross-origin action.
    const action = input.form?.getAttribute('action')
    return !action || new URL(action, document.baseURI).origin === location.origin
  } catch {
    return false
  }
}

if (window === top && location.protocol === 'https:' && isSecureContext) {
  let hit: { ref: WeakRef<HTMLInputElement>; field: FormField; token: string; page: string } | undefined
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted) return
      hit = undefined
      const input = e.composedPath()[0]
      if (!(input instanceof HTMLInputElement)) return
      const field = fieldType(input)
      if (!field || !usable(input)) return
      const token = crypto.randomUUID()
      hit = { ref: new WeakRef(input), field, token, page: location.href }
      ipcRenderer.send('entries:target', field, token)
    },
    true,
  )
  window.addEventListener('pagehide', () => {
    hit = undefined
  })
  ipcRenderer.on('entries:fill', (_event, token: string, value: string) => {
    const target = hit
    hit = undefined
    const input = target?.ref.deref()
    let success = false
    try {
      if (
        !target ||
        target.token !== token ||
        target.page !== location.href ||
        !input ||
        target.field !== fieldType(input) ||
        !usable(input) ||
        !value
      )
        return
      if (target.field === 'cc-exp-year' && input.maxLength === 2) value = value.slice(-2)
      if (input.maxLength !== -1 && input.maxLength < value.length) return
      input.value = value
      success = true
      ipcRenderer.send('arc:edited')
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }),
      )
      input.dispatchEvent(new Event('change', { bubbles: true }))
    } finally {
      ipcRenderer.send('entries:filled', token, success)
    }
  })
}
