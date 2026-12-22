import test from 'node:test'
import assert from 'node:assert/strict'
import { permitsPrompt } from '../../src/shared/sitePrompt'

test('a document can show prompts only when all enforcing sandbox policies allow modals', () => {
  const allows = (...list: string[]) => permitsPrompt({ 'CONTENT-Security-policy': list })
  assert.equal(permitsPrompt(undefined), true)
  assert.equal(permitsPrompt({ 'Content-Security-Policy-Report-Only': ['sandbox'] }), true)
  assert.equal(allows("default-src 'self'; img-src https:"), true)
  assert.equal(allows('sandbox'), false)
  assert.equal(allows('sandbox allow-scripts allow-same-origin'), false)
  assert.equal(allows('SANDBOX\tallow-modals allow-same-origin'), true)
  assert.equal(allows('sandbox allow-modals-x'), false)
  assert.equal(allows('sandbox allow-modals', 'sandbox allow-scripts'), false)
  assert.equal(allows('sandbox allow-modals, sandbox allow-same-origin'), false)
  assert.equal(allows('sandbox allow-modals; sandbox'), true)
  assert.equal(allows('sandbox; sandbox allow-modals'), false)
})
