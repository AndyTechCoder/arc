// Point size and weight select the system drawing. The last two values
// are the ink box in logical points, independent of AppKit's side bearings.
export const systemSymbols = {
  settingsGeneral: ['gearshape', 17, 'regular', 19, 19],
  settingsProfiles: ['person', 17, 'regular', 15.5, 16.5],
  settingsLinks: ['macwindow.on.rectangle', 17, 'regular', 22.5, 18.5],
  settingsShortcuts: ['keyboard', 17, 'regular', 22.5, 14.5],
  settingsAdvanced: ['slider.horizontal.3', 17, 'regular', 18, 15.5],
  jumpUp: ['arrow.up', 13, 'semibold', 10, 12],
  jumpDown: ['arrow.down', 13, 'semibold', 10, 12],
  previewSearch: ['magnifyingglass', 12, 'regular', 11.5, 11.5],
  librarySearch: ['magnifyingglass', 15, 'regular', 15, 14.5],
  libraryFilter: ['line.3.horizontal.decrease.circle', 15, 'regular', 15, 15],
  libraryBack: ['arrow.left', 16, 'medium', 14.5, 12],
  libraryGift: ['gift', 16, 'medium', 15.5, 16.5],
  libraryRestore: ['arrow.uturn.backward', 14, 'medium', 14, 12],
  libraryTrash: ['trash', 14, 'medium', 12.5, 14.5],
  libraryMore: ['ellipsis', 14, 'medium', 13.5, 3],
  emptyDownloads: ['arrow.down.circle', 48, 'regular', 48, 48],
  brush: ['paintbrush.pointed.fill', 14, 'medium', 14, 14],
  shareTab: ['rectangle.inset.filled.and.person.filled', 12.5, 'semibold', 17.5, 11.5],
} as const
export type SystemSymbolName = keyof typeof systemSymbols
export type SystemMasks = Partial<Record<SystemSymbolName, string>>
