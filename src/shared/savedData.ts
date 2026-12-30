export type ManagerSection = 'passwords' | 'cards' | 'addresses'
export const addressFields = {
  name: 'Full name',
  'given-name': 'First name',
  'additional-name': 'Middle name',
  'family-name': 'Last name',
  organization: 'Organization',
  'address-line1': 'Address line 1',
  'address-line2': 'Address line 2',
  'address-line3': 'Address line 3',
  'address-level2': 'City',
  'address-level1': 'State or region',
  'postal-code': 'Postal code',
  country: 'Country code',
  email: 'Email',
  tel: 'Phone number',
}
export type AddressField = keyof typeof addressFields
export type AddressInput = AddressField | 'street-address'
export type AddressFields = Partial<Record<AddressField, string>>
export interface SavedAddress {
  id: string
  kind: 'addresses'
  fields: AddressFields
}
export function normalizeAddress(fields: AddressFields) {
  const clean: AddressFields = {}
  for (const key of Object.keys(addressFields) as AddressField[]) {
    const value = fields?.[key]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.length > 512 || /[\p{Cc}\p{Bidi_Control}]/u.test(value))
      return
    const text = value.trim()
    if (text) clean[key] = text
  }
  return Object.keys(clean).length ? clean : undefined
}
export function addressName(f: AddressFields) {
  return f.name || [f['given-name'], f['additional-name'], f['family-name']].filter(Boolean).join(' ')
}
export function addressLabel(f: AddressFields) {
  const values = [
    addressName(f),
    f.organization,
    f['address-line1'],
    f['address-level2'],
    f.email,
    f.tel,
    f.country,
  ].filter(Boolean) as string[]
  return { title: values.shift() || 'Address', subtitle: values.slice(0, 3).join(' · ') }
}

export interface SavedLogin {
  kind: 'passwords'
  id: string
  site: string
  username: string
  password: string
  note: string
}
export interface SavedCard {
  kind: 'cards'
  id: string
  name: string
  nickname: string
  number: string
  month: number
  year: number
}
export type SavedEntry = SavedLogin | SavedCard | SavedAddress
export type EntryDescription = {
  id: string
  title: string
  subtitle: string
  kind: ManagerSection
  availableFields?: AddressInput[]
}

export type ImportReview = {
  id: string
  ready: number
  unsupported: number
  conflicts: number
  duplicates: number
}

export type ManagerRequest =
  | { op: 'choosePasswords' | 'chooseAddresses' | 'useSwitchAddresses' | 'cancelImport' }
  | { op: 'importPasswords' | 'importAddresses'; id: string }
  | { op: 'state' | 'lock' }
  | { op: 'create' | 'unlock'; phrase: string }
  | { op: 'change'; phrase: string; current: string }
  | { op: 'save'; entry: SavedEntry }
  | { op: 'edit' | 'remove'; id: string }
  | { op: 'fill'; id: string; includeUsername?: boolean; includeAddress?: AddressInput[] }

export type ManagerView = {
  status: 'empty' | 'locked' | 'unlocked'
  items: EntryDescription[]
  error?: string
  entry?: SavedEntry
  chosen?: boolean
  switchCopyUnavailable?: boolean
  review?: ImportReview
  imported?: number
}

// Only a live, browser-owned HTTP challenge can create this picker.
// It is not a form field or an argument of the general openManager IPC.
export type SignInDestination = { field: 'http'; origin: string; scheme: 'Basic' | 'Digest' }
export type ManagerDestination = import('./formFields').FillDestination | SignInDestination

export type ManagerInfo = {
  profile: string
  section: ManagerSection
  fromSwitch?: boolean
  addressDirectory?: string
  dark: boolean
  destination?: ManagerDestination
}
export type ManagerAPI = {
  start: () => Promise<ManagerInfo>
  request: (input: ManagerRequest) => Promise<ManagerView>
  onLock: (handler: () => void) => () => void
  close: (choice?: 'manual') => void
}

// Passwords belong to an exact HTTPS origin, including non-default ports.
// An address containing credentials must never become a display label.
export function loginOrigin(input: string) {
  const site = input.trim()
  if (!site || site.length > 2048 || /[\s\\]/u.test(site)) return ''
  try {
    const url = new URL(site.includes('://') ? site : 'https://' + site)
    return url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.hostname &&
      !url.hostname.endsWith('.')
      ? url.origin
      : ''
  } catch {
    return ''
  }
}

export function cardName(number: string) {
  if (/^4/.test(number)) return 'Visa'
  if (/^(34|37)/.test(number)) return 'American Express'
  if (/^(5[1-5])/.test(number) || (+number.slice(0, 4) >= 2221 && +number.slice(0, 4) <= 2720))
    return 'Mastercard'
  if (/^(6011|65|64[4-9])/.test(number)) return 'Discover'
  if (/^35/.test(number)) return 'JCB'
  return 'Card'
}
export function cardNumber(input: string) {
  const digits = input.replace(/[ -]/g, '')
  if (!/^\d{12,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return ''
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const n = Number(digits[digits.length - 1 - i]) * (i % 2 === 1 ? 2 : 1)
    sum += n > 9 ? n - 9 : n
  }
  return sum % 10 === 0 ? digits : ''
}
export function currentCard(card: Pick<SavedCard, 'year' | 'month'>, now = new Date()) {
  return (
    Number.isInteger(card.month) &&
    card.month >= 1 &&
    card.month <= 12 &&
    Number.isInteger(card.year) &&
    card.year <= now.getFullYear() + 30 &&
    (card.year > now.getFullYear() || (card.year === now.getFullYear() && card.month > now.getMonth()))
  )
}

export function blankEntry(kind: ManagerSection): SavedEntry {
  if (kind === 'addresses') return { id: '', kind, fields: {} }
  return kind === 'passwords'
    ? { kind, id: '', site: '', username: '', password: '', note: '' }
    : {
        kind,
        id: '',
        name: '',
        nickname: '',
        number: '',
        month: new Date().getMonth() + 1,
        year: new Date().getFullYear(),
      }
}
