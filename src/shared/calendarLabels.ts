// Locale comes from the calendar block or its nearest language ancestor,
// not the machine running Arc. Do not construct formatters for arbitrary
// language tags from a page.
type Words = {
  until: string[]
  from: RegExp
  excluded: string[]
  invited: string[]
  tentative: string[]
  accepted: string[]
}
const labels: Record<string, Words> = {
  de: {
    until: ['bis'],
    from: /\bvon$/iu,
    excluded: ['abgelehnt', 'abgesagt', 'storniert', 'ganztägig'],
    invited: ['eingeladen', 'nicht beantwortet', 'keine antwort', 'ausstehend'],
    tentative: ['vielleicht', 'mit vorbehalt', 'vorläufig'],
    accepted: ['zugesagt', 'angenommen', 'organisator'],
  },
  es: {
    until: ['a', 'hasta'],
    from: /\bde$/iu,
    excluded: ['rechazado', 'rechazada', 'cancelado', 'cancelada', 'todo el día', 'no asistiré'],
    invited: ['invitado', 'invitada', 'sin responder', 'sin respuesta', 'pendiente'],
    tentative: ['quizás', 'quizá', 'tal vez', 'provisional'],
    accepted: ['aceptado', 'aceptada', 'organizador', 'organizadora'],
  },
  fr: {
    until: ['à'],
    from: /\bde$/iu,
    excluded: ['refusé', 'refusée', 'annulé', 'annulée', 'toute la journée', 'journée entière'],
    invited: ['invité', 'invitée', 'sans réponse', 'en attente de réponse'],
    tentative: ['peut-être', 'provisoire'],
    accepted: ['accepté', 'acceptée', 'organisateur', 'organisatrice'],
  },
  it: {
    until: ['alle', 'a'],
    from: /\bdalle$/iu,
    excluded: ['rifiutato', 'rifiutata', 'annullato', 'annullata', 'tutto il giorno'],
    invited: ['invitato', 'invitata', 'nessuna risposta', 'in attesa di risposta'],
    tentative: ['forse', 'provvisorio'],
    accepted: ['accettato', 'accettata', 'organizzatore'],
  },
  nl: {
    until: ['tot'],
    from: /\bvan$/iu,
    excluded: ['geweigerd', 'afgewezen', 'geannuleerd', 'hele dag', 'de hele dag'],
    invited: ['uitgenodigd', 'geen antwoord', 'niet gereageerd'],
    tentative: ['misschien', 'voorlopig'],
    accepted: ['geaccepteerd', 'organisator'],
  },
  pt: {
    until: ['às', 'até', 'a'],
    from: /\bdas$/iu,
    excluded: ['recusado', 'recusada', 'cancelado', 'cancelada', 'dia inteiro', 'o dia todo'],
    invited: ['convidado', 'convidada', 'sem resposta', 'pendente'],
    tentative: ['talvez', 'provisório'],
    accepted: ['aceito', 'aceita', 'aceite', 'organizador', 'organizadora'],
  },
}

type CalendarWords = Words & { months: Map<string, number>; today: string }
const known = new Map<string, CalendarWords>()
function folded(value: string) {
  return value.normalize('NFC').replaceAll('’', "'").toLowerCase()
}

export function calendarWords(language?: string) {
  const code = language?.split('-', 1)[0].toLowerCase()
  if (!code || !Object.hasOwn(labels, code)) return
  const cached = known.get(code)
  if (cached) return cached
  const months = new Map<string, number>()
  // A month can have a different name in a date and on its own.
  for (const month of ['short', 'long'] as const) {
    const format = new Intl.DateTimeFormat(code, { day: 'numeric', month })
    for (let m = 0; m < 12; m++) {
      const part = format.formatToParts(new Date(2026, m, 23)).find((p) => p.type === 'month')
      if (part) months.set(folded(part.value).replace(/\.$/, ''), m)
    }
  }
  const today = folded(new Intl.RelativeTimeFormat(code, { numeric: 'auto' }).format(0, 'day'))
  const words = { ...labels[code], months, today }
  known.set(code, words)
  return words
}

export function calendarDate(value: string, words: CalendarWords) {
  const text = folded(value)
  // Use only named months. Numeric dates like 8/9 can refer to either day.
  for (const match of text.matchAll(
    /(?<![\p{L}\d])(\d{1,2})\.?\s+(?:de\s+)?(\p{L}+)\.?(?:,?\s+(?:de\s+)?(\d{4})(?!\d))?/gu,
  )) {
    const month = words.months.get(match[2])
    if (month !== undefined) return { day: +match[1], month, year: match[3] ? +match[3] : undefined }
  }
  return text.split(/[^\p{L}']+/u).includes(words.today) ? 'today' : undefined
}

export function calendarReply(words: Words | undefined, text: string) {
  if (!words || !text) return
  const value = folded(text.trim())
  if (words.excluded.includes(value)) return 'excluded'
  if (words.invited.includes(value)) return 'invited'
  if (words.tentative.includes(value)) return 'tentative'
  if (words.accepted.includes(value)) return 'accepted'
  return undefined
}
