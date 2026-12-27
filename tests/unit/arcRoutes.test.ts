import test from 'node:test'
import assert from 'node:assert/strict'
import { project } from '../../src/main/sync/sidebar'
import {
  defaultRoute,
  setDefaultRoute,
  importRoutes,
  originalSpace,
  readArcRoutes,
  suggestRoutes,
  profileRouteOptions,
} from '../../src/shared/arcRoutes'
import { importPlan, parseImport } from '../../src/shared/transfer'
import { linkDestination, restoreInLittle, routedSpace, routeFor } from '../../src/shared/urls'
import {
  createWorkspace,
  changeProfile,
  newProfile,
  removeSpace,
  validateWorkspace,
} from '../../src/shared/workspace'
import {
  projectSpace,
  projectId,
  otherId,
  recent,
  little,
  named,
  rule,
  routing,
  profileDestination,
} from '../arcRoutes'

test('route review matches one imported Space by source UUID after a rename, not a local ID or name', () => {
  const data = createWorkspace()
  const sidebar = parseImport(JSON.stringify({ items: [], spaces: [projectSpace] }))
  const plan = parseImport(JSON.stringify(routing()), true)
  assert.equal(plan.source, 'Arc routes')
  if (plan.source !== 'Arc routes') throw Error('wrong preview')
  assert.equal(plan.skipped, 1)
  assert.deepEqual(suggestRoutes(plan, data.spaces), ['current', '', 'little', '', ''])
  const again = () => importPlan(data, sidebar, data.profiles[0].id, [0])
  const id = again().inserted[0]
  assert.notEqual(id, projectId.toLowerCase())
  data.spaces[2].name = 'Personal'
  assert.deepEqual(suggestRoutes(plan, data.spaces), ['current', id, 'little', '', id])
  assert.ok(!JSON.stringify(project(data)).toLowerCase().includes(projectId.toLowerCase()))
  again()
  assert.deepEqual(suggestRoutes(plan, data.spaces), ['current', '', 'little', '', ''])
  const forgery = readArcRoutes({ ...routing(), defaultDestination: named(id) })
  assert.equal(suggestRoutes(forgery, data.spaces).at(-1), '')
  assert.equal(originalSpace('constructor'), undefined)
  validateWorkspace(data)
})

test('router keeps first match, ignores skipped destinations and reuses the Meet rule on repeated imports', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const meet = data.settings.routes[0]
  const existing = { ...meet, pattern: 'example.org', target: 'current', id: crypto.randomUUID() }
  data.settings.routes.unshift(existing)
  const plan = readArcRoutes(routing())
  const picks = ['current', work.id, 'little', '', '']
  assert.equal(importRoutes(data, plan, picks), 3)
  const rules = data.settings.routes
  assert.equal(rules.length, 4)
  assert.equal(rules.at(0), meet)
  assert.equal(rules.at(-1), existing)
  assert.equal(routeFor('http://www.review.example.org/NEXT/?page=3', rules), work.id)
  assert.equal(routeFor('https://review.example.org/foo', rules), 'little')
  assert.equal(routeFor('https://docs.arc.net', rules), undefined)
  assert.equal(data.settings.littleArc, true)
  assert.equal(importRoutes(data, plan, [...picks.slice(0, 4), personal.id]), 4)
  assert.equal(data.settings.defaultSpace, personal.id)
  assert.equal(data.settings.littleArc, false)
  assert.deepEqual(data.settings.routes, rules)
  importRoutes(data, plan, ['', '', '', '', 'current'])
  assert.equal(data.settings.defaultSpace, undefined)
  assert.equal(data.settings.littleArc, false)
  importRoutes(data, plan, ['', '', '', '', 'little'])
  assert.equal(data.settings.littleArc, true)
  validateWorkspace(data)
})

test('unknown rule styles, multiple conditions, invalid targets and ambiguous destinations never widen a match', () => {
  const good = rule('a', recent)
  const rows = [
    rule('x', recent, 'regexp'),
    rule('x', { ...recent, ...little }),
    { ...good, sourceComponents: [...good.sourceComponents, ...good.sourceComponents] },
    rule('y', { littleArc: named(otherId + '?').space }),
    rule('y', { space: { _0: { space: { _0: 'little' } } } }),
    rule('a'.repeat(2049), little),
    rule(' ', little),
    rule('a\u202ex', little),
    rule('z', { space: { _0: { mostRecent: false } } }),
    null,
  ]
  const plan = readArcRoutes({ ...routing(), rules: [...rows, good], defaultDestination: {} })
  assert.equal(plan.skipped, rows.length + 1)
  assert.deepEqual(plan.entries, [{ match: 'contains', pattern: 'a', target: 'current' }])
  assert.throws(() => readArcRoutes({ ...routing(), version: 2 }), /version/)
  assert.throws(() => readArcRoutes({ ...routing(), rules: Array(1001).fill(good) }), /1,000/)
  const data = createWorkspace()
  const before = structuredClone(data.settings)
  assert.throws(
    () => importRoutes(data, readArcRoutes(routing()), ['', 'current', 'little', '', projectId]),
    /no longer/,
  )
  assert.deepEqual(data.settings, before)
})

test('Little Arc can use one imported Space’s Profile without routing to its main window', () => {
  const data = createWorkspace()
  const [personal, work] = data.spaces
  const studio = newProfile('Studio')
  data.profiles.push(studio)
  work.profileId = studio.id
  work.arcSpaceId = projectId.toLowerCase()
  const target = { littleArc: named(projectId).space }
  const plan = readArcRoutes({
    version: 1,
    rules: [
      rule('named.test', target),
      rule('named.test', named(projectId)),
      rule('recent.test', recent),
      rule('plain.test', little),
    ],
    defaultDestination: target,
  })
  assert.equal(plan.skipped, 0)
  const picked = suggestRoutes(plan, data.spaces)
  assert.deepEqual(picked, ['little:' + work.id, work.id, 'current', 'little', 'little:' + work.id])
  assert.equal(importRoutes(data, plan, picked), 5)
  const rules = structuredClone(data.settings.routes)
  assert.equal(importRoutes(data, plan, picked), 5)
  assert.deepEqual(data.settings.routes, rules)
  const url = 'https://named.test'
  const result = { target: 'little', profileId: studio.id }
  assert.equal(routeFor(url, rules), 'little')
  assert.equal(routedSpace(data, url), undefined)
  assert.deepEqual(linkDestination(data, url), result)
  assert.deepEqual(linkDestination(data, 'https://unmatched.test', true), result)
  assert.equal(linkDestination(data, 'https://unmatched.test'), undefined)
  assert.deepEqual(linkDestination(data, 'https://recent.test', true), { target: 'current' })
  assert.deepEqual(linkDestination(data, 'https://plain.test', true), { target: 'little' })
  assert.equal(restoreInLittle(data, url, studio.id), true)
  assert.equal(restoreInLittle(data, url, personal.profileId), false)
  assert.throws(() => importRoutes(data, plan, ['little:' + projectId]), /no longer/)
  const stale = structuredClone(data)
  stale.spaces = stale.spaces.filter((s) => s.id !== work.id)
  assert.equal(linkDestination(stale, url), null)
  assert.equal(linkDestination(stale, 'https://other.test', true), null)
  personal.arcSpaceId = work.arcSpaceId
  assert.deepEqual(suggestRoutes(plan, data.spaces), ['', '', 'current', 'little', ''])
  removeSpace(data, work.id)
  assert.equal(data.settings.defaultLittleSpace, undefined)
  assert.equal(linkDestination(data, url), undefined)
  validateWorkspace(data)
})

test('direct Profile destinations survive Space changes and never resolve by name or fall back across Profiles', () => {
  const data = createWorkspace()
  const original = data.profiles[0]
  original.name = 'Profile 2'
  const studio = newProfile('Profile 2')
  data.profiles.push(studio)
  const [personal, work] = data.spaces
  changeProfile(data, work.id, studio.id)
  const source = { directory: 'Profile 2', id: studio.id }
  const custom = { custom: { _0: { directoryBasename: source.directory, machineID: 'unneeded' } } }
  const plan = readArcRoutes({
    version: 1,
    rules: [
      rule('team.test', profileDestination(custom)),
      rule('peek.test', profileDestination(custom, true)),
      rule('personal.test', profileDestination({ default: true })),
    ],
    defaultDestination: profileDestination({ custom: { directoryBasename: source.directory } }, true),
  })
  assert.equal(plan.skipped, 0)
  assert.ok(!JSON.stringify(plan).includes('unneeded'))
  assert.deepEqual(suggestRoutes(plan, data.spaces), ['', '', '', ''])
  assert.deepEqual(suggestRoutes(plan, data.spaces, [source, source]), ['', '', '', ''])
  const picks = suggestRoutes(plan, data.spaces, [source, { directory: 'Default', id: original.id }])
  assert.deepEqual(picks, [
    'profile:' + studio.id,
    'little-profile:' + studio.id,
    'profile:' + original.id,
    'little-profile:' + studio.id,
  ])
  assert.deepEqual(
    profileRouteOptions(data.profiles, data.spaces, true).map((o) => o.label),
    ['Little Arc · Profile 2 (1)', 'Little Arc · Profile 2 (2)'],
  )
  assert.equal(importRoutes(data, plan, picks), 4)
  assert.equal(importRoutes(data, plan, picks), 4)
  assert.equal(data.settings.routes.length, 4)
  assert.equal(defaultRoute(data.settings), picks[3])
  assert.equal(routedSpace(data, 'https://team.test'), work)
  assert.equal(routedSpace(data, 'https://personal.test'), personal)
  assert.equal(linkDestination(data, 'https://other.test'), undefined)
  const little = { target: 'little', profileId: studio.id }
  assert.deepEqual(linkDestination(data, 'https://peek.test'), little)
  assert.deepEqual(linkDestination(data, 'https://other.test', true), little)
  assert.equal(restoreInLittle(data, 'https://peek.test', original.id), false)
  assert.equal(restoreInLittle(data, 'https://peek.test', studio.id), true)
  changeProfile(data, personal.id, studio.id)
  assert.equal(linkDestination(data, 'https://team.test', false, work.id)?.target, work.id)
  assert.equal(linkDestination(data, 'https://team.test', false, personal.id)?.target, personal.id)
  assert.equal(linkDestination(data, 'https://personal.test'), null)
  changeProfile(data, work.id, original.id)
  assert.equal(routedSpace(data, 'https://team.test'), personal)
  changeProfile(data, personal.id, original.id)
  assert.equal(linkDestination(data, 'https://team.test', true), null)
  assert.deepEqual(linkDestination(data, 'https://peek.test'), little)
  assert.equal(suggestRoutes(plan, data.spaces, [source])[0], '')
  assert.throws(() => importRoutes(data, plan, picks), /Profile/)
  data.profiles.pop()
  assert.equal(linkDestination(data, 'https://peek.test'), null)
  assert.equal(linkDestination(data, 'https://else.test', true), null)
  setDefaultRoute(data.settings, 'little')
  assert.equal(data.settings.defaultRouteProfile, undefined)
  assert.deepEqual(linkDestination(data, 'https://else.test', true), { target: 'little' })
})

test('malformed direct destinations cannot claim a Profile by path, ID or conflicting case', () => {
  const custom = { directoryBasename: 'Profile 2' }
  const bad = [
    null,
    'Default',
    'Profile 2',
    { default: false },
    { default: true, custom },
    { custom: { ...custom, _0: custom } },
    { custom: { directoryBasename: 'Default' } },
    { custom: { directoryBasename: '../Profile 2' } },
    { custom: { directoryBasename: 'Profile 2 ' } },
    { custom: { directoryBasename: 'Profile\u202e2' } },
    { custom: { ...custom, machineID: [] } },
    { directoryBasename: 'Profile 2' },
    { custom: { _0: 'Profile 2' } },
  ]
  const plan = readArcRoutes({
    version: 1,
    rules: bad.map((raw) => rule('malformed.test', profileDestination(raw))),
    defaultDestination: profileDestination({ default: false }, true),
  })
  assert.equal(plan.skipped, bad.length + 1)
  assert.equal(plan.entries.length, 0)
})

test('international route text matches the same host and paths Chromium serializes for incoming links', () => {
  const pattern = 'https://www.BÜCHER.example/Été'
  const native = 'https://xn--bcher-kva.example/%C3%A9t%C3%A9'
  const rules = [
    { id: 'fr', pattern, match: 'equals' as const, target: 'summer' },
    { id: 'jp', pattern: '図書館', match: 'contains' as const, target: 'library' },
    { id: 'de', pattern: 'bücher.example', match: 'host' as const, target: 'books' },
    { id: 'us', pattern: 'xn--bcher-kva.example', match: 'contains' as const, target: 'other' },
  ]
  assert.equal(routeFor(native + '?q=図書館', rules), 'summer')
  assert.equal(routeFor('http://www.bücher.example/E\u0301te\u0301/#notes', rules), 'summer')
  assert.equal(routeFor(native + '/%E5%9B%B3%E6%9B%B8%E9%A4%A8', rules), 'library')
  assert.equal(routeFor('https://elsewhere.test/#図書館', rules), 'library')
  assert.equal(routeFor('https://red.bücher.example/a', rules), 'books')
  assert.equal(routeFor('https://elsewhere.test/bücher.example', rules), undefined)
  assert.equal(routeFor(native + '%2F', rules), 'books')
  assert.equal(routeFor(native + '%3Fother', rules), 'books')
  assert.equal(routeFor(native + '%c0%af', rules), 'books')
  assert.equal(routeFor(native + '@another.test', rules), 'books')
  assert.equal(routeFor('https://bücher.example@other.test/', rules), undefined)
  assert.equal(routeFor(native, rules.slice().reverse()), 'other')
})
