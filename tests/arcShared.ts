// Synthetic Codable shapes from SidebarSharedObjectData. Nothing in
// this record needs an account, a share token or a connection to Arc.
export const embeddedTab = (id: string, savedURL: string) => ({
  id,
  data: {
    tab: {
      _0: { savedURL, savedTitle: id, referrerID: 'local-only', savedFaviconPNGData: 'private-art' },
    },
  },
})

export function sharedObject(sidebarData: unknown, slug: string, title?: string) {
  return {
    title,
    data: {
      sharedObject: {
        _0: {
          id: { value: 'remote-share-id' },
          author: 'Remote Author',
          slug,
          sidebarData,
        },
      },
    },
  }
}
export function localShare() {
  const link = embeddedTab('second', 'https://two.example/visit')
  return sharedObject(
    {
      space: {
        _0: {
          space: {
            id: 'foreign',
            title: 'Field Guide',
            profile: { custom: { directory: 'Profile 99' } },
            customInfo: {
              windowTheme: {
                windowAppearance: 'light',
                basicColor: { color: { red: 1, green: 0, blue: 0.2 } },
              },
              iconType: { emoji_v2: { _0: '🪲' } },
            },
            newContainerIDs: [{ pinned: {} }, 'pins', { unpinned: { _0: { shared: {} } } }, 'today'],
          },
          items: [
            { id: 'pins', childrenIds: ['folder'] },
            { id: 'folder', title: 'Observations', data: { list: { _0: {} } }, childrenIds: ['pair'] },
            {
              id: 'pair',
              title: 'Map and photos',
              childrenIds: ['first', 'second'],
              data: {
                splitView: {
                  _0: {
                    focusItemID: 'second',
                    layoutOrientation: { vertical: {} },
                    itemWidthFactors: ['second', 0.68, 'first', 0.32],
                  },
                },
              },
            },
            link,
            embeddedTab('first', 'https://one.example/path?keep=yes'),
            { id: 'today', childrenIds: ['third'] },
            embeddedTab('third', 'https://three.example/'),
            embeddedTab('not-in-snapshot', 'https://ignored.example/'),
          ],
        },
      },
    },
    'space',
    'Trip notes',
  )
}
