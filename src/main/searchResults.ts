import { Parser } from 'htmlparser2'
import type { Bookmark, SearchEngine } from '../shared/types'
import { cleanURL, webURL } from '../shared/urls'
import { plainLabel } from '../shared/tidy'
import { publicPreviewURL } from './publicPreview'

function destination(base: URL, href: string) {
  if (!href || href.length > 8192 || href.startsWith('#')) return
  let url = URL.parse(href, base)
  if (!url || !webURL(url.href)) return
  const provider = url.hostname.replace(/^(?:www|html)\./, '')
  if (provider === 'google.com' && url.pathname === '/url') {
    url = webURL(url.searchParams.get('q') || url.searchParams.get('url') || '')
  } else if (provider === 'bing.com' && url.pathname === '/ck/a') {
    const value = url.searchParams.get('u')
    if (!value?.startsWith('a1')) return
    url = webURL(Buffer.from(value.slice(2), 'base64url').toString('utf8'))
  } else if (provider === 'duckduckgo.com' && url.pathname.startsWith('/l/')) {
    url = webURL(url.searchParams.get('uddg') ?? '')
  }
  if (
    !url ||
    !publicPreviewURL(url.href) ||
    (url.hostname === base.hostname &&
      /^\/(?:search|sorry|captcha|url|ck\/|l\/|aclick)/i.test(url.pathname)) ||
    /\.(?:crx|app|pkg|dmg|msi|exe|js|mjs|zip|gz|tar|xz|rar|bat|apk|desktop|command|scr|ps1|sh)\/?$/i.test(
      url.pathname,
    ) ||
    /(?:^|\.)(?:doubleclick\.net|googleadservices\.com|googlesyndication\.com|bingads\.microsoft\.com)$/i.test(
      url.hostname,
    )
  )
    return
  return cleanURL(url.href)
}

type Candidate = { raw: string; title: string; collecting: boolean; selected: boolean }
// Only organic entries in a result block qualify. Skip advertising,
// navigation, "related searches" and any site-requested challenges.
export function organicResults(engine: SearchEngine, search: string, html: string, count: number) {
  const base = webURL(search)
  const found: Bookmark[] = []
  if (!base || count <= 0) return found
  const seen = new Set<string>()
  const stack: {
    main?: boolean
    skip?: boolean
    item?: boolean
    header?: boolean
    link?: Candidate
    title?: boolean
  }[] = []
  let anchor: Candidate | undefined
  const parser = new Parser({
    onopentag(name, attrs) {
      if (stack.length >= 192) {
        parser.pause()
        return
      }
      const parent = stack.at(-1)
      const classes = attrs.class?.split(/\s+/) ?? []
      const skip =
        parent?.skip ||
        ['script', 'style', 'button', 'form', 'nav', 'noscript', 'svg', 'template', 'footer'].includes(
          name,
        ) ||
        attrs['aria-hidden'] === 'true' ||
        'hidden' in attrs ||
        /^(?:botstuff|topstuff|tads|tadsb|bottomads|rhs|b_context|b_tween|b_pole|ads)$/i.test(
          attrs.id ?? '',
        ) ||
        classes.some((value) =>
          /^(?:b_ad|b_adTop|b_adBottom|ad|advert|ads|sponsored|result--ad|ad-result|results--ads|sidebar)$/i.test(
            value,
          ),
        ) ||
        !!attrs['data-text-ad'] ||
        !!attrs['data-ad-client']
      const main = parent?.main || ['main', 'search', 'rso'].includes(attrs.id)
      const item =
        parent?.item ||
        (engine === 'Bing' && name === 'li' && classes.includes('b_algo')) ||
        (engine === 'Brave' && (classes.includes('snippet') || 'data-pos' in attrs)) ||
        (engine === 'Ecosia' && classes.some((c) => c === 'result' || c === 'result-body'))
      const header = parent?.header || name === 'h2'
      const frame: (typeof stack)[number] = { skip, main, item, header }
      stack.push(frame)
      if (skip) return
      if (name === 'a' && attrs.href) {
        const selected =
          (engine === 'Bing' && !!item && header) ||
          (engine === 'DuckDuckGo' &&
            (classes.includes('result__a') || attrs['data-testid'] === 'result-title-a')) ||
          (engine === 'Brave' &&
            !!item &&
            (classes.includes('heading') || classes.includes('snippet-title') || header)) ||
          (engine === 'Ecosia' &&
            (classes.includes('result-title') ||
              classes.includes('result__title') ||
              (!!item && header)))
        frame.link = anchor = { raw: attrs.href, title: '', collecting: selected, selected }
      }
      if (engine === 'Google' && main && anchor && name === 'h3' && attrs.role !== 'header') {
        anchor.selected = true
        anchor.collecting = true
        anchor.title = ''
        frame.title = true
      }
    },
    ontext(text) {
      if (anchor?.collecting && !stack.at(-1)?.skip && anchor.title.length < 800)
        anchor.title += text.slice(0, 800)
    },
    onclosetag() {
      const frame = stack.pop()
      if (frame?.title && anchor) anchor.collecting = false
      if (!frame?.link) return
      const { raw, title, selected } = frame.link
      anchor = undefined
      if (!selected) return
      const clean = plainLabel(title, 512)
      const url = destination(base, raw)
      if (!clean || !url || seen.has(url)) return
      seen.add(url)
      found.push({ url, title: clean })
      if (found.length >= count) parser.pause()
    },
  })
  parser.end(html.slice(0, 1_300_000))
  return found
}
