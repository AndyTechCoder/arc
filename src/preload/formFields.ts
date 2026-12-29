import { ipcRenderer } from 'electron'
import {
  type FormField,
  fieldNames,
  isAddress,
  type FieldValues,
  pairableUsername,
} from '../shared/formFields'

function fieldType(input: HTMLInputElement): FormField | undefined {
  const tokens = input.autocomplete.toLowerCase().split(/\s+/).filter(Boolean)
  const autocomplete = tokens.at(-1) === 'webauthn' ? tokens.at(-2) : tokens.at(-1)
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

// Pairing is optional even for a routine login. A trusted context click on
// the password may offer exactly one *empty*, visible username in its own
// POST form. Never infer a username from labels, values, names or nearby text.
function companion(password: HTMLInputElement) {
  const form = password.form
  if (
    !form ||
    !Node.prototype.contains.call(form, password) ||
    typeof form.action !== 'string' ||
    form.method !== 'post' ||
    !(form.elements instanceof HTMLFormControlsCollection)
  )
    return
  let name: HTMLInputElement | undefined
  for (const control of form.elements) {
    // Includes submit buttons outside the form associated via form="…".
    if (control.hasAttribute('formaction') || control.hasAttribute('formmethod')) return
    if (control === password || !(control instanceof HTMLInputElement)) continue
    if (control.type === 'password') return
    if (fieldType(control) !== 'username') continue
    if (
      name ||
      !Node.prototype.contains.call(form, control) ||
      control.multiple ||
      control.value !== '' ||
      !usable(control)
    )
      return
    name = control
  }
  return name
}

function notify(input: HTMLInputElement) {
  input.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }),
  )
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

if (window === top && location.protocol === 'https:' && isSecureContext) {
  let hit:
    | {
        ref: WeakRef<HTMLInputElement>
        field: FormField
        token: string
        page: string
        pair?: { ref: WeakRef<HTMLInputElement>; form: WeakRef<HTMLFormElement>; action: string }
      }
    | undefined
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
      const username = field === 'password' ? companion(input) : undefined
      const pair =
        username && input.form
          ? { ref: new WeakRef(username), form: new WeakRef(input.form), action: input.form.action }
          : undefined
      hit = { ref: new WeakRef(input), field, token, page: location.href, pair }
      ipcRenderer.send('entries:target', field, token, !!pair)
    },
    true,
  )
  window.addEventListener('pagehide', () => {
    hit = undefined
  })
  ipcRenderer.on('entries:fill', (_event, token: string, { value, username }: FieldValues) => {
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
      let name: HTMLInputElement | undefined
      if (username !== undefined) {
        name = target.pair?.ref.deref()
        if (
          target.field !== 'password' ||
          !name ||
          !target.pair ||
          !input.form ||
          target.pair.form.deref() !== input.form ||
          target.pair.action !== input.form.action ||
          companion(input) !== name ||
          !pairableUsername(username) ||
          (name.maxLength !== -1 && name.maxLength < username.length)
        )
          return
        // Check both nodes before changing either. Set both values before
        // dispatching events that might rerender or submit the form.
        name.value = username
      }
      input.value = value
      success = true
      ipcRenderer.send('arc:edited')
      if (name) notify(name)
      notify(input)
    } finally {
      ipcRenderer.send('entries:filled', token, success)
    }
  })
}
