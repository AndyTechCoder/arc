import { currentCard, addressFields, addressName, type AddressField, type SavedEntry } from './savedData'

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
export type FillDestination = { field: FormField; origin: string; offerUsername?: boolean }
export type FieldValues = { value: string; username?: string }
// A second field should only receive a name the picker can display faithfully.
export function pairableUsername(value: string) {
  return !!value && value === value.trim() && !/[\p{Cc}\p{Bidi_Control}]/u.test(value)
}
export const isAddress = (field: string): field is AddressField | 'street-address' =>
  Object.hasOwn(addressFields, field) || field === 'street-address'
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
      return [f['address-line1'], f['address-line2'], f['address-line3']].filter(Boolean).join(', ')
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
