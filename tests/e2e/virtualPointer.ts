import { execFileSync } from 'node:child_process'
import { virtualDisplay } from './windowCapture'

type Point = { x: number; y: number }

// Only drive the isolated test server. An OS drag can enter a nested
// event loop, so always send the corresponding release in the same call.
export function virtualPointer(origin: Point) {
  if (!virtualDisplay) throw new Error('Requires the disposable Xvfb desktop')
  return (from: Point, to?: Point | 'click') => {
    execFileSync('python3', [
      '-c',
      `
from ctypes import CDLL, c_void_p
import sys, time
x = CDLL('libX11.so.6')
t = CDLL('libXtst.so.6')
x.XOpenDisplay.restype = c_void_p
d = c_void_p(x.XOpenDisplay(None))
assert d
def move(a, b):
    t.XTestFakeMotionEvent(d, 0, round(a), round(b), 0)
    x.XFlush(d)
a, b, *end = map(int, sys.argv[1:])
move(a, b)
if end:
    time.sleep(.07)
    t.XTestFakeButtonEvent(d, 1, 1, 0)
    try:
        if len(end) == 2:
            c, e = end
            for i in range(1, 45):
                move(a + (c - a) * i / 44, b + (e - b) * i / 44)
                time.sleep(.019)
        time.sleep(.05)
    finally:
        t.XTestFakeButtonEvent(d, 1, 0, 0)
x.XSync(d, 0)
x.XCloseDisplay(d)
`,
      ...[from, ...(to && to !== 'click' ? [to] : [])].flatMap((point) => [
        String(Math.round(origin.x + point.x)),
        String(Math.round(origin.y + point.y)),
      ]),
      ...(to === 'click' ? ['1'] : []),
    ])
  }
}
