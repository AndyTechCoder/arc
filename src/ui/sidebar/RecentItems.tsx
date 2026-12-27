import { useEffect, useState } from 'react'
import { FileText, Folder } from 'lucide-react'
import type { FolderItem } from '../../shared/downloads'
import { get, notifyError, request, toast } from '../store'

export function useRecentItems(profileId: string, active: boolean, screenshots: string) {
  const [state, set] = useState<{ profileId: string; files: FolderItem[] }>()
  const enabled = active && ['browser', 'blank'].includes(get().options.mode)
  useEffect(() => {
    if (!enabled) {
      set(undefined)
      return
    }
    let latest = 0
    let blocked = false
    function load() {
      const version = ++latest
      void request('recentFolder', { op: 'watch', profileId })
        .then((result) => {
          if (latest !== version) return
          set({ profileId, files: result.files })
          if (result.blocked && !blocked) toast('Could not read your Downloads folder')
          blocked = !!result.blocked
        })
        .catch(notifyError)
    }
    const stop = window.arc.on('recentFolderChanged', (id) => {
      if (id === profileId) load()
    })
    const stopMedia = window.arc.on('libraryMediaChanged', load)
    load()
    return () => {
      ++latest
      stop()
      stopMedia()
      void request('recentFolder', { op: 'leave', profileId })
    }
  }, [enabled, profileId, screenshots])
  return state?.profileId === profileId ? state.files : []
}

export function RecentIcon({ file, profileId }: { file: FolderItem; profileId: string }) {
  const [image, setImage] = useState<string>()
  useEffect(() => {
    let current = true
    void request('recentFolder', { op: 'icon', id: file.id, profileId })
      .then((result) => {
        if (current) setImage(result.icon)
      })
      .catch(() => {
        /* The entry may have gone away while the icon loaded. */
      })
    return () => {
      current = false
    }
  }, [file.id, profileId])
  if (image) return <img alt="" src={image} draggable={false} />
  return file.directory ? <Folder size={24} /> : <FileText size={21} />
}
