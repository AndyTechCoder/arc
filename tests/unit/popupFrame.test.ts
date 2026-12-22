import test from 'node:test'
import assert from 'node:assert/strict'
import { popupFrame } from '../../src/shared/popupFrame'

const area = { x: -1280, y: 30, width: 1280, height: 670 }
test('site-sized windows use content points and stay on the opening display', () => {
  assert.deepEqual(popupFrame('popup,width=430,height=220,left=-1040,top=69', area, 32), {
    x: -1040,
    y: 69,
    width: 430,
    height: 220,
    useContentSize: true,
  })
  assert.deepEqual(
    popupFrame('lowerwidth=300,innerWIDTH=210, height = 300 screenX=1000,screenY=-500', area, 32),
    {
      x: -210,
      y: 30,
      width: 210,
      height: 300,
      useContentSize: true,
    },
  )
  assert.deepEqual(popupFrame('width=1900,height=3100,left=9000,top=-20', area, 32), {
    x: -1280,
    y: 30,
    width: 1280,
    height: 638,
    useContentSize: true,
  })
})
test('missing dimensions use centered defaults and malformed values cannot hide a popup', () => {
  const large = { x: 0, y: 25, width: 1440, height: 850 }
  assert.deepEqual(popupFrame('popup,width=NaN,height=0', large, 28), {
    x: 400,
    y: 76,
    width: 640,
    height: 720,
    useContentSize: true,
  })
  assert.deepEqual(popupFrame('popup,width=-1,height=3', large, 28), {
    x: 670,
    y: 386,
    width: 100,
    height: 100,
    useContentSize: true,
  })
})
