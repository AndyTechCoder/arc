import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Resvg } from '@resvg/resvg-js'
import { otherId, projectId, routing } from './arcRoutes'
import { allSwitches } from './arcPreferences'
import { createHistoryFile, garden, chromiumTime, base } from './chromiumHistory'

// Synthetic files, with no dependency on a local browser or personal data.
export const arcAddon = 'abcdefghijklmnopabcdefghijklmnop'
export const business = { custom: { _0: { directoryBasename: 'Profile 2', machineID: 'unused' } } }
export const original = { default: true }
export const third = 'BAB2FDEA-A805-420F-AA0B-825CC9ABED42'
export const url = 'https://journal.example/'
const sec = base / 1000 - 978307200
export const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const tone = (red: number, green: number, blue: number) => ({ red, green, blue, alpha: 1 })
const fill = (a: number[][]) => ({
  style: {
    color: {
      _0: {
        blendedGradient: {
          _0: {
            baseColors: a.map((c) => tone(c[0], c[1], c[2])),
            wheel: 'complimentary',
            modifiers: { intensityFactor: 0.72, noiseFactor: 0.21 },
          },
        },
      },
    },
  },
})
export const windowTheme = {
  background: {
    appearanceBased: {
      _0: {
        light: fill([
          [0.97, 0.64, 0.26],
          [0.41, 0.7, 0.87],
        ]),
        dark: fill([
          [0.05, 0.08, 0.28],
          [0.13, 0.37, 0.31],
        ]),
      },
    },
  },
}
const group = (childrenIds: string[]) => ({ childrenIds })
const tab = (v: string, name = '') => ({
  title: name || undefined,
  data: { tab: { savedURL: url + v, savedTitle: 'Journal ' + v, timeLastActiveAt: sec } },
})
export function writeArcFolder(root: string, extra = 0) {
  function write(name: string, value: unknown) {
    const path = join(root, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, Buffer.isBuffer(value) ? value : JSON.stringify(value))
  }
  write('User Data/Local State', {
    profile: { info_cache: { Default: { name: 'Home' }, 'Profile 2': { name: 'Studio' } } },
  })
  write('User Data/Profile 2/Preferences', {
    browser: { enable_spellchecking: false },
    settings: { a11y: { focus_highlight: true, caretbrowsing: { enabled: true, show_dialog: false } } },
    intl: { selected_languages: 'de-CH,fr-CA,it', accept_languages: 'es,de-CH,fr-CA,it' },
    translate_recent_target: 'de',
    translate_blocked_languages: ['de', 'it'],
    translate_site_blocklist_with_time: { 'studio.example': '13370000000000000' },
    translate_allowlists: { fr: 'de' },
    performance_tuning: {
      tab_discarding: { exceptions_with_time: { 'mail.studio.example': '13370000000000000' } },
    },
    webkit: {
      webprefs: {
        default_font_size: 18,
        default_fixed_font_size: 14,
        minimum_font_size: 10,
        fonts: { standard: { Zyyy: 'Georgia' }, fixed: { Zyyy: 'Menlo' } },
      },
    },
    profile: {
      name: 'Studio',
      default_content_setting_values: { automatic_downloads: 2, usb_guard: 2, hid_guard: 1 },
      content_settings: {
        exceptions: {
          javascript: {
            'https://[*.]studio.example,*': { setting: 2 },
            'https://[*.]approved.example,*': { setting: 1 },
          },
          images: { 'https://[*.]studio.example:*,*': { setting: 2 } },
          loopback_network: { 'https://work.example:443,*': { setting: 2 } },
          local_network: { 'https://work.example:443,*': { setting: 1 } },
          sensors: { 'https://work.example:443,*': { setting: 2 } },
          local_fonts: { 'https://work.example:443,*': { setting: 2 } },
          automatic_downloads: {
            'https://work.example:443,*': { setting: 2 },
            'https://nevergrant.example:443,*': { setting: 1 },
          },
          notifications: {
            'https://work.example:443,*': { setting: 2 },
            'https://nevergrant.example:443,*': { setting: 1 },
          },
        },
      },
    },
    partition: {
      default_zoom_level: { x: Math.log(0.9) / Math.log(1.2) },
      per_host_zoom_levels: { x: { 'work.example': { zoom_level: 1 } } },
    },
    https_first_balanced_mode_enabled: true,
    https_first_mode_incognito_enabled: true,
    download: { prompt_for_download: true },
    plugins: { always_open_pdf_externally: true },
    enable_do_not_track: true,
    enable_a_ping: false,
    enable_referrers: false,
    universal_optout: { enabled: true, eligible: false },
    message_center: { disabled_extension_ids: [arcAddon, arcAddon, 'c'.repeat(32), 'unknown', 12] },
    extensions: {
      pinned_extensions: [arcAddon],
      pinned_by_default: true,
      commands: {
        'mac:Command+Shift+9': { command_name: '_execute_action', extension: arcAddon, global: false },
        'mac:Alt+Shift+K': { command_name: 'clip', extension: arcAddon, global: false },
        'mac:Command+Shift+6': { command_name: 'global', extension: arcAddon, global: true },
        'windows:Alt+K': { command_name: 'other', extension: arcAddon, global: false },
        'mac:Command+Q': { command_name: 'quit', extension: arcAddon, global: false },
        'mac:Command+Shift+7': { command_name: 'unlisted', extension: 'z'.repeat(32), global: false },
      },
    },
    default_search_provider_data: {
      template_url_data: { url: 'https://duckduckgo.com/?q={searchTerms}' },
    },
  })
  write('User Data/Profile 2/Secure Preferences', {
    extensions: {
      settings: {
        [arcAddon]: {
          location: 1,
          from_webstore: true,
          state: 1,
          open_side_panel_on_icon_click: true,
          manifest: { name: 'Design Clipper', version: '1.0', permissions: ['tabs', 'sidePanel'] },
        },
        ['b'.repeat(32)]: {
          location: 4,
          path: 'unused',
          state: 0,
          open_side_panel_on_icon_click: 'true',
          manifest: { name: 'Draft extension', version: '3.2' },
        },
        ['c'.repeat(32)]: { location: 5, manifest: { name: 'Browser component' } },
      },
    },
  })
  write('User Data/Default/Bookmarks', {
    roots: {
      bookmark_bar: {
        name: 'Bookmarks bar',
        children: [{ name: 'Field notes', url: 'https://notes.example/reading' }],
      },
    },
  })
  createHistoryFile(join(root, 'User Data/Default/History'), extra)
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  db.exec(
    'CREATE TABLE downloads(id INTEGER PRIMARY KEY,target_path TEXT,total_bytes INTEGER,start_time INTEGER,state INTEGER); CREATE TABLE downloads_url_chains(id INTEGER,chain_index INTEGER,url TEXT)',
  )
  db.prepare('INSERT INTO downloads VALUES(1,?,1300,?,1)').run(
    '/private/folder/Guide.pdf',
    chromiumTime(base),
  )
  db.prepare('INSERT INTO downloads_url_chains VALUES(1,0,?)').run(garden)
  db.close()
  const search = new DatabaseSync(join(root, 'User Data/Profile 2/Web Data'))
  search.exec('CREATE TABLE keywords(short_name TEXT,keyword TEXT,url TEXT,prepopulate_id INTEGER)')
  search
    .prepare('INSERT INTO keywords VALUES(?,?,?,0)')
    .run('Studio archive', 'work', 'https://work.example/search?q={searchTerms}')
  search.close()
  write('StorableProfiles.json', {
    profiles: [
      original,
      { name: 'Home', autoArchiveThreshold: 'sevenDays' },
      business,
      { name: 'Studio', archiveThreshold: { thirtyDays: {} } },
    ],
  })
  const container = {
    spaceIDs: [projectId, otherId, third],
    spaces: [
      otherId,
      {
        title: 'Client work',
        profile: business,
        customInfo: { iconType: { emoji_v2: '🌵' } },
        containerIDs: ['pinned', 'board', 'unpinned', 'recent'],
      },
      third,
      { title: 'Reading', profile: original, containerIDs: ['pinned', 'books'] },
      projectId,
      {
        title: 'Fieldwork',
        profile: original,
        customInfo: { windowTheme, iconType: { emoji_v2: '🍊' } },
        containerIDs: ['pinned', 'pin', 'unpinned', 'today'],
      },
    ],
    topAppsContainerIDs: [original, 'apps', business, 'work-apps'],
    items: {
      apps: group(['favorite']),
      'work-apps': group(['studio']),
      pin: group(['folder']),
      folder: { title: 'Collection', data: { list: {} }, childrenIds: ['inner'] },
      inner: { title: 'Ideas', data: { list: {} }, childrenIds: ['duo'] },
      duo: {
        title: 'Side by side',
        data: {
          splitView: {
            layoutOrientation: 'vertical',
            focusItemID: 'right',
            itemWidthFactors: ['left', 0.4, 'right', 0.6],
          },
        },
        childrenIds: ['left', 'right'],
      },
      left: tab('a'),
      right: tab('b'),
      favorite: tab('f', 'My Journal'),
      studio: tab('g', 'Work dashboard'),
      today: group(['child', 'parent']),
      child: { isUnread: true, referrerID: 'parent', ...tab('child') },
      parent: tab('parent'),
      board: group(['project']),
      project: tab('project', 'Campaign brief'),
      recent: group(['task']),
      task: tab('task'),
      books: group(['book']),
      book: tab('book'),
    },
  }
  write('StorableSidebar.json', { sidebar: { containers: [{ global: {} }, container] } })
  write('StorableWindows.json', {
    windows: [
      {
        focusedSpaceID: otherId,
        focusedItemID: 'task',
        sidebarWidth: 276,
        sidebarMode: 'anchored',
        expandedItems: ['folder', { expanded: {} }],
        spacesWithCollapsedPinnedSections: [third.toLowerCase()],
      },
    ],
  })
  write('StorableArchiveItems.json', {
    items: [
      {
        archivedAt: sec,
        reason: 'manual',
        source: { space: { id: projectId } },
        sidebarItem: tab('old'),
      },
      {
        archivedAt: sec + 20,
        reason: 'auto',
        source: { space: { id: otherId } },
        sidebarItem: tab('other'),
      },
      { archivedAt: sec + 80, reason: 'manual', source: 'littleArc', sidebarItem: tab('preview') },
    ],
  })
  write('StorableLinkRouting.json', routing())
  write('company.thebrowser.Browser.plist', allSwitches)
  write('StorableCommandBarAdditionalRanking.json', {
    version: 1,
    dataByProfile: [
      original,
      {
        queriesToSelectedArchetype: {
          field: {
            selectedAt: sec,
            archetype: { type: 'tab', associatedValues: { associatedValue0: { url: garden } } },
          },
        },
      },
    ],
  })
  write('StorableKeyBindings.json', {
    userOverrides: {
      toggleSidebar: {
        shortcut: { deviceIndependentModifierFlags: 0x140000, keyEquivalent: 'b' },
        priority: 'overrideWebView',
      },
    },
  })
  write('StorableBoostsData.json', {
    boosts: [
      {
        id: 'one',
        profile: original,
        hostPattern: 'journal.example',
        title: 'Reading mode',
        css: 'p{color:#109}',
        font: { family: 'Avenir' },
        hasJS: true,
        js: 'excluded',
      },
    ],
  })
  write('StorableCaptures.json', {
    items: [
      {
        imagePath: 'file:///Old%20Mac/Captures/one.png',
        title: 'First draft',
        dateCreated: sec,
        sourceURL: url,
        captureLayoutInfo: {
          webContentSize: [1280, 720],
          webContentOffset: [0, 441],
          frameRelativeToViewport: [
            [20, 80],
            [144, 144],
          ],
        },
      },
    ],
  })
  write('Captures/one.png', pixel)
  write('StorableDeveloperModeState.json', {
    enabledHosts: ['work.example', 'WORK.EXAMPLE', '*.example', 'host.invalid/path'],
    disabledDefaultHosts: ['localhost'],
  })
}

// Some versions keep a separate document folder. These records exercise
// both a readable local Note and a cloud document with only a sidebar link.
export function addDocumentFixture(root: string) {
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.inner.childrenIds.unshift('easel')
  items.easel = {
    title: 'Pinned moodboard',
    data: { easel: { easelID: 'sample-board', title: 'Moodboard' } },
  }
  items.pin.childrenIds.push('text', 'cloud')
  items.text = { title: 'Local draft', data: { arcDocument: { arcDocumentID: 'local-note' } } }
  items.cloud = { title: 'Travel notes', data: { arcDocument: { arcDocumentID: 'online' } } }
  items.right = { data: { easel: { easelID: 'sample-board', title: 'Moodboard' } } }
  items.board.childrenIds.push('otherEasel')
  items.otherEasel = { data: { easel: { easelID: 'sample-board', title: 'Moodboard' } } }
  writeFileSync(file, JSON.stringify(raw))
  mkdirSync(join(root, 'StorableARCDocuments'), { recursive: true })
  writeFileSync(
    join(root, 'StorableARCDocuments', 'local-note.json'),
    JSON.stringify({
      documentID: 'local-note',
      body: 'First line\nSecond line',
      title: 'Local draft',
      profile: original,
    }),
  )
  writeFileSync(
    join(root, 'StorableARCDocuments', 'online.json'),
    JSON.stringify({
      documentID: 'online',
      body: 'Private draft from another Profile',
      profile: business,
    }),
  )
}

export function multipleLayouts(root: string) {
  writeFileSync(
    join(root, 'StorableWindows.json'),
    JSON.stringify({
      focusedWindowID: 'main',
      windows: [
        { id: 'private', focusedSpaceID: projectId, sidebarWidth: 333, isIncognito: true },
        { id: 'little', focusedSpaceID: otherId, windowContents: { little: { profile: original } } },
        {
          id: 'second',
          focusedSpaceID: projectId,
          focusedContentID: { sidebar: { _0: { itemID: 'parent' } } },
          sidebarWidth: 310,
          expandedItems: [],
          spacesWithCollapsedPinnedSections: [third],
        },
        {
          id: 'main',
          focusedSpaceID: projectId,
          focusedContentID: { webContent: { sidebar: { _0: 'child' } } },
          sidebarWidth: 235,
          expandedItems: ['folder', { expanded: {} }, 'inner', { peeked: { _0: ['duo'] } }],
          lastActiveTabsPerSpace: [otherId, 'task'],
        },
      ],
    }),
  )
}

export function contentLayouts(root: string, pageURL?: string) {
  const write = (file: string, value: unknown) => writeFileSync(join(root, file), JSON.stringify(value))
  const standard = { standard: { sidebarContext: { global: {} } } }
  const front = {
    windowID: 'front',
    stayOnTop: true,
    style: standard,
    focusedSpaceID: projectId,
    sidebarWidth: 246,
    sidebarMode: 'noChrome',
    expandedItems: ['folder', 'inner'],
    contents: {
      windowContents: ['first', { id: 'first' }, 'last', { id: 'last' }],
      splitViewState: { windowContentIDs: ['first', 'last'], focusedContentID: { rawValue: 'last' } },
      windowContentSidebarItemMap: {
        keysToValues: ['first', 'child', { id: 'last' }, { sidebarItemID: 'parent' }],
      },
    },
  }
  write('StorableWindows.json', {
    focusedWindowID: 'front',
    sidebarViewPreferences: { sidebarWidth: 315, sidebarMode: 'anchored' },
    windows: [
      { ...front, windowID: 'private', style: { incognito: {} } },
      { ...front, windowID: 'little', style: { littleArc: {} } },
      { ...front, windowID: 'floating', style: { peek: {} } },
      { ...front, windowID: 'sandbox', style: { standard: { sidebarContext: { private: {} } } } },
      { windowID: 'back', style: standard, lastFocusedSpaceID: projectId, stayOnTop: false },
      front,
    ],
  })
  const link = (itemId: string, windowID = 'back', profile: object = original) => ({
    itemId,
    browser: { windowID, contextID: { profile } },
  })
  write('StorableSessionRestorationData.json', {
    mapping: {
      keysToValues: [
        link('child'),
        11,
        link('parent', 'front'),
        12,
        link('book', 'private'),
        13,
        link('left', 'back', business),
        14,
      ],
    },
  })
  if (pageURL) {
    const raw = JSON.parse(readFileSync(join(root, 'StorableSidebar.json'), 'utf8'))
    const { items, spaces } = raw.sidebar.containers[1]
    const space = spaces[spaces.indexOf(projectId) + 1]
    const todayFor = (id: string) => ({
      unpinned: { _0: { desktop: { machineID: 'local', windowID: { rawValue: id } } } },
    })
    space.newContainerIDs = [todayFor('back'), 'today', todayFor('front'), 'today2']
    items.today.childrenIds = ['child']
    items.today2 = group(['parent'])
    items.parent.data.tab.savedURL = pageURL
    items.child.data.tab.savedURL = pageURL + 'next'
    write('StorableSidebar.json', raw)
  }
}

export function addLocalAddressBook(root: string, legacy = false) {
  const path = join(root, 'User Data', 'Profile 2', 'Web Data')
  const db = new DatabaseSync(path)
  const table = legacy ? 'local_addresses_type_tokens' : 'address_type_tokens'
  try {
    db.exec(
      legacy
        ? "CREATE TABLE local_addresses(guid TEXT PRIMARY KEY);INSERT INTO local_addresses VALUES ('first'),('same'),('unknown');"
        : "CREATE TABLE addresses(guid TEXT PRIMARY KEY,record_type INTEGER);INSERT INTO addresses VALUES ('first',0),('same',0),('unknown',0),('account',1);",
    )
    db.exec('CREATE TABLE ' + table + '(guid TEXT,type INTEGER,value TEXT)')
    const token = db.prepare('INSERT INTO ' + table + ' VALUES (?,?,?)')
    for (const key of ['first', 'same']) {
      for (const [field, value] of [
        [7, 'Demo Contact'],
        [77, '10 Test Lane\nSuite A'],
        [9, 'address-042@example.test'],
        [33, 'Test City'],
        [35, '12345'],
        [50000, 'unexpected'],
      ] as const)
        token.run(key, field, value)
    }
    token.run('account', 7, 'Account only')
    token.run('unknown', 50000, 'unexpected')
  } finally {
    db.close()
  }
  return path
}

export function addLiveFixture(root: string, attributes: unknown = { rawValue: 3 }) {
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  items.board.childrenIds.push('prs')
  items.prs = {
    title: 'Code Review',
    data: {
      list: {
        automaticLiveFolderData: {
          dataSource: { github: {} },
          filter: {
            github: {
              _0: {
                attributes,
                hiddenRepositories: [
                  { owner: 'sample-org', name: 'archive', provider: 'github' },
                  { owner: 'local', name: 'maps', provider: { github: {} } },
                  { owner: 'sample-org', name: 'bitbucket-only', provider: 'bitbucket' },
                ],
              },
            },
          },
          hiddenItems: [
            {
              url: {
                _0: 'https://github.com/Sample-Org/Demo/pull/41/files?test=opaque-source-metadata',
              },
            },
            { url: { _0: 'https://github.com/sample-org/demo/pull/41' } },
            { placeholder: { _0: 'opaque-source-metadata' } },
            { url: { _0: 'https://example.com/hidden/opaque-source-metadata' } },
            { url: { _0: 'https://unknown@github.com/sample-org/demo/pull/44' } },
          ],
          github: {
            unknown: 'opaque-source-metadata',
            hiddenRepositories: [
              'sample-org/legacy',
              'Sample-Org/Legacy',
              { owner: { login: 'other' }, name: 'board' },
              { _0: { nameWithOwner: 'local/maps' } },
              'https://example.org/opaque-source-metadata',
              '../wrong',
              'owner/bad repo',
              { login: 'opaque-source-metadata' },
            ],
          },
        },
      },
    },
    childrenIds: ['pull'],
  }
  items.pull = {
    title: 'Original',
    data: {
      tab: { savedURL: 'https://github.com/sample-org/demo/pull/42', savedTitle: 'Original patch' },
    },
  }
  writeFileSync(file, JSON.stringify(raw))
}

export function addOlderDownloads(root: string, count = 1400) {
  const db = new DatabaseSync(join(root, 'User Data/Default/History'))
  try {
    db.exec('BEGIN')
    const row = db.prepare('INSERT INTO downloads VALUES(?,?,1300,?,1)')
    const link = db.prepare('INSERT INTO downloads_url_chains VALUES(?,0,?)')
    for (let i = 1; i <= count; i++) {
      row.run(
        i + 1,
        '/private/fixture/Study ' + i + '.pdf',
        chromiumTime(base - 1000 * Math.ceil(i / 10)),
      )
      link.run(i + 1, 'https://downloads.example.test/study/' + i)
    }
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

export function addBookmarkManagerPages(root: string) {
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const page = (id: string, title: string) => ({
    title,
    data: { tab: { savedURL: 'chrome://bookmarks/?id=' + id, savedTitle: 'Bookmarks' } },
  })
  items.pin.childrenIds.push('trip')
  items.trip = page('7618', 'Trip bookmarks')
  items.board.childrenIds.push('workLinks')
  items.workLinks = page('7618', 'Studio bookmarks')
  items.right = page('8391', 'Saved hotels')
  items.today.childrenIds.push('unmatched')
  items.unmatched = page('4', 'Missing folder')
  writeFileSync(sidebar, JSON.stringify(raw))

  const file = join(root, 'StorableArchiveItems.json')
  const archive = JSON.parse(readFileSync(file, 'utf8'))
  archive.items[0].sidebarItem = page('7618', 'Archived trip')
  archive.items[1].sidebarItem = page('7618', 'Archived studio')
  archive.items[2].sidebarItem = page('7618', 'Unassigned')
  writeFileSync(file, JSON.stringify(archive))
}

export function addBrowserPages(root: string) {
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const page = (savedURL: string, title?: string) => ({
    title: title ?? savedURL,
    data: { tab: { savedURL, savedTitle: 'Private sample' } },
  })
  items.pin.childrenIds.push('site', 'query', 'version', 'credits')
  items.site = page(
    'chrome://settings/content/siteDetails?site=https%3A%2F%2Fjournal.test%3A8443',
    'Journal permissions',
  )
  items.query = page('arc://history/grouped?q=Private+sample', 'Private sample')
  items.version = page('chrome://version/')
  items.credits = page('arc://credits', 'Licenses')
  items.right = page('chrome://password-manager/passwords')
  items.board.childrenIds.push('shelf')
  items.shelf = page('chrome://bookmarks/?q=Private+sample')
  writeFileSync(sidebar, JSON.stringify(raw))

  const file = join(root, 'StorableArchiveItems.json')
  const archive = JSON.parse(readFileSync(file, 'utf8'))
  archive.items[0].sidebarItem = page('arc://settings/content/siteDetails?site=https://journal.test')
  archive.items[1].sidebarItem = page('chrome://settings/?search=Private+sample', 'Private sample')
  writeFileSync(file, JSON.stringify(archive))
}

export function addLocalFileLinks(root: string) {
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const local = (url: string) => ({ title: url, data: { tab: { savedURL: url, savedTitle: url } } })
  items.right = local('file:///Users/Sensitive%20Directory/Design%20brief.PDF#page=3')
  items.pin.childrenIds.push(
    'text',
    'settings',
    'visits',
    'plugins',
    'ignored',
    'unsupported',
    'script',
    'remote',
    'encoded',
    'hidden',
  )
  items.text = local('file:///Users/Sensitive%20Directory/Study%20%231%20caf%C3%A9.txt')
  const link = (url: string) => ({ data: { tab: { savedURL: url } } })
  items.settings = link('chrome://settings/privacy')
  items.visits = link('arc://history/')
  items.plugins = link('chrome://extensions/shortcuts')
  items.ignored = link('arc://share/#unsafe')
  items.unsupported = link('arc://settings/content/siteDetails?site=https://example.com/unsafe')
  items.script = link('javascript:alert(1)')
  items.remote = local('file://remote/mounted-network.pdf')
  items.encoded = local('file:///Users/another%2Ffile.pdf')
  items.hidden = local('file:///Users/.hidden.txt')
  writeFileSync(sidebar, JSON.stringify(raw))
}

// The official export has no Profile identifiers or Space colors.
export const arcMarkdown = `# Atlas

## Favorites
- https://one.example/

## Research
- [Topic](https://one.example/reference)

# Studio design

## Favorites
- https://two.example/

## Today
- https://two.example/today

# Trails

## Favorites
- https://three.example/

## Pinned Tabs
- https://three.example/map
`
export function addWebsiteIcons(root: string) {
  const db = new DatabaseSync(join(root, 'User Data/Default/Favicons'))
  const from = (side: number, fill: string) =>
    Buffer.from(
      new Resvg(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          side +
          '" height="' +
          side +
          '"><rect width="100%" height="100%" fill="' +
          fill +
          '"/></svg>',
      )
        .render()
        .asPng(),
    )
  const historyIcon = from(32, '#ab1585'),
    saved = from(32, '#4279cd')
  try {
    db.exec(
      'CREATE TABLE icon_mapping(page_url TEXT,icon_id INTEGER);CREATE TABLE favicon_bitmaps(icon_id INTEGER,width INTEGER,image_data BLOB)',
    )
    const link = db.prepare('INSERT INTO icon_mapping VALUES(?, ?)')
    const bitmap = db.prepare('INSERT INTO favicon_bitmaps VALUES(?,?,?)')
    link.run(garden, 1)
    link.run(url + 'f', 2)
    link.run(url + 'f', 3)
    link.run('https://notes.example/reading', 2)
    link.run('https://hidden.example/', 2)
    link.run(url + 'g', 2)
    bitmap.run(1, 32, historyIcon)
    bitmap.run(2, 32, saved)
    bitmap.run(3, 16, from(16, '#123456'))
    bitmap.run(2, 32, Buffer.alloc(500))
  } finally {
    db.close()
  }
  const uri = (d: Buffer) => 'data:image/png;base64,' + d.toString('base64')
  return { historyIcon: uri(historyIcon), saved: uri(saved) }
}

export function addTabVisits(
  root: string,
  current = url + 'parent',
  before = url + 'before',
  after = url + 'after',
  { redirects = false }: { redirects?: boolean } = {},
) {
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  raw.sidebar.containers[1].items.parent.data.tab.savedURL = current
  writeFileSync(sidebar, JSON.stringify(raw))
  writeFileSync(
    join(root, 'StorableWindows.json'),
    JSON.stringify({
      focusedWindowID: 'main',
      windows: [
        { id: 'private', focusedSpaceID: projectId, isIncognito: true },
        { id: 'main', focusedSpaceID: projectId, focusedItemID: 'parent' },
      ],
    }),
  )
  const binding = (itemId: string, windowID = 'main', profile: object = original) => ({
    itemId,
    browser: { windowID, contextID: { profile } },
  })
  writeFileSync(
    join(root, 'StorableSessionRestorationData.json'),
    JSON.stringify({
      mapping: {
        keysToValues: [
          binding('parent'),
          31,
          binding('left'),
          32,
          binding('right', 'private'),
          33,
          binding('book', 'main', business),
          34,
        ],
      },
    }),
  )
  const path = join(root, 'User Data', 'Default', 'History')
  const db = new DatabaseSync(path)
  try {
    db.exec(`
      ALTER TABLE visits ADD COLUMN from_visit INTEGER DEFAULT 0;
      ALTER TABLE visits ADD COLUMN originator_cache_guid TEXT;
      CREATE TABLE context_annotations(visit_id INTEGER PRIMARY KEY,window_id INTEGER,tab_id INTEGER,response_code INTEGER);
    `)
    const page = db.prepare('INSERT INTO urls(url,title,hidden) VALUES (?,?,0)')
    const visit = db.prepare('INSERT INTO visits(url,visit_time,transition,from_visit) VALUES (?,?,?,?)')
    const match = db.prepare('INSERT INTO context_annotations VALUES (?,?,?,200)')
    let tick = 0
    const add = (tab: number, addr: string, from = 0, kind = 0x30000000) => {
      const p = page.run(addr, 'Entry ' + tick).lastInsertRowid
      const id = Number(visit.run(p, chromiumTime(base + 5000 + tick++), kind, from).lastInsertRowid)
      match.run(id, 21, tab)
      return id
    }
    // Chrome gives the whole server chain one timestamp. Only the end
    // receives context_annotations. Exercise the signed values on disk.
    const redirected = (to: string, from: number, hops: number, typed = false) => {
      const flags = typed ? 0x08000001 : 0
      for (let i = 0; i < hops; i++) {
        const via = page.run(url + 'intermediate-' + tick + '-' + i, 'Redirect').lastInsertRowid
        const part = i ? 0x80000000 : 0x10000000
        from = Number(
          visit.run(via, chromiumTime(base + 5000 + tick), part | flags, from).lastInsertRowid,
        )
      }
      return add(31, to, from, 0xa0000000 | flags)
    }
    // A real Chrome 159 trip Back used from_visit of the original referrer.
    const first = redirects ? redirected(before, 0, 1, true) : add(31, before, 0, 0x38000001)
    const second = redirects ? redirected(current, first, 2) : add(31, current, first)
    const third = redirects ? redirected(after, second, 1) : add(31, after, second)
    const back = add(31, current, first, 0x31000000)
    const pane = add(32, url + 'before-a')
    add(32, url + 'a', pane)
    add(33, url + 'b', add(33, url + 'private'))
    add(34, url + 'book', add(34, url + 'another-profile'))
    return { path, first, second, third, back }
  } finally {
    db.close()
  }
}

export function addPinVisits(
  root: string,
  home = url + 'f',
  reading = url + 'reading',
  later = url + 'later',
  item = 'favorite',
) {
  const visits = addTabVisits(root, reading, home, later)
  const file = join(root, 'StorableSidebar.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const items = sidebar.sidebar.containers[1].items
  items.parent.data.tab.savedURL = url + 'parent'
  items[item].data.tab.savedURL = home
  writeFileSync(file, JSON.stringify(sidebar))
  const path = join(root, 'StorableSessionRestorationData.json')
  const data = JSON.parse(readFileSync(path, 'utf8'))
  const list = data.mapping.keysToValues
  list[0].itemId = item
  if (item === 'left') list.splice(2, 2)
  writeFileSync(path, JSON.stringify(data))
  return visits
}

// Populate more than one review page with independent navigation in a
// second Space. Do not read from a real browser profile in these tests.
export function addReadingPins(root: string, count: number) {
  const { path } = addPinVisits(root)
  const file = join(root, 'StorableSidebar.json')
  const map = join(root, 'StorableSessionRestorationData.json')
  const sidebar = JSON.parse(readFileSync(file, 'utf8'))
  const items = sidebar.sidebar.containers[1].items
  const bindings = JSON.parse(readFileSync(map, 'utf8'))
  const db = new DatabaseSync(path)
  try {
    const page = db.prepare('INSERT INTO urls(url,title,hidden) VALUES (?,?,0)')
    const link = db.prepare('INSERT INTO visits(url,visit_time,transition,from_visit) VALUES (?,?,0,?)')
    const match = db.prepare('INSERT INTO context_annotations VALUES (?,?,?,200)')
    for (let i = 1; i <= count; i++) {
      const name = 'journal-' + i
      items.books.childrenIds.push(name)
      items[name] = tab(name, 'Article ' + i)
      bindings.mapping.keysToValues.push({ ...bindings.mapping.keysToValues[0], itemId: name }, 120 + i)
      let prior = 0
      for (const path of [name, name + '/notes']) {
        const row = page.run(url + path, 'Chapter ' + i).lastInsertRowid
        prior = Number(
          link.run(row, chromiumTime(base + 6000 + 2 * i + Number(!!prior)), prior).lastInsertRowid,
        )
        match.run(prior, 21, 120 + i)
      }
    }
  } finally {
    db.close()
  }
  writeFileSync(file, JSON.stringify(sidebar))
  writeFileSync(map, JSON.stringify(bindings))
}

export function addActionUsage(root: string) {
  const name = join(root, 'StorableCommandBarAdditionalRanking.json')
  const ranking = JSON.parse(readFileSync(name, 'utf8'))
  ranking.version = 2
  const usage = (action: string, frequency: number, ...offsets: number[]) => [
    { typeTravel: { _0: action } },
    { frequency, executed: { maxSize: 15, elements: offsets.map((n) => sec + n) } },
  ]
  ranking.dataByProfile[1].typeTravelUsage = [
    ...usage('openDownloads', 37, 0, 123, 94.5),
    ...usage('viewHistory', 3, 10),
    ...usage('open:private-target', 100, 50),
  ]
  ranking.dataByProfile.push(business, {
    typeTravelUsage: [...usage('newFolder', 61, 50), ...usage('showSidebar', 5, 0)],
  })
  writeFileSync(name, JSON.stringify(ranking))
}

export function addRecentSwitches(root: string) {
  const name = join(root, 'StorableCommandBarAdditionalRanking.json')
  const ranking = JSON.parse(readFileSync(name, 'utf8'))
  const buffer = (...offsets: number[]) => ({ maxSize: 10, elements: offsets.map((n) => sec + n) })
  ranking.dataByProfile[1].recentlySwitchedToTabs = [
    'parent',
    buffer(4, 17.5, 6, 4),
    'duo',
    buffer(10, 5),
    'right',
    buffer(10, 8),
    'left',
    buffer(9),
    'task',
    buffer(144),
    'inner',
    buffer(54),
    'old',
    buffer(55),
  ]
  ranking.dataByProfile.push(business, {
    recentlySwitchedToTabs: { project: buffer(-33, -50), parent: buffer(133) },
  })
  writeFileSync(name, JSON.stringify(ranking))
}

export function addCalendarFixture(root: string) {
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const first = items.favorite.data.tab
  first.savedURL = 'https://calendar.google.com/calendar/u/1/r'
  first.liveItemID = { rawValue: 'live-home' }
  const work = items.studio.data.tab
  work.savedURL = 'https://outlook.office.com/calendar/0/view/week'
  work.liveItemID = { _0: 'live-studio' }
  const pinned = items.project.data.tab
  pinned.savedURL = 'https://calendar.notion.so/'
  pinned.liveItemID = 'live-pin'
  writeFileSync(file, JSON.stringify(raw))
  const json = (v: unknown) => '<data>' + Buffer.from(JSON.stringify(v)).toString('base64') + '</data>'
  writeFileSync(
    join(root, 'company.thebrowser.Browser.plist'),
    '<plist version="1.0"><dict>' +
      '<key>calendarPreviewEnabled</key><true/>' +
      '<key>notionCalendarPreviewEnabled</key><true/>' +
      '<key>topAppsSubtitleDisabledHosts</key><array><string>calendar.google.com</string><string>calendar.notion.so</string></array>' +
      '<key>liveCalendarPreviewPreferences</key>' +
      json([{ rawValue: 'live-home' }, false, 'studio', true]) +
      '<key>liveCalendarBadgePreferences</key>' +
      json({ 'live-studio': false, child: true }) +
      '<key>liveCalendarNotificationPreferences</key>' +
      json({
        favorite: 'never',
        'live-home': { fiveMinutesBefore: {} },
        'live-studio': 'onStart',
        project: 'never',
        child: 'tenMinutesBefore',
      }) +
      '</dict></plist>',
  )
}

export function addScratchpad(root: string) {
  addDocumentFixture(root)
  const prop = (location: number, length: number, value: unknown) => ({
    richText: { range: { location, length }, value },
  })
  const row = (id: string, text: string, properties: unknown[], content: string[] = []) => ({
    id: { rawValue: id },
    type: 'fullBlob',
    version: 1,
    text,
    properties,
    content,
    lastUpdatedAt: sec + 20,
  })
  const note = {
    version: 1,
    arcDocument: {
      id: 'local-note',
      title: { value: 'On the coast', lastUpdatedAt: sec + 5 },
      shareStatus: 'privateDocument',
      creatorID: 'unused-private-account',
      createdAt: sec,
      data: {
        type: 'scratchpad',
        contents: {
          rootBlocks: [{ rawValue: 'main' }, 'trip'],
          blocks: [
            'trip',
            row('trip', 'Pack lunch\nTake a map', [prop(0, 21, { orderedList: { level: 0 } })]),
            'old',
            row('old', 'Obsolete paragraph', []),
            { rawValue: 'main' },
            row('main', 'Seaside', [prop(0, 7, 'h2')], ['day']),
            'day',
            row('day', '☀️ Read the guide', [
              prop(3, 4, { bold: {} }),
              prop(8, 9, { formattedHyperlink: { url: 'https://guide.test/shore' } }),
              prop(12, 5, 'italic'),
            ]),
          ],
        },
      },
    },
  }
  writeFileSync(join(root, 'StorableARCDocuments', 'local-note.json'), JSON.stringify(note))
}

export function addArchivedDocuments(root: string, route = 'https://guide.test/shore') {
  const file = join(root, 'StorableArchiveItems.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const source = { space: { id: projectId } }
  const add = (
    id: string,
    data: object,
    title: string,
    childrenIds?: string[],
    parentID?: string,
    owner: unknown = source,
  ) => {
    raw.items.push({
      archivedAt: sec + 120 + raw.items.length,
      reason: 'manual',
      source: owner,
      sidebarItem: { id, data, title, childrenIds, parentID },
    })
  }
  const journal = { arcDocument: { _0: { arcDocumentID: { rawValue: 'dunes' }, title: 'Dunes' } } }
  add(
    'pair',
    {
      splitView: {
        _0: {
          layoutOrientation: { vertical: {} },
          focusItemID: 'entry',
          itemWidthFactors: ['entry', 0.62],
        },
      },
    },
    'Coast study',
    ['route', 'entry'],
  )
  add('route', { tab: { savedURL: route, savedTitle: 'Route' } }, 'Route', undefined, 'pair')
  add('entry', journal, 'Field book', undefined, 'pair')
  add('drawer', { list: {} }, 'Scraps', ['draft', 'board', 'file'])
  add('draft', { arcDocument: { arcDocumentID: 'online' } }, 'Travel notes', undefined, 'drawer')
  add('board', { easel: { easelID: 'sample-board', title: 'Moodboard' } }, 'Board', undefined, 'drawer')
  const path = 'file:///Users/Sensitive%20Directory/Local%20sketch.txt'
  add('file', { tab: { savedURL: path, savedTitle: path } }, path, undefined, 'drawer')
  add('settings', { tab: { savedURL: 'chrome://settings/privacy' } }, 'Settings')
  add('unsupported', { tab: { savedURL: 'arc://note/dunes' } }, 'Arbitrary internal URL')
  add('action', { tab: { savedURL: 'chrome://restart' } }, 'Action')
  add('ambiguous', { ...journal, tab: { savedURL: 'https://ambiguous.test' } }, 'Ambiguous')
  add('other', journal, 'Other entry', undefined, undefined, { space: { id: otherId } })
  add('detached', journal, 'Unassigned', undefined, undefined, 'standaloneSidebar')
  writeFileSync(file, JSON.stringify(raw))
  const dest = join(root, 'StorableARCDocuments')
  mkdirSync(dest, { recursive: true })
  writeFileSync(
    join(dest, 'dunes.json'),
    JSON.stringify({
      documentID: 'dunes',
      profile: original,
      title: 'Dunes',
      body: 'Private shoreline measurements',
    }),
  )
}

export function addSavedPulls(root: string) {
  addLiveFixture(root)
  const file = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const list = raw.sidebar.containers[1].items
  const key = (n: number) => ({ url: { _0: 'https://github.com/sample-org/demo/pull/' + n } })
  list.pull.data.tab.liveItemID = key(42)
  list.pull.isUnread = true
  list.prs.childrenIds.push('mine', 'manual')
  list.mine = {
    data: { tab: { liveItemID: key(43), savedTitle: 'My change', savedMuteStatus: { mute: {} } } },
  }
  list.manual = { data: { tab: { savedURL: key(44).url._0, savedTitle: 'Kept by hand' } } }
  writeFileSync(file, JSON.stringify(raw))
  const request = (number: number) => ({
    number,
    repo: { owner: 'sample-org', name: 'demo', provider: 'github' },
    author: { username: number === 43 ? 'dan' : 'lee' },
    title: number === 43 ? 'Local change' : 'Prepare the guide',
    status: number === 43 ? { draft: {} } : { open: {} },
    reviewStatus: 'changesRequested',
    viewerLogin: 'hidden-viewer',
    createdByMe: number === 43,
    isAwaitingMyReview: number !== 43,
    updatedAt: sec - 30,
    linesAdded: 98,
    linesRemoved: 21,
    filesChanged: 7,
    hasConflicts: true,
    checks: {
      passedCount: 6,
      inProgressCount: 0,
      pendingCount: 0,
      failingCount: 2,
      failingChecks: [
        { name: 'Mac desktop', url: 'https://ci.test/private-job' },
        { name: 'Release tests' },
      ],
    },
  })
  const item = (number: number, github: boolean) => ({
    id: key(number),
    data: github
      ? { github: { pullRequest: request(number) } }
      : {
          pullRequest: {
            github: {
              _0: {
                ...request(number),
                number: String(number),
                author: 'dan',
                repo: { owner: 'sample-org', name: 'demo', provider: { github: {} } },
                reviewStatus: { approved: {} },
                myReviewStatus: { commented: {} },
                hasUnresolvedConversations: true,
                hasKnownStackMembership: true,
                stack: { number: 301, position: 2, size: 4, baseRef: 'private-source-branch' },
              },
            },
          },
        },
  })
  const items = [
    key(42),
    item(42, true),
    key(43),
    item(43, false),
    key(44),
    item(44, true),
    key(45),
    { data: { chat: { title: 'Private conversation' } } },
  ]
  const state = {
    version: 1,
    liveDataPerProfile: [
      original,
      {
        items: [
          key(42),
          { data: { github: { pullRequest: { ...request(42), author: 'wrong-owner' } } } },
        ],
      },
      business,
      { items },
    ],
  }
  const cache = join(root, 'StorableLiveData.json')
  writeFileSync(cache, JSON.stringify(state))
  return { cache, state, items }
}

// The IDs of a temporary sidebar outside the regular Spaces must agree
// with both the focused Space and a page in the window's own contents.
export function littleSnapshot(id: string, address: string, profile: object = original) {
  const item = id + '-tab'
  const section = id + '-today'
  const space = id + '-space'
  const key = { littleBrowser: { _0: { rawValue: id } } }
  const container = {
    spaces: [
      space,
      {
        id: space,
        profile,
        containerIDs: ['unpinned', section],
        newContainerIDs: [{ unpinned: { _0: { shared: {} } } }, section],
      },
    ],
    items: [
      section,
      {
        id: section,
        childrenIds: [item],
        data: { itemContainer: { containerType: { spaceItems: { _0: space } } } },
      },
      item,
      {
        id: item,
        parentID: section,
        data: {
          tab: {
            _0: {
              savedURL: address,
              savedTitle: 'Little ' + id,
              timeLastActiveAt: sec + 73,
              savedMuteStatus: 'mute',
            },
          },
        },
      },
    ],
  }
  const window = {
    id: { rawValue: id },
    focusedSpaceID: space,
    style: {
      little: { _0: { profile, session: { startTime: sec, entryPoint: { externalLink: {} } } } },
    },
    contents: {
      splitViewState: { windowContentIDs: ['one'], focusedContentID: 'one' },
      windowContentSidebarItemMap: { keysToValues: ['one', item] },
    },
  }
  return { key, container, window }
}

export function blankSnapshot(id: string, address: string, profile: object = original) {
  const { window, container } = littleSnapshot(id, address, profile)
  const key = { standalone: { _0: window.id } }
  const today = id + '-today'
  const first = id + '-tab'
  const section = {
    id: today,
    childrenIds: [first],
    data: { itemContainer: { containerType: { spaceItems: { _0: window.focusedSpaceID } } } },
  }
  function entry(name: string, savedURL: string) {
    return {
      id: name,
      parentID: today,
      data: {
        tab: {
          _0: {
            savedURL,
            savedTitle: 'Draft ' + name,
            timeLastActiveAt: sec + 73,
            savedMuteStatus: 'mute',
          },
        },
      },
    }
  }
  const tab = entry(first, address)
  const items: unknown[] = [today, section, first, tab]
  function add(name: string, address: string) {
    const next = entry(name, address)
    section.childrenIds.push(name)
    items.push(name, next)
    return next
  }
  return {
    key,
    container: { ...container, items },
    window: {
      ...window,
      sidebarWidth: 276,
      sidebarMode: { anchored: {} },
      toolbarVisible: false,
      style: { standard: { _0: { sidebarContext: { standalone: {} } } } },
    },
    section,
    tab,
    add,
  }
}

export function blankSplit(id: string, base: string, profile: object = original) {
  const snapshot = blankSnapshot(id, base + 'idle', profile)
  const { window, container, section } = snapshot
  const left = snapshot.add(id + '-left', base)
  const right = snapshot.add(id + '-right', base + 'next')
  const split = {
    id: id + '-pair',
    parentID: section.id,
    title: 'Both gardens',
    childrenIds: [left.id, right.id],
    data: {
      splitView: {
        _0: {
          layoutOrientation: { vertical: {} },
          focusItemID: left.id,
          itemWidthFactors: [left.id, 0.4, right.id, 0.6],
        },
      },
    },
  }
  left.parentID = right.parentID = split.id
  Object.assign(left, { title: 'Left panel' })
  Object.assign(right, { referrerID: left.id })
  Object.assign(snapshot.tab, { isUnread: true, referrerID: right.id })
  section.childrenIds.splice(1, 2, split.id)
  container.items.push(split.id, split)
  window.contents.windowContentSidebarItemMap.keysToValues[1] = right.id
  return { ...snapshot, split, left, right }
}

export function blankWithGroup(id: string, address: string, profile: object = original) {
  const snapshot = blankSplit(id, address, profile)
  const { section, tab, split, right, container, window } = snapshot
  const group = {
    id: 'travel',
    parentID: section.id,
    data: { tabGroup: { title: 'Garden visits' } },
    childrenIds: [...section.childrenIds],
  }
  tab.parentID = split.parentID = group.id
  section.childrenIds = [group.id]
  container.items.push(group.id, group)
  Object.assign(window, {
    expandedItems: [group.id, { collapsed: {} }],
    itemLastActiveDates: [right.id, sec + 88, tab.id, sec + 84, tab.id, sec + 86],
    itemCreatedDates: { [tab.id]: sec + 76 },
  })
  return { ...snapshot, group }
}

export function addWindowSidebars(
  root: string,
  snapshots: { key: object; container: object; window: object }[],
) {
  const sidebarPath = join(root, 'StorableSidebar.json')
  const windowsPath = join(root, 'StorableWindows.json')
  const sidebar = JSON.parse(readFileSync(sidebarPath, 'utf8'))
  const windows = JSON.parse(readFileSync(windowsPath, 'utf8'))
  for (const { key, container, window } of snapshots) {
    sidebar.sidebar.containers.unshift(key, container)
    windows.windows.push(window)
  }
  writeFileSync(sidebarPath, JSON.stringify(sidebar))
  writeFileSync(windowsPath, JSON.stringify(windows))
}

export function addWindowVisits(
  root: string,
  current = url + 'plan',
  before = url + 'step',
  after = url + 'final',
  kind: 'little' | 'blank' | 'split' = 'little',
) {
  addTabVisits(root, current, before, after)
  // The regular tab has the same URL. Only the temporary window binding owns
  // tab 31 and may receive the navigation list.
  const source =
    kind === 'little'
      ? littleSnapshot('Travel', current)
      : kind === 'blank'
        ? blankSnapshot('Travel', current)
        : blankSplit('Travel', current)
  addWindowSidebars(root, [source])
  const path = join(root, 'StorableSessionRestorationData.json')
  const binding = {
    itemId: kind === 'split' ? 'Travel-left' : 'Travel-tab',
    browser: { windowID: { rawValue: 'Travel' }, contextID: { profile: original } },
  }
  const write = (entries: unknown[]) =>
    writeFileSync(path, JSON.stringify({ mapping: { keysToValues: entries } }))
  write([binding, 31])
  return { binding, write }
}

export function addExtensionPages(root: string, id = arcAddon) {
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const page = (savedURL: string, title?: string) => ({
    title: title ?? savedURL,
    data: { tab: { savedURL, savedTitle: savedURL } },
  })
  const details = 'chrome://extensions/?id=' + id
  items.board.childrenIds.push('clipper', 'missingAddon', 'unexpectedAction', 'extensionSplit')
  items.extensionSplit = {
    title: 'Review clipper',
    data: {
      splitView: {
        layoutOrientation: 'vertical',
        focusItemID: 'addRight',
        itemWidthFactors: ['addLeft', 0.4, 'addRight', 0.6],
      },
    },
    childrenIds: ['addLeft', 'addRight'],
  }
  items.addLeft = page('https://travel.example/path', 'Travel')
  items.addRight = page(details, 'Details pane')
  items.clipper = page(details + '#permissions', 'Clipper permissions')
  items.missingAddon = page('arc://extensions/?id=' + 'o'.repeat(32))
  items.unexpectedAction = page(details + '&install=1')
  items.task = page(details, 'Clipper setup')
  items.right = page(details + '#permissions')
  items.pin.childrenIds.push('unrelated')
  items.unrelated = page(details, id)
  writeFileSync(sidebar, JSON.stringify(raw))
  const file = join(root, 'StorableArchiveItems.json')
  const archive = JSON.parse(readFileSync(file, 'utf8'))
  archive.items[0].sidebarItem = page(details)
  archive.items[1].sidebarItem = page(details + '#permissions')
  archive.items[2].sidebarItem = page(details)
  archive.items.push({ ...archive.items[1], sidebarItem: page('arc://extensions?id=' + 'b'.repeat(32)) })
  writeFileSync(file, JSON.stringify(archive))
}

export function addExtensionOptions(root: string, id = arcAddon) {
  const prefs = join(root, 'User Data', 'Profile 2', 'Secure Preferences')
  const profile = JSON.parse(readFileSync(prefs, 'utf8'))
  profile.extensions.settings[arcAddon].manifest.options_ui = {
    page: 'settings/legacy.html#old-section',
  }
  profile.extensions.settings['b'.repeat(32)].manifest.options_page = 'draft-options.html'
  writeFileSync(prefs, JSON.stringify(profile))
  const sidebar = join(root, 'StorableSidebar.json')
  const raw = JSON.parse(readFileSync(sidebar, 'utf8'))
  const items = raw.sidebar.containers[1].items
  const page = (savedURL: string, title?: string) => ({
    title: title ?? savedURL,
    data: { tab: { savedURL, savedTitle: savedURL } },
  })
  const base = 'chrome-extension://' + id + '/'
  const options = base + 'settings/legacy.html?mode=old-mode#old-section'
  items.board.childrenIds.push(
    'preferences',
    'internalOptions',
    'draftOptions',
    'tool',
    'secretSearch',
    'rawOptions',
    'bad',
    'otherScheme',
    'external',
  )
  items.preferences = page(options, 'Clipper options')
  items.internalOptions = page('chrome://extensions/?options=' + id, 'Options dialog')
  items.draftOptions = page(
    'chrome-extension://' + 'b'.repeat(32) + '/draft-options.html',
    'Draft options',
  )
  items.tool = page(base + 'dashboard.html?view=private-word#new', 'Old tool')
  items.secretSearch = page(base + 'dashboard.html?q=private-word', 'Search for private-word')
  items.rawOptions = page(options)
  items.bad = page(base + 'foo/%2e%2e/settings/legacy.html', 'Bad settings')
  items.otherScheme = page('chrome://extensions/?options=' + id + '&run=1')
  items.external = page(base + 'external.js', 'Script')
  items.pin.childrenIds.push('otherPreferences')
  items.otherPreferences = page(options, 'Other options')
  writeFileSync(sidebar, JSON.stringify(raw))
  const archiveFile = join(root, 'StorableArchiveItems.json')
  const archive = JSON.parse(readFileSync(archiveFile, 'utf8'))
  archive.items[1].sidebarItem = page(options)
  writeFileSync(archiveFile, JSON.stringify(archive))
}
