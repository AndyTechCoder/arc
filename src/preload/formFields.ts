import { ipcRenderer } from 'electron'
import type { AddressInput } from '../shared/savedData'
import {
  type FormField,
  addressSelection,
  fieldNames,
  isAddress,
  type FieldValues,
  pairableUsername,
} from '../shared/formFields'

type TextControl = HTMLInputElement | HTMLTextAreaElement
type Control = TextControl | HTMLSelectElement

function fieldType(input: Control): FormField | undefined {
  const tokens = input.autocomplete.toLowerCase().split(/\s+/).filter(Boolean)
  const autocomplete = tokens.at(-1) === 'webauthn' ? tokens.at(-2) : tokens.at(-1)
  if (input instanceof HTMLTextAreaElement)
    return autocomplete === 'street-address' ? autocomplete : undefined
  if (input instanceof HTMLSelectElement)
    return autocomplete === 'country' || autocomplete === 'address-level1' ? autocomplete : undefined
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

function usable(input: Control) {
  if (
    !input.isConnected ||
    input.ownerDocument !== document ||
    document.visibilityState !== 'visible' ||
    input.disabled ||
    ('readOnly' in input && input.readOnly) ||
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

// The page never sees the review. Keep only the original form and control
// identities in this isolated world. The browser only needs standard field keys.
function addressKey(input: Control) {
  const tokens = input
    .getAttribute('autocomplete')
    ?.trim()
    .toLowerCase()
    .split(/[\t\n\f\r ]+/)
  if (!tokens) return
  const field = tokens.pop()
  if (!field || !isAddress(field) || field !== fieldType(input)) return
  const scope = tokens.join(' ')
  if (tokens[0]?.startsWith('section-') && tokens[0].length > 8) tokens.shift()
  if (tokens[0] === 'shipping' || tokens[0] === 'billing') tokens.shift()
  if (
    (field === 'tel' || field === 'email') &&
    ['home', 'work', 'mobile', 'fax', 'pager'].includes(tokens[0])
  )
    tokens.shift()
  if (
    tokens.length ||
    (input instanceof HTMLInputElement && input.type !== 'text' && input.type !== field)
  )
    return
  return { field, scope }
}

function addressGroup(input: TextControl) {
  const form = input.form
  const clicked = addressKey(input)
  if (
    !clicked ||
    !form ||
    !Node.prototype.contains.call(form, input) ||
    typeof form.action !== 'string' ||
    form.method !== 'post' ||
    !(form.elements instanceof HTMLFormControlsCollection) ||
    form.elements.length > 512
  )
    return
  try {
    if (new URL(form.action).origin !== location.origin) return
  } catch {
    return
  }
  const fieldset = input.closest('fieldset')
  const seen = new Set<AddressInput>()
  const controls = new Map<AddressInput, { ref: WeakRef<Control>; type: string }>()
  for (const control of form.elements) {
    // Includes submit buttons associated via form="…", even outside this form.
    if (control.hasAttribute('formaction') || control.hasAttribute('formmethod')) return
    if (
      (!(control instanceof HTMLInputElement) &&
        !(control instanceof HTMLTextAreaElement) &&
        !(control instanceof HTMLSelectElement)) ||
      control.closest('fieldset') !== fieldset
    )
      continue
    const key = addressKey(control)
    if (!key || key.scope !== clicked.scope) continue
    const { field } = key
    if (seen.has(field)) {
      controls.delete(field)
      continue
    }
    seen.add(field)
    if (
      control.form !== form ||
      !Node.prototype.contains.call(form, control) ||
      ('multiple' in control && control.multiple) ||
      (control instanceof HTMLSelectElement &&
        (control.size > 1 || !control.options.length || control.options.length > 1024)) ||
      control.value !== '' ||
      !usable(control)
    )
      continue
    controls.set(field, { ref: new WeakRef(control), type: control.type })
  }
  if (!controls.has(clicked.field)) return
  controls.delete(clicked.field)
  // Prefer one representation. Don't repeat a full name or a complete street in
  // a form with separate name or street lines, including pre-filled ones.
  for (const [full, ...parts] of [
    ['name', 'given-name', 'family-name', 'additional-name'],
    ['street-address', 'address-line1', 'address-line2', 'address-line3'],
  ] as const) {
    if (!seen.has(full) || !parts.some((part) => seen.has(part))) continue
    controls.delete(full)
    if (!parts.some((part) => part === clicked.field)) for (const part of parts) controls.delete(part)
  }
  if (!controls.size) return
  return {
    controls,
    form: new WeakRef(form),
    action: form.action,
    scope: clicked.scope,
    type: input.type,
    fieldset: fieldset ? new WeakRef(fieldset) : null,
  }
}

function streetValue(input: TextControl, field: FormField, value: string) {
  // Keep the original line breaks for a textarea. A single-line input would
  // otherwise strip the line breaks without any separator.
  return field === 'street-address' && input instanceof HTMLInputElement
    ? value.replaceAll('\n', ', ')
    : value
}

function choiceValue(select: HTMLSelectElement, key: AddressInput, value: string) {
  // Only an exact, unique option value can match. Never guess from localized
  // labels, substrings or the order of options. No option list leaves the page.
  const country = key === 'country'
  if (country && !/^[a-z]{2}$/i.test(value)) return
  const matches = Array.from(select.options).filter((option) =>
    country ? option.value.toUpperCase() === value.toUpperCase() : option.value === value,
  )
  if (matches.length !== 1 || matches[0].matches(':disabled') || matches[0].closest('[hidden]')) return
  return matches[0].value
}

function approvedFields(
  input: TextControl,
  original: ReturnType<typeof addressGroup>,
  address: NonNullable<FieldValues['address']>,
) {
  const current = addressGroup(input)
  const keys = Object.keys(address)
  const field = fieldType(input)
  if (
    !original ||
    !current ||
    !field ||
    !addressSelection(field, keys) ||
    current.form.deref() !== original.form.deref() ||
    current.scope !== original.scope ||
    current.type !== original.type ||
    current.action !== original.action ||
    (current.fieldset === null) !== (original.fieldset === null) ||
    current.fieldset?.deref() !== original.fieldset?.deref()
  )
    return
  const pending = new Map<Control, string>()
  for (const key of keys) {
    const control = current.controls.get(key)?.ref.deref()
    const first = original.controls.get(key)
    const value = address[key]
    if (
      !control ||
      control !== first?.ref.deref() ||
      control.type !== first.type ||
      typeof value !== 'string' ||
      !value
    )
      return
    if (control instanceof HTMLSelectElement) {
      const match = choiceValue(control, key, value)
      if (!match) return
      pending.set(control, match)
    } else {
      const text = streetValue(control, key, value)
      if (control.maxLength !== -1 && control.maxLength < text.length) return
      pending.set(control, text)
    }
  }
  return pending
}

function notify(input: Control) {
  input.dispatchEvent(
    new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }),
  )
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

if (window === top && location.protocol === 'https:' && isSecureContext) {
  let hit:
    | {
        ref: WeakRef<TextControl>
        field: FormField
        token: string
        page: string
        group?: ReturnType<typeof addressGroup>
        pair?: { ref: WeakRef<HTMLInputElement>; form: WeakRef<HTMLFormElement>; action: string }
      }
    | undefined
  window.addEventListener(
    'contextmenu',
    (e) => {
      if (!e.isTrusted) return
      hit = undefined
      const input = e.composedPath()[0]
      if (!(input instanceof HTMLInputElement) && !(input instanceof HTMLTextAreaElement)) return
      const field = fieldType(input)
      if (!field || !usable(input)) return
      const token = crypto.randomUUID()
      const username =
        field === 'password' && input instanceof HTMLInputElement ? companion(input) : undefined
      const pair =
        username && input.form
          ? { ref: new WeakRef(username), form: new WeakRef(input.form), action: input.form.action }
          : undefined
      const group = isAddress(field) ? addressGroup(input) : undefined
      hit = { ref: new WeakRef(input), field, token, page: location.href, pair, group }
      ipcRenderer.send('entries:target', field, token, !!pair, group && [...group.controls.keys()])
    },
    true,
  )
  window.addEventListener('pagehide', () => {
    hit = undefined
  })
  ipcRenderer.on('entries:fill', (_event, token: string, { value, username, address }: FieldValues) => {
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
      value = streetValue(input, target.field, value)
      if (target.field === 'cc-exp-year' && input.maxLength === 2) value = value.slice(-2)
      if (input.maxLength !== -1 && input.maxLength < value.length) return
      let name: HTMLInputElement | undefined
      let extra: Map<Control, string> | undefined
      if (address !== undefined) {
        if (username !== undefined || !isAddress(target.field)) return
        extra = approvedFields(input, target.group, address)
        if (!extra) return
        // Check the whole selection before any write. Change all fields before
        // dispatching the first input event, which may rerender the form.
        for (const [control, text] of extra) control.value = text
      }
      if (username !== undefined) {
        name = target.pair?.ref.deref()
        if (
          target.field !== 'password' ||
          !(input instanceof HTMLInputElement) ||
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
      if (extra) for (const control of extra.keys()) notify(control)
      notify(input)
    } finally {
      ipcRenderer.send('entries:filled', token, success)
    }
  })
}
