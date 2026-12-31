import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import type { PageCaption } from './pageLabels'

type EditAction = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle' | 'selectAll'

export function editItems(
  page: WebContents,
  flags: ContextMenuParams['editFlags'],
  caption: (label: PageCaption) => string,
  current = () => !page.isDestroyed(),
): MenuItemConstructorOptions[] {
  const row = (name: PageCaption, enabled: boolean, action: EditAction) => ({
    label: caption(name),
    enabled,
    click: () => {
      if (current()) page[action]()
    },
  })
  return [
    row('Undo', flags.canUndo, 'undo'),
    row('Redo', flags.canRedo, 'redo'),
    { type: 'separator' },
    row('Cut', flags.canCut, 'cut'),
    row('Copy', flags.canCopy, 'copy'),
    row('Paste', flags.canPaste, 'paste'),
    row('Paste and Match Style', flags.canPaste, 'pasteAndMatchStyle'),
    row('Select All', flags.canSelectAll, 'selectAll'),
  ]
}
