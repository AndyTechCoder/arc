import type { Note } from './types'
import { linkAddress, noteParagraphs, readNoteText } from './richNote'
import { pngPrefix } from './noteImages'

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Build a self-contained, readable file from local text and validated
// ranges. Never embed markup, scripts or styles from the source document.
export function noteHTML(note: Note) {
  const title = escape(
    note.title
      .trim()
      .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
      .trim() || 'Untitled Note',
  )
  const rows = noteParagraphs(readNoteText(note))
  const output = [
    '<!doctype html><html><head><meta charset="utf-8">',
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">",
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="referrer" content="no-referrer"><title>',
    title,
    '</title>',
    '<style>html{color-scheme:light dark}body{font:16px/1.55 system-ui,sans-serif;max-width:42rem;margin:8vh auto;padding:0 6vw;overflow-wrap:anywhere}',
    'p,ol,ul{margin:0}ol,ul{padding-inline-start:1.75em}h1,h2,h3{line-height:1.3;margin:12px 0 4px}',
    'h1{font-size:28px}h2{font-size:23px}h3{font-size:19px}main>h1:first-child{font-size:34px;margin-bottom:16px;color:#220c7f}',
    'img{max-width:100%;height:auto;border-radius:4px;vertical-align:middle}@media(prefers-color-scheme:dark){main>h1:first-child{color:#e6e6ff}}',
    '</style></head><body><main style="white-space:pre-wrap"><h1>',
    title,
    '</h1>',
  ]
  if (!rows) output.push('<p>', escape(note.body), note.body.endsWith('\n') ? '<br>' : '', '</p>')
  for (const row of rows ?? []) {
    const list = row.marker ? (row.marker === '•' ? 'ul' : 'ol') : undefined
    const tag = list
      ? 'li'
      : row.style === 'h1' || row.style === 'h2' || row.style === 'h3'
        ? row.style
        : 'p'
    if (list)
      output.push(
        ('<' + list + '><li style="list-style:none">').repeat(row.level),
        list === 'ul' ? '<ul>' : '<ol start="' + parseInt(row.marker!, 10) + '">',
      )
    output.push('<', tag, '>')
    let link: string | undefined
    for (const run of row.runs) {
      const url = run.url ? linkAddress(run.url) : undefined
      if (link !== url) {
        if (link) output.push('</a>')
        if (url) output.push('<a rel="noreferrer" href="', escape(url), '">')
        link = url
      }
      let value = run.image
        ? '<img alt="' + escape(run.image.alt ?? '') + '" src="' + pngPrefix + run.image.png + '">'
        : escape(run.text)
      if (run.bold) value = '<strong>' + value + '</strong>'
      if (run.italic) value = '<em>' + value + '</em>'
      if (run.underline) value = '<u>' + value + '</u>'
      if (run.strikethrough) value = '<s>' + value + '</s>'
      output.push(value)
    }
    if (link) output.push('</a>')
    if (!row.runs.length || row.runs.at(-1)?.text.endsWith('\n')) output.push('<br>')
    output.push('</', tag, '>')
    if (list) output.push('</', list, '>', ('</li></' + list + '>').repeat(row.level))
  }
  output.push('</main></body></html>')
  return output.join('')
}
