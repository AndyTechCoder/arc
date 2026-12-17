export type ManagerSection = 'passwords' | 'cards'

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
export type SavedEntry = SavedLogin | SavedCard
export type EntryDescription = {
  id: string
  title: string
  subtitle: string
  kind: ManagerSection
}

export type ManagerRequest =
  | { op: 'state' | 'lock' }
  | { op: 'create' | 'unlock'; phrase: string }
  | { op: 'change'; phrase: string; current: string }
  | { op: 'save'; entry: SavedEntry }
  | { op: 'edit' | 'remove'; id: string }
  | { op: 'fill'; id: string }

export type ManagerView = {
  status: 'empty' | 'locked' | 'unlocked'
  items: EntryDescription[]
  error?: string
  entry?: SavedEntry
}

export type ManagerInfo = {
  profile: string
  section: ManagerSection
  dark: boolean
  destination?: import('./formFields').FillDestination
}
export type ManagerAPI = {
  start: () => Promise<ManagerInfo>
  request: (input: ManagerRequest) => Promise<ManagerView>
  onLock: (handler: () => void) => () => void
  close: () => void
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
