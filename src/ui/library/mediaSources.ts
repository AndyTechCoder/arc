import { useEffect, useState } from 'react'
import {
  mediaSources,
  sourceNames,
  type MediaRequest,
  type LibraryMedia,
  type LocalMedia,
} from '../../shared/libraryMedia'
import { get, notifyError, request } from '../store'

export function libraryAction(action: MediaRequest) {
  return request('libraryMedia', action).catch(notifyError)
}
export async function sourceMenu() {
  if (!['browser', 'blank'].includes(get().options.mode)) return
  const state = await request('libraryMedia', { op: 'read' })
  const result = await request('menu', {
    items: [
      { label: 'Show media from:', disabled: true },
      ...sourceNames
        .filter((s) => s !== 'screenshots' || get().platform === 'darwin')
        .map((source) => ({
          id: source,
          label: mediaSources[source],
          checked: state.sources.includes(source),
        })),
      {},
      ...(state.hidden ? [{ id: 'resetHidden', label: 'Show Hidden Media' }] : []),
      { id: state.enabled ? 'stop' : 'show', label: state.enabled ? 'Hide Media' : 'Show Media' },
    ],
  })
  if (result === 'stop' || result === 'show' || result === 'resetHidden')
    await libraryAction({ op: result })
  const source = sourceNames.find((s) => s === result)
  if (source) await libraryAction({ op: 'toggle', source })
}
export function useComputerMedia(active = true) {
  const [media, set] = useState<LibraryMedia>()
  useEffect(() => {
    if (!active || !['browser', 'blank'].includes(get().options.mode)) return
    let version = 0
    function read() {
      const latest = ++version
      void request('libraryMedia', { op: 'read' })
        .then((data) => {
          if (latest === version) set(data)
        })
        .catch(notifyError)
    }
    const stop = window.arc.on('libraryMediaChanged', read)
    read()
    return () => {
      version++
      stop()
    }
  }, [active])
  return media
}
export async function localMenu(item: LocalMedia) {
  const mac = get().platform === 'darwin'
  const result = await request('menu', {
    items: [
      { id: 'open', label: 'Open' },
      { id: 'copy', label: mac ? 'Copy' : 'Copy File Path' },
      { id: 'showInFolder', label: mac ? 'Show in Finder' : 'Show in Folder' },
      {},
      { id: 'hide', label: 'Hide from Arc' },
      { id: 'trash', label: 'Move to Trash' },
    ],
  })
  if (
    result === 'open' ||
    result === 'showInFolder' ||
    result === 'copy' ||
    result === 'hide' ||
    result === 'trash'
  )
    await libraryAction({ op: result, id: item.id })
}
