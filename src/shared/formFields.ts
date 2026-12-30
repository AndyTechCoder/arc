import { currentCard, addressFields, addressName, type AddressInput, type SavedEntry } from './savedData'

export const fieldNames = {
  ...addressFields,
  'street-address': 'Street address',
  password: 'Password',
  username: 'Username',
  'cc-number': 'Card Number',
  'cc-name': 'Name on Card',
  'cc-exp-month': 'Expiration Month',
  'cc-exp-year': 'Expiration Year',
  'cc-exp': 'Expiration Date',
}
export type FormField = keyof typeof fieldNames
export type FillDestination = {
  field: FormField
  origin: string
  offerUsername?: boolean
  offerAddress?: AddressInput[]
}
export type FieldValues = {
  value: string
  username?: string
  address?: Partial<Record<AddressInput, string>>
}
// A second field should only receive a name the picker can display faithfully.
export function pairableUsername(value: string) {
  return !!value && value === value.trim() && !/[\p{Cc}\p{Bidi_Control}]/u.test(value)
}
export const isAddress = (field: string): field is AddressInput =>
  Object.hasOwn(addressFields, field) || field === 'street-address'
// An optional list is either a valid set of *other* address fields or the
// whole multi-field operation is refused. Never silently drop a requested key.
export function addressSelection(field: FormField, keys: unknown): keys is AddressInput[] {
  return (
    isAddress(field) &&
    Array.isArray(keys) &&
    keys.length > 0 &&
    keys.length <= Object.keys(addressFields).length &&
    new Set(keys).size === keys.length &&
    Array.from(keys).every((key) => typeof key === 'string' && key !== field && isAddress(key))
  )
}
export const isCard = (field: FormField) => field.startsWith('cc-')

export function fieldContent(destination: FillDestination, item: SavedEntry) {
  const { field, origin } = destination
  if (item.kind === 'passwords') {
    if (item.site !== origin) return
    if (field === 'password') return item.password
    if (field === 'username') return item.username
    return
  }
  if (item.kind === 'addresses') {
    if (!isAddress(field)) return
    const f = item.fields
    if (field === 'name') return addressName(f)
    if (field === 'street-address')
      return [f['address-line1'], f['address-line2'], f['address-line3']].filter(Boolean).join('\n')
    return f[field]
  }
  if (!currentCard(item)) return
  const month = String(item.month).padStart(2, '0')
  switch (field) {
    case 'cc-name':
      return item.name
    case 'cc-number':
      return item.number
    case 'cc-exp-month':
      return month
    case 'cc-exp-year':
      return String(item.year)
    case 'cc-exp':
      return month + '/' + String(item.year).slice(-2)
    default:
      return
  }
}
