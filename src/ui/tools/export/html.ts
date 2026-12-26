import assets from 'arc:easel-export'
import type { Easel } from '../../../shared/types'
import { webURL } from '../../../shared/urls'

export function escape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function link(url: string, title: string, body: string, style = '') {
  const target = webURL(url)
  if (!target) return body
  return (
    '<a class="' +
    style +
    '" target="_blank" rel="noopener noreferrer" aria-label="' +
    escape(title) +
    '" href="' +
    escape(target.href) +
    '">' +
    body +
    '</a>'
  )
}

export function dataBlock(id: string, value: unknown) {
  // JSON inside a script element is raw text. Do not let a board title
  // or an annotation terminate the element, even in a local export.
  const body = JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
  return '<script id="' + id + '" type="application/json">' + body + '</script>'
}

export function page(
  kind: 'board' | 'gallery',
  title: string,
  body: string,
  options: { icon?: string; fonts?: string; embedded?: boolean } = {},
) {
  const { style, script, hash } = assets[kind]
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "style-src 'unsafe-inline'",
    "img-src 'self' file: data:",
    "font-src 'self' file: data:",
    'frame-src https: http:',
    "script-src '" + hash + "'",
  ].join('; ')
  const icon = options.icon?.startsWith('data:image/png;base64,')
    ? '<link rel="icon" href="' + escape(options.icon) + '">'
    : ''
  const licenses = options.embedded ? dataBlock('font-licenses', assets.licenses) : ''
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '">' +
    '<meta name="referrer" content="no-referrer"><title>' +
    escape(title) +
    '</title>' +
    icon +
    '<style>' +
    (options.fonts ?? '') +
    style +
    '</style></head><body>' +
    body +
    licenses +
    '<script>' +
    script +
    '</script></body></html>'
  )
}

export function boardRoot(index: number) {
  return 'Easel-' + (index + 1) + '/'
}

function mark(size: number) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 36 36" fill="none" stroke="#f25e6b" stroke-width="4" stroke-linecap="round"><path d="M5 16C8 3 19 2 14 15S7 38 18 24 33 4 29 18Q26 29 32 25"/></svg>'
  )
}

export function gallery(docs: Easel[], today: Date) {
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const rows = docs
    .map((doc, i) => {
      const title = escape(doc.title || 'Untitled Easel')
      const edited = Number.isFinite(doc.updated) && Math.abs(doc.updated) < 8.64e15 ? doc.updated : 0
      const created =
        doc.created && Number.isFinite(doc.created) && Math.abs(doc.created) < 8.64e15 ? doc.created : 0
      const info = [
        edited ? 'Edited ' + date.format(edited) : '',
        created ? 'Created ' + date.format(created) : '',
      ]
        .filter(Boolean)
        .join('<br>')
      return (
        '<li data-title="' +
        title +
        '" data-group="' +
        (doc.wasShared ? 'shared' : 'private') +
        '" data-shared="' +
        String(!!doc.wasShared) +
        '" data-created="' +
        created +
        '" data-edited="' +
        edited +
        '">' +
        '<a class="row" href="' +
        boardRoot(i) +
        'index.html">' +
        mark(22) +
        '<h2>' +
        title +
        (doc.wasShared ? '<span>Shared</span>' : '') +
        '</h2><small>' +
        info +
        '</small></a></li>'
      )
    })
    .join('')
  return page(
    'gallery',
    'My Easels',
    '<main><h1>' +
      mark(36) +
      'My Easels</h1><p>' +
      docs.length +
      (docs.length === 1 ? ' Easel' : ' Easels') +
      ', saved from Arc Rebuilt on ' +
      date.format(today) +
      '</p>' +
      '<aside><p>Open an Easel below to read it, follow its links or play a video. You can use these pages offline. Live websites and videos need an internet connection.</p>' +
      '<p>Keep this folder together so each Easel can find its pictures and fonts.</p></aside>' +
      '<nav aria-label="View options"><label>Show<select id="filter"><option value="all">All Easels</option><option value="shared">Shared</option><option value="private">Private</option></select></label>' +
      '<label>Sort by<select id="sort"><option value="edited">Last edited</option><option value="created">Created</option><option value="title">Title</option></select></label></nav>' +
      '<ul>' +
      rows +
      '</ul><p role="status" hidden>No Easels match this filter.</p>' +
      '<details><summary>How to share an Easel</summary><p>To send one board, use Export as Web Page in Arc Rebuilt. To send your entire collection, share the ZIP.</p>' +
      '<p>The Shared label describes a board’s previous sharing status. Anyone with these files can read them.</p></details></main>',
  )
}
