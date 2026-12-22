import { strToU8, zipSync, type Zippable } from 'fflate'
import type { Easel } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { request, toast } from '../store'
import { elements } from '../../shared/easel'
import { portableBoard, references } from '../../shared/easelExport'
import { easelPNG } from './easelDocument'
import { richLinks } from './richText'

function text(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function bounds(doc: Easel) {
  const list = elements(doc)
  const left = list.length ? Math.min(...list.map((o) => o.x)) - 48 : 0
  const top = list.length ? Math.min(...list.map((o) => o.y)) - 48 : 0
  const width = Math.max(720, ...list.map((o) => o.x + o.width - left + 48))
  const height = Math.max(480, ...list.map((o) => o.y + o.height - top + 48))
  return { top, left, width, height }
}

export function webpage(doc: Easel, image: string) {
  const { width, height, top, left } = bounds(doc)
  const name = text(doc.title || 'Untitled Easel')
  const links = doc.objects
    .flatMap((o) =>
      o.formats
        ? richLinks(o).map((l) => ({ ...l, href: l.url }))
        : [
            {
              x: o.x,
              y: o.y,
              width: o.width,
              height: o.height,
              text: o.text || o.source?.title,
              href: o.kind === 'link' ? o.href : o.source?.url,
            },
          ],
    )
    .map((o) => {
      const href = o.href
      if (!href || !webURL(href)) return ''
      const label = text(o.text || href)
      const x = (100 * (o.x - left)) / width,
        y = (100 * (o.y - top)) / height
      return (
        '<a title="' +
        label +
        '" aria-label="' +
        label +
        '" target="_blank" rel="noopener noreferrer" href="' +
        text(href) +
        '" style="left:' +
        x +
        '%;top:' +
        y +
        '%;width:' +
        (o.width * 100) / width +
        '%;height:' +
        (o.height * 100) / height +
        '%"></a>'
      )
    })
    .join('')
  return (
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    name +
    '</title>' +
    '<style>body{background:#f8f8f8;margin:0;color:#202025;font:14px system-ui}nav{position:fixed;left:16px;bottom:16px;z-index:2;padding:12px 16px;border-radius:12px;background:#fff;box-shadow:0 2px 16px #0002}button{background:#f1f1f1;border:none;border-radius:6px;margin-left:6px;padding:6px 12px}main{min-height:100vh;display:grid;justify-content:safe center;align-items:safe center}article{position:relative}img{display:block;width:100%}a{position:absolute;border-radius:12px}a:hover,a:focus{outline:3px solid #385eef}</style>' +
    '<nav>' +
    name +
    ' <button id="out" aria-label="Zoom out">−</button><button id="fit">Fit</button><button id="in" aria-label="Zoom in">+</button></nav>' +
    '<main><article id="canvas"><img alt="' +
    name +
    '" src="' +
    image +
    '">' +
    links +
    '</article></main>' +
    '<script>const board=document.querySelector("article");let scale=1;function zoom(n){scale=Math.max(.1,Math.min(8,n));board.style.width=' +
    width +
    '*scale+"px"}function fit(){zoom(Math.min(innerWidth/' +
    width +
    ',innerHeight/' +
    height +
    '))}document.getElementById("in").onclick=()=>zoom(scale*1.2);document.getElementById("out").onclick=()=>zoom(scale/1.2);document.getElementById("fit").onclick=fit;fit()</script></html>'
  )
}

export async function exportCollection(items: Easel[]) {
  if (!items.length) return
  const data: Zippable = {}
  const entries: string[] = []
  let missing = 0
  for (const [index, doc] of items.entries()) {
    const image = await easelPNG(doc)
    const key = 'Easel-' + (index + 1) + '/'
    data[key + 'index.html'] = strToU8(webpage(doc, image))
    const refs = new Map<string, string>()
    for (const ref of references(doc)) {
      const bytes = await request('easelPicture', { doc: doc.id, ref })
      if (!bytes) {
        missing++
        continue
      }
      const file = 'images/' + (refs.size + 1) + '.png'
      data[key + file] = [bytes, { level: 0 }]
      refs.set(ref, file)
    }
    data[key + 'easel.json'] = strToU8(JSON.stringify(portableBoard(doc, refs), null, 2))
    const picture = await easelPNG(doc, 408)
    entries.push(
      '<a href="' +
        key +
        'index.html"><img alt="" src="' +
        picture +
        '"><strong>' +
        text(doc.title || 'Untitled Easel') +
        '</strong></a>',
    )
  }
  data['index.html'] = strToU8(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Easels</title><style>body{background:#f7f7fa;margin:5vw;color:#171721;font:16px system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px}a{color:inherit;text-decoration:none;padding:8px;border-radius:14px;background:white;box-shadow:0 1px 5px #0002;max-width:450px}img{aspect-ratio:1.45;width:100%;object-fit:contain;border-radius:8px}strong{display:block;padding:12px}</style><h1>Easels</h1><main>' +
      entries.join('') +
      '</main></html>',
  )
  const saved = await request('saveFile', { name: 'Easels.zip', data: zipSync(data, { level: 4 }) })
  if (saved)
    toast(
      missing
        ? 'Easels exported · ' + missing + ' missing ' + (missing === 1 ? 'picture' : 'pictures')
        : 'Easels exported',
    )
}
