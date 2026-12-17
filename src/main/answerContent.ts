import { Parser } from 'htmlparser2'
import { plainLabel, pinNames } from '../shared/tidy'
import { sameSite } from '../shared/urls'
import { linkMetadata } from '../shared/linkMetadata'
import type { HoverAnswer, PreviewDetail } from '../shared/hoverCard'

export interface PreviewPassage {
  title: string
  description?: string
  text: string[]
  host: string
}

const skip = new Set([
  'script',
  'style',
  'textarea',
  'template',
  'svg',
  'noscript',
  'nav',
  'aside',
  'footer',
  'form',
  'button',
  'select',
  'iframe',
])
const passages = new Set(['h1', 'h2', 'p', 'li', 'blockquote'])
const boilerplate =
  /\b(?:accept (?:all )?cookies|cookie (?:policy|settings)|sign (?:in|up) to|subscribe to our|enable javascript|all rights reserved|skip to (?:main|content)|[a-z]+ privacy policy)\b/i

// Parse a bounded amount of HTML without a document, JavaScript or external
// resource loads. Prefer editorial text inside main and article elements.
export function extractPassage(address: URL, html: string) {
  const tags = linkMetadata(address, html)
  let depth = 0,
    hidden = 0,
    article = 0,
    part = 0,
    heading = '',
    text = '',
    tag = ''
  let blocked = false
  const inside: string[] = [],
    outside: string[] = []
  const parser = new Parser({
    onopentag(name, attrs) {
      if (++depth > 256) {
        parser.pause()
        return
      }
      if (
        name === 'meta' &&
        /^(?:robots|googlebot)$/i.test(attrs.name ?? '') &&
        /(?:^|[ ,])(?:nosnippet|none|max-snippet:0)(?:$|[ ,])/.test((attrs.content ?? '').toLowerCase())
      ) {
        blocked = true
        parser.pause()
        return
      }
      if (hidden) return
      if (
        skip.has(name) ||
        'hidden' in attrs ||
        attrs['aria-hidden'] === 'true' ||
        'data-nosnippet' in attrs
      ) {
        hidden = depth
        return
      }
      if (!article && (name === 'article' || name === 'main' || attrs.role === 'main')) article = depth
      if (!part && passages.has(name)) {
        text = ''
        tag = name
        part = depth
      }
      if (name === 'br') text += ' '
    },
    ontext(value) {
      if (part && !hidden && text.length < 2400) text += value.slice(0, 2400 - text.length)
    },
    onclosetag() {
      if (part === depth) {
        const clean = plainLabel(text, 2400)
        if (clean && !boilerplate.test(clean)) {
          if (tag === 'h1' && !heading) heading = clean.slice(0, 300)
          else if (
            tag !== 'h2' &&
            (clean.length >= 20 || (clean.length >= 9 && /\p{Script=Han}/u.test(clean)))
          ) {
            const list = article ? inside : outside
            if (list.length < 36) list.push(clean.slice(0, 980))
          }
        }
        part = 0
      }
      if (hidden === depth) hidden = 0
      if (article === depth) article = 0
      depth--
    },
  })
  parser.end(html.slice(0, 768 * 1024))
  const title = tags.title || heading
  if (
    blocked ||
    !title ||
    /^(?:access denied|sorry|just a moment|verify you are human|robot check|sign in|captcha|attention required|untitled|loading[. …]*)\b/i.test(
      title,
    )
  )
    return
  const lines = Array.from(new Set(inside.length ? inside : outside))
  let available = 5800
  const body: string[] = []
  for (const line of lines) {
    if (available <= 0) break
    body.push(line.slice(0, available))
    available -= line.length
  }
  const passage: PreviewPassage = {
    title,
    host: address.hostname,
    text: body,
    description: tags.description,
  }
  return { passage, image: tags.image, favicon: tags.favicon }
}

function generatedDetails(entries: unknown): PreviewDetail[] {
  if (!Array.isArray(entries) || entries.length < 2 || entries.length > 4) return []
  const details: PreviewDetail[] = []
  for (const item of entries) {
    if (!item || typeof item !== 'object') return []
    const label = plainLabel(item.label, 30).replace(/[:：]$/, '')
    const info = plainLabel(item.info, 133)
    const icon = plainLabel(item.icon, 50)
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, '')
    if (!label || !info) return []
    details.push({ label: label + ':', info, icon: icon || 'info.circle' })
  }
  return details
}
const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' })
const uninformative =
  /^(?:and|are|but|for|has|the|with|into|which|what|this|when|from|these|that|their|being|will|your|there|more|how|you|can|where|why|who|about|have|had|was|its|been|all|to|is|do|on|in|by|of|it|an|so|or|if|at|my|as|we|am|be|us)$/i
function terms(text: string) {
  return new Set(
    text
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((t) => t.length >= 2 && !uninformative.test(t)),
  )
}
function sharedTerms(terms: Set<string>, other: Set<string>) {
  let similar = 0
  for (const term of terms) if (other.has(term)) similar++
  return similar
}

function extracts(input: PreviewPassage, question?: string) {
  const details: PreviewDetail[] = []
  const seen = new Set([input.title.toLowerCase()])
  const title = terms(input.title)
  const query = terms(question ?? '')
  const slots = [
    ['Overview:', 'doc.text'],
    ['Details:', 'list.bullet'],
    ['More:', 'book'],
  ]
  const sections = [input.description, ...input.text]
  const all = sections.map((text) => terms(text ?? ''))
  const queryWords = Array.from(query).map((word) => ({
    word,
    weight: 1.4 + 3 / (all.filter((words) => words.has(word)).length || 1),
  }))
  const candidates: { value: string; words: Set<string>; section: number; score: number }[] = []
  for (const [section, text] of sections.entries()) {
    if (!text || boilerplate.test(text)) continue
    let line = 0
    for (const sentence of segmenter.segment(text)) {
      const value = plainLabel(sentence.segment, 1000)
      if (
        value.length < 12 ||
        seen.has(value.toLowerCase()) ||
        /^(?:yes|no|click here|find out|if you have questions|for step-by-step|for the full)[, .!]/i.test(
          value,
        ) ||
        /[?？]$/.test(value)
      )
        continue
      seen.add(value.toLowerCase())
      const words = terms(value)
      if (!words.size) continue
      // Prefer a complete statement from the opening summary or article.
      // The search phrase ranks local sentences and never leaves the device.
      let score = 3 / (1 + section / 3) + (section === 0 ? 2 : 0) - Math.min(1.2, line++ * 0.35)
      score += Math.min(1.3, sharedTerms(words, title) * 0.45)
      score += Math.min(
        10,
        queryWords.reduce((sum, { word, weight }) => sum + (words.has(word) ? weight : 0), 0),
      )
      if (/[.!。！]["”']?$/.test(value)) score += 2
      if (value.length > 135) score -= 1.3
      if (value.length < 24 && !/\p{Script=Han}/u.test(value)) score -= 2.5
      if (/\b(?:19|20)\d{2}\b|\p{Sc}\s*\d/u.test(value)) score += 0.4
      candidates.push({ value, words, section, score })
    }
  }
  const used = new Set<number>()
  const picked: Set<string>[] = []
  for (const { value, words, section, score } of candidates.sort((a, b) => b.score - a.score)) {
    if ((used.has(section) || score < 1.6) && details.length) continue
    if (picked.some((prior) => sharedTerms(words, prior) >= Math.min(prior.size, words.size) * 0.7))
      continue
    const [label, icon] = slots[details.length]
    const trimmed =
      value.length > 128
        ? value
            .slice(0, 125)
            .replace(/\s+\S*$/, '')
            .replace(/[,;:]$/, '') + '…'
        : value
    details.push({ label, info: trimmed, icon })
    used.add(section)
    picked.push(words)
    if (details.length >= slots.length) break
  }
  return details
}

export function localAnswer(
  source: string,
  target: string,
  info: PreviewPassage,
  result?: Record<string, unknown>,
  question?: string,
): HoverAnswer {
  if (sameSite(source, target)) return { kind: 'small', title: info.title }
  if (result?.blocked === true) return { kind: 'blocked' }
  const quick = plainLabel(result?.quickSummary, 100)
  const generated = generatedDetails(result?.details)
  if (quick && generated.length) return { kind: 'answer', title: quick, details: generated }
  const details = extracts(info, question)
  if (!details.length) return { kind: 'small', title: info.title }
  return { kind: 'answer', title: pinNames(info).filtered || info.title, details }
}
