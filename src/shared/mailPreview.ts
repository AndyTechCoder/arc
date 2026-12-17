import { Parser } from 'htmlparser2'
import type { Letter, PreviewSource } from './appPreview'

export interface MailSummary {
  subject?: string
  sender?: string
  summary?: string
  id?: string
  href?: string
  date?: string
}

function clean(value: string | undefined, max: number) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function gmailThread(item: MailSummary) {
  try {
    const url = new URL(item.href ?? '')
    if (url.hostname === 'mail.google.com') {
      const id = url.searchParams.get('message_id')
      if (id && /^[0-9a-f]{4,32}$/i.test(id)) return id
      const fragment = url.hash.match(/^#(?:inbox|all)\/([A-Za-z0-9_-]{4,128})$/)?.[1]
      if (fragment) return fragment
    }
  } catch {
    /* An entry can have only its Atom id. */
  }
  const decimal = item.id?.match(
    /^(?:tag:gmail\.google\.com,2004:|#?(?:thread|msg)-[af]:)(\d{1,25})$/,
  )?.[1]
  if (decimal) return BigInt(decimal).toString(16)
  if (item.id && /^[0-9a-f]{4,32}$/i.test(item.id)) return item.id
  return undefined
}

function outlookThread(item: MailSummary) {
  const id = item.id || item.href?.match(/\/id\/([^/?#]{1,768})/)?.[1]
  if (!id) return
  try {
    const raw = decodeURIComponent(id)
    if (/^[A-Za-z0-9+=_/-]{2,768}$/.test(raw)) return encodeURIComponent(raw)
  } catch {
    /* Ignore an invalid encoded ID. */
  }
  return undefined
}

// Derive all actions from the verified account. Feed HTML, redirects,
// remote images and arbitrary links are never navigated or inserted.
export function mailbox(source: PreviewSource, items: MailSummary[]): Letter[] {
  if (source.kind !== 'mail') return []
  const letters: Letter[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const sender = clean(item.sender, 150)
    const subject = clean(item.subject, 300)
    if (!sender && !subject) continue
    const google = source.app === 'gmailPreview'
    const id = google ? gmailThread(item) : outlookThread(item)
    if (id && seen.has(id)) continue
    if (id) seen.add(id)
    const href = id ? source.base + (google ? '#inbox/' : 'inbox/id/') + id : source.root
    const date = Date.parse(item.date ?? '')
    letters.push({
      sender: sender || 'Unknown sender',
      subject: subject || '(No subject)',
      summary: clean(item.summary, 500),
      date: Number.isFinite(date) ? date : 0,
      href,
    })
    if (letters.length === 25) break
  }
  return letters
}

// Gmail's published Atom feed uses 0.3. Also accept Atom 1.0 entries.
// Reject HTML sign-in responses instead of reporting an empty inbox.
export function atomMail(source: PreviewSource, text: string) {
  if (source.app !== 'gmailPreview' || text.length > 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(text))
    return
  const items: MailSummary[] = []
  let valid = false,
    ended = false,
    failed = false
  let entry: MailSummary | undefined
  let fullCount = ''
  const stack: string[] = []
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const key = name.split(':').pop()!
        stack.push(key)
        if (stack.length > 32) failed = true
        if (stack.length === 1) {
          const ns = name.includes(':') ? attributes['xmlns:' + name.split(':')[0]] : attributes.xmlns
          valid =
            key === 'feed' && ['http://purl.org/atom/ns#', 'http://www.w3.org/2005/Atom'].includes(ns)
        }
        if (key === 'entry' && stack.length === 2) entry = {}
        if (key === 'link' && entry && (!attributes.rel || attributes.rel === 'alternate'))
          entry.href = attributes.href?.slice(0, 2048)
      },
      ontext(value) {
        const key = stack.at(-1)
        if (key === 'fullcount' && stack.length === 2) fullCount += value.trim()
        if (!entry) return
        const add = (field: keyof MailSummary) => {
          entry![field] = ((entry![field] ?? '') + value).slice(0, 1024)
        }
        if (stack.length === 3) {
          if (key === 'id' || key === 'summary') add(key)
          if (key === 'title') add('subject')
          if (
            key === 'modified' ||
            key === 'updated' ||
            ((key === 'issued' || key === 'published') && !entry.date)
          )
            entry.date = value.trim()
        } else if (key === 'name' && stack.at(-2) === 'author') add('sender')
      },
      onclosetag(_name, implied) {
        const key = stack.pop()
        if (key === 'entry' && entry) {
          if (items.length < 25) items.push(entry)
          entry = undefined
        }
        if (!stack.length && key === 'feed' && !implied) ended = true
      },
      onerror() {
        failed = true
      },
    },
    { xmlMode: true, decodeEntities: true },
  )
  parser.end(text)
  if (failed || !valid || !ended || (!items.length && Number(fullCount) > 0)) return
  return mailbox(source, items)
}
