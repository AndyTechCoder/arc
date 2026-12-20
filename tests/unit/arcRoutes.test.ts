import test from 'node:test'
import assert from 'node:assert/strict'
import { project } from '../../src/main/sync/sidebar'
import { importRoutes, originalSpace, readArcRoutes, suggestRoutes } from '../../src/shared/arcRoutes'
import { importPlan, parseImport } from '../../src/shared/transfer'
import { routeFor } from '../../src/shared/urls'
import { createWorkspace, validateWorkspace } from '../../src/shared/workspace'
import { projectSpace, projectId, otherId, recent, little, named, rule, routing } from '../arcRoutes'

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
    rule('y', { littleArc: named(otherId).space }),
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
