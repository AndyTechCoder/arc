import { askApplicationSync } from '../browserQuestions'
import { focusedHost } from '../desktopFrame'
import { Menu, type MenuItemConstructorOptions } from 'electron'

// Only a deliberate action in the native menu can enable this for the
// running browser. No persisted setting or renderer command can enable it.
let permitted = false
export function allowJavaScript() {
  return permitted
}

export function javascriptMenuItem(): MenuItemConstructorOptions {
  return {
    id: 'allowAppleEvents',
    label: 'Allow JavaScript from Apple Events',
    type: 'checkbox',
    checked: permitted,
    click: (item) => {
      const win = focusedHost()
      item.checked = permitted
      if (permitted) permitted = false
      else if (win)
        permitted =
          askApplicationSync(win, {
            type: 'warning',
            message: 'Allow JavaScript from Apple Events?',
            detail:
              'Apps with permission to control Arc Rebuilt could read and change website content and use your signed-in accounts. Only enable this for scripts you trust. This permission ends when you quit.',
            buttons: ['Cancel', 'Allow Until Quit'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          }) === 1
      const current = Menu.getApplicationMenu()?.getMenuItemById('allowAppleEvents')
      if (current) current.checked = permitted
    },
  }
}
