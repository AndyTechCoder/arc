import { useEffect, useRef, useState } from 'react'
import { request } from './store'
import type { CookieControls, GraphicsControls } from '../shared/bridge'

interface LaunchSetting<T> {
  value(state: T): boolean
  request(choice?: boolean): Promise<T>
  observe(watch: (state: T) => void): () => void
}

const cookies: LaunchSetting<CookieControls> = {
  value: (state) => state.blocked,
  request: (choice) => request('cookieControls', choice),
  observe: (watch) => window.arc.on('cookieControlsChanged', watch),
}

const graphics: LaunchSetting<GraphicsControls> = {
  value: (state) => state.enabled,
  request: (choice) => request('graphicsControls', choice),
  observe: (watch) => window.arc.on('graphicsControlsChanged', watch),
}

export function useCookieControls() {
  return useLaunchSetting(cookies)
}
export function useGraphicsControls() {
  return useLaunchSetting(graphics)
}

function useLaunchSetting<T extends { managed: boolean }>(setting: LaunchSetting<T>) {
  const [state, set] = useState<T>()
  const [error, fail] = useState('')
  const [pending, choose] = useState<boolean>()
  const saving = pending !== undefined
  const revision = useRef(0)
  useEffect(() => {
    const initial = ++revision.current
    const stop = setting.observe((value) => {
      ++revision.current
      fail('')
      set(value)
    })
    void setting.request().then(
      (value) => {
        if (revision.current === initial) set(value)
      },
      () => {
        if (revision.current === initial) fail('Couldn’t read this setting.')
      },
    )
    return () => {
      ++revision.current
      stop()
    }
  }, [setting])
  async function change(next: boolean) {
    if (!state || state.managed || saving || setting.value(state) === next) return
    choose(next)
    const start = revision.current
    try {
      const value = await setting.request(next)
      // A newer change in another window must win over the reply.
      if (start === revision.current) {
        set(value)
        fail('')
      }
    } catch {
      if (start === revision.current) fail('Couldn’t save this setting. Try again.')
    } finally {
      choose(undefined)
    }
  }
  return { state, error, saving, change, pending }
}
