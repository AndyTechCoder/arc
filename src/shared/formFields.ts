import { currentCard, type SavedEntry } from './savedData'

export const fieldNames = {
  password: 'Password',
  username: 'Username',
  'cc-number': 'Card Number',
  'cc-name': 'Name on Card',
  'cc-exp-month': 'Expiration Month',
  'cc-exp-year': 'Expiration Year',
  'cc-exp': 'Expiration Date',
}
export type FormField = keyof typeof fieldNames
export type FillDestination = { field: FormField; origin: string }
export const isCard = (field: FormField) => field.startsWith('cc-')

export function fieldContent(destination: FillDestination, item: SavedEntry) {
  const { field, origin } = destination
  if (item.kind === 'passwords') {
    if (item.site !== origin) return
    if (field === 'password') return item.password
    if (field === 'username') return item.username
    return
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
