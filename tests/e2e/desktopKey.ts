import { execFileSync } from 'node:child_process'
import { virtualDisplay } from './windowCapture'

// Only the disposable X server supports these two fixture chords.
export function desktopKey(key: 'little' | 'extension') {
  if (!virtualDisplay) throw Error('A disposable virtual screen is required.')
  execFileSync('python3', [
    '-c',
    `
from ctypes import CDLL, c_void_p, c_ulong
x=CDLL('libX11.so.6')
t=CDLL('libXtst.so.6')
x.XOpenDisplay.restype=c_void_p
d=c_void_p(x.XOpenDisplay(None))
assert d
x.XDefaultRootWindow.restype=c_ulong
x.XSetInputFocus(d,c_ulong(x.XDefaultRootWindow(d)),1,0)
keys=[x.XKeysymToKeycode(d,k) for k in ${key === 'little' ? '(0xffe3,0xffe9,0xffe1,0x75)' : '(0xffe3,0xffe1,0x39)'}]
assert all(keys)
for key in keys: t.XTestFakeKeyEvent(d,key,1,0)
for key in reversed(keys): t.XTestFakeKeyEvent(d,key,0,0)
x.XSync(d,0)
x.XCloseDisplay(d)
`,
  ])
}
