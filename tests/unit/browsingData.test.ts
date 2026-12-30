import test from 'node:test'
import assert from 'node:assert/strict'
import {
  periodStart,
  resetBrowserSettings,
  resetSitePermissions,
  timePeriod,
  timePeriods,
} from '../../src/shared/browsingData'
import { createWorkspace } from '../../src/shared/workspace'
import { setPatternBlock } from '../../src/shared/sitePatterns'
import { profilePreferences } from '../../src/main/arcSwitch/profiles'
import { LibraryDB } from '../../src/main/storage'
import type { Download } from '../../src/shared/types'

test('Switch reads just the six supported time ranges without selecting categories for deletion', () => {
  const now = Date.UTC(2026, 11, 26)
  for (const period of timePeriods) {
    const { changes } = profilePreferences(
      {
        browser: {
          clear_data: {
            time_period: period.id,
            cookies: true,
            download_history: true,
            site_settings: true,
          },
        },
      },
      {},
    )
    assert.deepEqual(changes, { dataTimePeriod: period.id })
    assert.equal(periodStart(period.id, now), period.minutes ? now - period.minutes * 60000 : 0)
  }
  assert.equal(periodStart(6, now), now - 900000)
  for (const value of [5, -1, '4', false, [], null, 9, {}]) {
    assert.equal(timePeriod(value), undefined)
    assert.equal(
      profilePreferences({ browser: { clear_data: { time_period: value } } }, {}).changes.dataTimePeriod,
      undefined,
    )
  }
})

test('resetting site settings clears grants, exceptions and handlers without changing Profile defaults or page appearance', () => {
  const profile = createWorkspace().profiles[0]
  profile.sites = {
    'https://work.example': { permissions: { images: 'deny' }, zoom: 1.75, blockAds: false },
    'https://web.example': { permissions: { notifications: 'allow' } },
    'https://mail.example': { handlers: [] },
    'https://watch.example': { muted: true },
  }
  profile.blockedPermissions = ['sound']
  setPatternBlock(profile, '*://[*.]example.test:*', 'javascript', true)
  resetSitePermissions(profile)
  assert.deepEqual(profile.blockedPermissions, ['sound'])
  assert.equal(profile.blockedSitePatterns, undefined)
  assert.deepEqual(profile.sites, {
    'https://work.example': { zoom: 1.75, blockAds: false },
    'https://watch.example': { muted: true },
  })
})

test('the download count and deletion reach all Library pages, protect active downloads and keep other Profiles intact', () => {
  const db = new LibraryDB()
  try {
    const profile = 'home'
    const since = Date.UTC(2026, 11, 26)
    const page = { url: 'https://work.example/', title: 'Work' }
    for (const n of [-1, 0, 1]) db.visit(profile, page, true, since + n)
    db.visit('work', page, true, since + 5)
    db.visit(profile, { ...page, url: page.url + 'older' }, true, since - 1)
    const file: Download = {
      id: 'file',
      profileId: profile,
      name: 'Trip.txt',
      path: '/folder/Trip.txt',
      started: since,
      source: 'https://web.example/Trip.txt',
      state: 'completed',
      mime: 'text/plain',
      bytes: 22,
      size: 22,
    }
    for (const d of [
      file,
      { ...file, id: 'older', started: since - 1 },
      { ...file, id: 'other', profileId: 'work' },
      { ...file, id: 'finishing' },
      { ...file, id: 'active', state: 'progressing' as const },
      { ...file, id: 'stopped', state: 'paused' as const },
      { ...file, id: 'failed', state: 'interrupted' as const },
      { ...file, id: 'cancel', state: 'cancelled' as const },
    ])
      db.saveDownload(d)
    for (let i = 0; i < 790; i++)
      db.saveDownload({
        ...file,
        id: 'imported-' + i,
        imported: true,
        path: '',
        mime: undefined,
        started: since + 2,
      })
    const numbers = ['file', 'failed', 'cancel'].map((id) => db.downloadNumber(id))
    const events: number[] = []
    db.watchDownloads(profile, (old) => {
      if (old) events.push(db.downloadNumber(old.id))
    })
    assert.equal(db.downloads(profile).length, 500)
    assert.deepEqual(db.browsingCounts(profile, since, ['finishing']), { pages: 1, downloads: 793 })
    assert.equal(db.forgetDownloads(profile, since, ['finishing']).length, 793)
    assert.deepEqual(events.sort(), numbers)
    for (const key of numbers) assert.equal(db.numberedDownload(profile, key), undefined)
    assert.deepEqual(db.browsingCounts(profile, since, ['finishing']), { pages: 1, downloads: 0 })
    assert.deepEqual(db.browsingCounts('work', 0), { pages: 1, downloads: 1 })
    assert.equal(db.download('other')?.profileId, 'work')
    assert.deepEqual(db.browsingCounts(profile, 0), { pages: 2, downloads: 2 })
    assert.deepEqual(db.forgetDownloads(profile, 0).sort(), ['finishing', 'older'])
    assert.deepEqual(
      db
        .downloads(profile)
        .map((row) => row.id)
        .sort(),
      ['active', 'stopped'],
    )
  } finally {
    db.close()
  }
})

test('a Profile reset preserves the sidebar, site search definitions and Arc-specific or privacy choices', () => {
  const w = createWorkspace()
  const p = w.profiles[0]
  p.sites = { 'https://film.test': { picturePausedUntil: 42, muted: true, blockAds: false } }
  p.archiveHours = 48
  p.askDownload = true
  p.httpsFirst = 'strict'
  p.doNotTrack = true
  p.disabledFill = ['passwords']
  p.developerHosts = { 'dev.example': true }
  p.suggest = false
  p.pinnedExtensions = ['old']
  p.searches.push({
    name: 'Reference',
    id: 'custom',
    template: 'https://test.example/?q=%s',
    keyword: 'rr',
  })
  const expected = structuredClone(w)
  p.engine = 'Bing'
  p.defaultSearchId = 'custom'
  p.siteSearchSpace = false
  p.defaultZoom = 2
  p.sites['https://film.test'].zoom = 1.5
  p.sites['https://example.test'] = { zoom: 1.75, permissions: { notifications: 'allow' }, handlers: [] }
  p.blockedPermissions = ['sound']
  p.allowPopups = true
  p.blockProtocolHandlers = true
  p.downloadPDFs = true
  p.webLanguages = ['fr']
  p.defaultEncoding = 'utf-8'
  p.disableWebGL = true
  p.translation = { never: ['fr'] }
  p.spellcheck = false
  resetBrowserSettings(p)
  assert.deepEqual(w, expected)
  resetBrowserSettings(p)
  assert.deepEqual(w, expected)
})
