import { readFile, writeFile } from 'node:fs/promises'
import { DomUtils, parseDocument } from 'htmlparser2'

function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

// The renderer can only open http(s) links and only in response to a
// click. Nothing in a dependency's notice becomes markup or executable JS.
function link(url, label) {
  const valid = URL.canParse(url) && /^(http|https):$/i.test(new URL(url).protocol)
  return valid ? '<a href="#" data-url="' + escape(url) + '">' + escape(label) + '</a>' : escape(label)
}
function document(title, css, body) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    '<meta name="color-scheme" content="light dark"><meta name="viewport" content="width=device-width">' +
    '<title>' +
    escape(title) +
    '</title><style>@media screen{::highlight(hits){color:#141414;background:#ffea62}::highlight(current){color:#101010;background:#ffa544}}' +
    css +
    '</style></head><body>' +
    body +
    '</body></html>'
  )
}
function disclosure(id, title, all = false) {
  return (
    '<label class="show' +
    (all ? ' show-all' : '') +
    '" tabindex="0" role="button" aria-expanded="false" aria-controls="' +
    id +
    '" aria-label="Show ' +
    escape(title) +
    '"><input type="checkbox" hidden></label>'
  )
}

export async function writeCredits(entries) {
  const source = await readFile('node_modules/electron/dist/LICENSES.chromium.html', 'utf8')
  const theme = await readFile('assets/credits/about_credits.css', 'utf8')
  const nodes = parseDocument(source).children
  const products = DomUtils.findAll((node) => node.attribs.class === 'product', nodes)
  if (!products.length) throw Error('Missing Chromium licenses. Run npm run setup:electron.')
  const cards = products.map((node, index) => {
    const title = DomUtils.findOne((n) => n.attribs.class === 'title', node.children)
    const home = DomUtils.getElementsByTagName('a', node, true)[0]
    const pre = DomUtils.getElementsByTagName('pre', node, true)
    if (!title || !pre.length) throw Error('Unexpected Chromium license markup.')
    const name = DomUtils.textContent(title),
      id = 'license-' + index
    const text = pre.map((p) => escape(DomUtils.textContent(p))).join('\n')
    // Keep an offscreen notice as tall as its hard line breaks until
    // Chromium has measured its wrapped lines. A trailing newline does
    // not produce an extra line box in a preformatted block.
    const lines = text.split('\n').length - Number(text.endsWith('\n'))
    return (
      '<div class="product"><span class="title">' +
      escape(name) +
      '</span>' +
      (home ? '<span class="homepage">' + link(home.attribs.href, 'homepage') + '</span>' : '') +
      disclosure(id, 'license for ' + name) +
      '<div class="license" id="' +
      id +
      '"><pre style="--lines:' +
      lines +
      '">' +
      text +
      '</pre></div></div>'
    )
  })
  const toolbar =
    '<span class="page-title">Credits</span><a id="print-link" href="#">Print</a>' +
    disclosure('list', 'all licenses', true) +
    '<div class="open-sourced">Chromium software is made available as source code ' +
    link('https://source.chromium.org/chromium', 'here') +
    '.</div>'
  // Show All otherwise forces layout of more than five megabytes of
  // license text before the first notice can paint. Printing stays eager.
  const css =
    'body{font-family:system-ui,sans-serif;}' +
    theme +
    '@media screen{.license pre{content-visibility:auto;contain-intrinsic-block-size:auto calc(var(--lines)*1lh)}}'
  await writeFile(
    'dist/credits.html',
    document(
      'Credits',
      css,
      toolbar + '<div id="list" style="clear:both;overflow:auto;">' + cards.join('\n') + '</div>',
    ),
  )
  // The Arc-specific acknowledgements use a simple heading and preformatted
  // block per package. Keep our complete notices available in plain text too.
  const blocks = entries.map((entry) => {
    const [title, ...lines] = entry.split('\n')
    return '<h2>' + escape(title) + '</h2><pre>' + escape(lines.join('\n')) + '</pre>'
  })
  await writeFile(
    'dist/acknowledgements.html',
    document(
      'Acknowledgements',
      'pre{white-space:pre-wrap;overflow-wrap:anywhere}',
      '<h1>Acknowledgements</h1><p>Arc Rebuilt uses the following third-party software and materials.</p>' +
        blocks.join('\n'),
    ),
  )
}
