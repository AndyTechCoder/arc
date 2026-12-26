import { strToU8, zipSync, type Zippable } from 'fflate'
import assets from 'arc:easel-export'
import type { Easel } from '../../../shared/types'
import { portableBoard } from '../../../shared/easelExport'
import { boardPage } from './board'
import { boardRoot, gallery } from './html'

export interface BoardInput {
  doc: Easel
  icon: string
  images: [string, Uint8Array][]
}
export type PublishRequest = { boards: BoardInput[]; single: boolean }

const bytes = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
function encoded(data: Uint8Array) {
  // Align chunks on triplets so only the end can contain padding.
  let value = ''
  for (let i = 0; i < data.length; i += 24576)
    value += btoa(String.fromCharCode(...data.subarray(i, i + 24576)))
  return value
}
function bundle({ boards, single }: PublishRequest) {
  const files: Zippable = {}
  const fonts = assets.fonts
    .map((font) => {
      const location = single ? 'data:font/woff2;base64,' + font.data : '../' + font.file
      if (!single) files[font.file] = [bytes(font.data), { level: 0 }]
      return (
        '@font-face{font-display:swap;font-family:"' +
        font.family +
        '";font-weight:' +
        font.weight +
        ';src:url("' +
        location +
        '") format("woff2")}'
      )
    })
    .join('\n')
  for (const [index, { doc, icon, images }] of boards.entries()) {
    const root = boardRoot(index)
    const refs = new Map<string, string>()
    const inline: Record<string, string> = {}
    for (const [ref, picture] of images) {
      const path = 'images/' + (refs.size + 1) + '.png'
      refs.set(ref, path)
      if (single) inline[path] = encoded(picture)
      else files[root + path] = [picture, { level: 0 }]
    }
    const html = strToU8(boardPage(doc, icon, fonts, refs, single ? inline : undefined))
    if (single) return html
    files[root + 'index.html'] = html
    files[root + 'easel.json'] = strToU8(JSON.stringify(portableBoard(doc, refs), null, 2))
  }
  files['index.html'] = strToU8(
    gallery(
      boards.map((b) => b.doc),
      new Date(),
    ),
  )
  files['FONT-LICENSES.txt'] = strToU8(assets.licenses)
  files['README.md'] = strToU8(
    [
      '# My Easels',
      '',
      'Unzip the entire collection and open index.html to browse your boards offline.',
      'Each board includes an editable easel.json, its local images and an index.html viewer.',
      'Opening a website or playing a video inside a board uses your internet connection.',
      'Use Help → Import Easels in Arc Rebuilt to edit these boards again.',
      '',
      'The fonts in this archive are distributed under the licenses in FONT-LICENSES.txt.',
    ].join('\n'),
  )
  return zipSync(files, { level: 4 })
}

self.onmessage = ({ data }: MessageEvent<PublishRequest>) => {
  try {
    const file = bundle(data)
    self.postMessage({ file }, { transfer: [file.buffer] })
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : 'Could not create the Easels export.',
    })
  }
}
