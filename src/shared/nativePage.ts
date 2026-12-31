export type PageKey = { id: number; token: string }
export type PageState = {
  url: string
  title: string
  back: boolean
  forward: boolean
  muted: boolean
  zoom: number
  loading: boolean
  ready: boolean
}
export type PageLocation = Electron.Rectangle & {
  visible: boolean
  covered: boolean
  underneath: boolean
  sidebarOverPeek?: boolean
  findOverlay?: boolean
  blank: boolean
  chrome: boolean
  radius: number
  inset: number
  flatTop: boolean
  remaining?: { left: number; top: number; bottom: number }
}
export type PageRequest = PageKey &
  (
    | {
        op:
          | 'mount'
          | 'dispose'
          | 'focus'
          | 'chrome'
          | 'reload'
          | 'stop'
          | 'back'
          | 'forward'
          | 'resetPinch'
          | 'present'
          | 'still'
      }
    | { op: 'underlay'; frame: string; saver: boolean }
    | { op: 'zoom'; value: number }
    | { op: 'move'; value: PageLocation }
    | { op: 'load' | 'style' | 'clearStyle'; value: string }
    | { op: 'boostStyle' | 'boostScript'; value: string; origin: string }
    | { op: 'evaluate'; value: string; gesture?: boolean }
    | { op: 'send'; channel: string; value: unknown[] }
    | { op: 'stopFind'; value: 'clearSelection' | 'keepSelection' | 'activateSelection' }
    | { op: 'historyButton'; value: 'back' | 'forward' }
    | { op: 'input'; value: Electron.MouseInputEvent | Electron.MouseWheelInputEvent }
  )
export type PageUpdate = PageKey & {
  name: string
  data: Record<string, unknown>
  state?: PageState
}
export type PageFind = PageKey & { text: string; options?: Electron.FindInPageOptions }
