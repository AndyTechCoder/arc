import type { ClearDataOptions } from 'electron'
import { periodStart, timePeriod, type TimePeriod } from '../shared/browsingData'
import { webURL } from '../shared/webURL'

const webTypes = ['cookies', 'localStorage', 'indexedDB', 'fileSystems', 'serviceWorkers'] as const
const supported = ['history', 'downloads', 'cache', 'cacheStorage', ...webTypes] as const
const unavailable = ['formData', 'passwords', 'pluginData']
const obsolete = ['appcache', 'serverBoundCertificates', 'webSQL']
export function browsingSettings(
  range?: TimePeriod,
  now = Date.now(),
): chrome.browsingData.SettingsResult {
  // Match the selection shown by useBrowsingData when the sheet opens.
  const dataToRemove = Object.fromEntries(
    [...supported, ...unavailable].map((key) => [key, key === 'history']),
  )
  const dataRemovalPermitted = Object.fromEntries([
    ...supported.map((key) => [key, true]),
    ...unavailable.map((key) => [key, false]),
  ])
  return {
    options: {
      since: periodStart(timePeriod(range)?.id ?? 0, now),
      originTypes: { unprotectedWeb: true, protectedWeb: false, extension: false },
    },
    dataToRemove,
    dataRemovalPermitted,
  }
}

function options(value: unknown, keys: readonly string[], booleans = false) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw Error('Expected browsing data options.')
  for (const [key, flag] of Object.entries(value)) {
    if (!keys.includes(key) || (booleans && typeof flag !== 'boolean'))
      throw Error('Invalid browsing data selection.')
  }
  return value as Record<string, unknown>
}

// Chromium treats an empty filter as every site in some removal paths.
// Never pass it one and never discard a malformed or unreviewable filter.
function origins(input: unknown) {
  if (!Array.isArray(input) || !input.length || input.length > 12)
    throw Error('Choose between 1 and 12 web origins.')
  const names = new Set<string>()
  for (const value of input) {
    const address = typeof value === 'string' && value.length <= 512 && webURL(value)
    if (!address || (address.origin !== value && address.origin + '/' !== value))
      throw Error('Expected a complete HTTP or HTTPS origin.')
    names.add(address.origin)
  }
  const sites = [...names]
  if (sites.join('\n').length > 750) throw Error('The list of sites is too long to review.')
  return sites
}

export function browsingRemoval(input: unknown, selection: unknown) {
  const opts = options(input, ['since', 'originTypes', 'origins', 'excludeOrigins'])
  const flags = options(selection, [...supported, ...unavailable, ...obsolete], true)
  if ([...unavailable, ...obsolete].some((k) => flags[k]))
    throw Error('This type of browsing data cannot be removed by an extension.')
  const since = opts.since === undefined ? 0 : opts.since
  if (typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0 || since > 8640000000000000)
    throw Error('Invalid browsing data time.')
  if (opts.originTypes !== undefined) {
    const types = options(opts.originTypes, ['protectedWeb', 'unprotectedWeb', 'extension'], true)
    if (types.unprotectedWeb !== true || types.protectedWeb || types.extension)
      throw Error('Only regular website data can be removed.')
  }
  const include = opts.origins !== undefined
  const exclude = opts.excludeOrigins !== undefined
  if (include && exclude) throw Error('Choose either origins or excludeOrigins.')
  const sites = include ? origins(opts.origins) : exclude ? origins(opts.excludeOrigins) : undefined
  const history = !!flags.history
  const downloads = !!flags.downloads
  if (sites && (history || downloads))
    throw Error('An origin filter cannot apply to history or downloads.')
  const dataTypes: NonNullable<ClearDataOptions['dataTypes']> = webTypes.filter((k) => flags[k])
  const cache = !!flags.cache
  const cacheStorage = !!flags.cacheStorage
  if (since && (dataTypes.length || cache || cacheStorage))
    throw Error('Only history and downloads support a time range.')
  // Electron clearData("cache") also empties the Cache Storage API.
  // Never send a cache-only request there, even when it has a filter.
  if (cache && cacheStorage) dataTypes.push('cache')
  else if (cache && sites) throw Error('A site filter cannot apply to the HTTP cache alone.')
  else if (cacheStorage && !include)
    throw Error('Choose explicit origins to clear offline caches separately.')
  const web: ClearDataOptions = { dataTypes, originMatchingMode: 'origin-in-all-contexts' }
  if (include) web.origins = sites
  if (exclude) web.excludeOrigins = sites
  if (!history && !downloads && !cache && !cacheStorage && !dataTypes.length) return
  const items = [
    history && 'Browsing history, including imported visits',
    downloads && 'Download history, including imported entries. Files stay on disk.',
    cache && 'Cached images and files',
    cacheStorage && 'Offline caches',
    flags.cookies && 'Cookies. You may be signed out.',
    flags.localStorage && 'Local storage',
    flags.indexedDB && 'IndexedDB databases',
    flags.fileSystems && 'Website file systems',
    flags.serviceWorkers && 'Website service workers',
  ].filter(Boolean)
  const detail = [
    since ? 'Since ' + new Date(since).toLocaleString() : 'All time',
    ...items.map((line) => '• ' + line),
    sites && '\n' + (include ? 'Only these sites' : 'All sites except') + '\n' + sites.join('\n'),
    sites &&
      flags.cookies &&
      '\nCookie filters apply to each whole registrable domain, including its subdomains.',
    (cacheStorage || flags.localStorage || flags.indexedDB || flags.fileSystems) &&
      '\nYou may lose unsaved work and offline data.',
    '\nThis can’t be undone.',
  ]
    .filter(Boolean)
    .join('\n')
  return {
    since,
    history,
    downloads,
    cacheOnly: cache && !cacheStorage,
    offlineOnly: cacheStorage && !cache ? sites : undefined,
    web,
    detail,
  }
}
