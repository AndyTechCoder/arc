import test from 'node:test'
import assert from 'node:assert/strict'
import { historyPosition, historyRows, menuHistoryLimit } from '../../src/shared/backForward'

test('the directional menu lists only the chosen side, nearest first, without collapsing duplicate URLs', () => {
  const entries = Array.from({ length: 28 }, (_, index) => ({
    url: 'https://fixture.test/' + (index % 2),
    title: String(index),
  }))
  assert.deepEqual(
    historyRows({ entries, index: 3 }, false).map((i) => i.index),
    [2, 1, 0],
  )
  assert.deepEqual(
    historyRows({ entries, index: 25 }, true).map((i) => i.title),
    ['26', '27'],
  )
  assert.equal(historyRows({ entries, index: 13 }, false).length, menuHistoryLimit)
  const opener = { url: 'https://start.test/', title: 'Start' }
  assert.deepEqual(historyRows({ entries, index: 0 }, false, opener), [{ ...opener, index: 'opener' }])
  assert.deepEqual(historyRows({ entries, index: 27 }, true, opener), [])
})
test('the history menu keeps its tail on the button, clamps the fill and scrolls in short windows', () => {
  const shape = { x: 122, y: 10, width: 32, height: 28 }
  assert.deepEqual(historyPosition(shape, 3, 1024, 640), { left: 28, top: 54, arrow: 110, visible: 120 })
  assert.equal(historyPosition({ ...shape, x: 5 }, 1, 430, 410).left, 6)
  assert.deepEqual(historyPosition({ ...shape, x: 400 }, 12, 430, 410), {
    left: 204,
    top: 54,
    arrow: 203,
    visible: 334,
  })
})
