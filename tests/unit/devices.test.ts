import test from 'node:test'
import assert from 'node:assert/strict'
import { deviceOrigin, deviceName, isDeviceType } from '../../src/shared/devices'
import { DeviceList, DeviceGrants } from '../../src/main/deviceList'

test('hardware prompts name the secure origin and never trust bidirectional or multiline device names', () => {
  assert.equal(deviceOrigin('https://site.test:8080/hello'), 'https://site.test:8080')
  assert.equal(deviceOrigin('http://localhost:8000/'), 'http://localhost:8000')
  assert.equal(deviceOrigin('http://127.0.0.1/'), 'http://127.0.0.1')
  assert.equal(deviceOrigin('http://[::1]/'), 'http://[::1]')
  for (const bad of [
    'file:///tmp/index.html',
    'about:blank',
    'http://localhost.example/',
    'http://127.0.0.1.test/',
    'https://user@host/',
  ])
    assert.equal(deviceOrigin(bad), undefined)
  assert.equal(deviceName(' \u202eMIXER\n\u0004 08\u202c\u2028 '), 'MIXER 08')
  assert.equal(deviceName('x'.repeat(500)).length, 90)
  assert.equal(isDeviceType('constructor'), false)
})

test('accessory labels remain distinguishable and disclose no native handles, serial numbers or paths', () => {
  const port = {
    portId: 'private id',
    portName: '/private/dev/tty01',
    displayName: 'Microcontroller',
    serialNumber: 'private serial',
  }
  const list = new DeviceList([port, { ...port, portId: 'private second' }])
  const rows = list.publicList()
  assert.deepEqual(
    rows.map((o) => o.name),
    ['Microcontroller', 'Microcontroller (2)'],
  )
  assert.equal(rows[0].detail, 'tty01')
  assert.doesNotMatch(JSON.stringify(rows), /private/)
  assert.equal(list.resolve(rows[1].token), 'private second')
  assert.equal(list.resolve(port.portId), undefined)
  list.put({ ...port, displayName: 'New name' })
  assert.equal(list.publicList()[0].token, rows[0].token)
  list.remove(port)
  list.put(port)
  assert.equal(list.resolve(rows[0].token), undefined)
  list.replace([{ deviceId: 'private', deviceName: 'Headphones' }])
  const token = list.publicList()[0].token
  assert.equal(list.resolve(rows[1].token), undefined)
  list.replace([
    { deviceId: 'private', deviceName: 'Headphones' },
    { deviceId: 'other', deviceName: '' },
  ])
  assert.equal(list.resolve(token), 'private')
  assert.equal(list.publicList()[1].name, 'Bluetooth device')
  list.replace([{ deviceId: 'hid', name: '', vendorId: 136, productId: 65535, collections: [] }])
  assert.equal(list.publicList()[0].name, 'Device 0088:FFFF')
})

test('hardware grants isolate sessions, APIs and ports and close on revocation or a block', () => {
  const a = 'https://a.test',
    other = 'https://a.test:8443'
  const list = new DeviceGrants()
  list.remember(a, 'usb', 'one')
  assert.ok(list.allowed(a, 'usb', 'one'))
  assert.equal(new DeviceGrants().allowed(a, 'usb', 'one'), false)
  assert.equal(list.allowed(other, 'usb', 'one'), false)
  assert.equal(list.allowed(a, 'serial', 'one'), false)
  assert.equal(list.allowed(a, 'usb', 'two'), false)
  list.remember(a, 'usb', 'two')
  list.remember(other, 'usb', 'one')
  list.remember(other, 'hid', 'one')
  list.forget(undefined, 'usb', 'one')
  assert.equal(list.allowed(a, 'usb', 'one'), false)
  assert.equal(list.allowed(other, 'usb', 'one'), false)
  assert.ok(list.allowed(a, 'usb', 'two'))
  assert.ok(list.allowed(other, 'hid', 'one'))
  list.prune((_, type) => type !== 'hid')
  assert.equal(list.allowed(other, 'hid', 'one'), false)
  list.forget(a)
  assert.equal(list.allowed(a, 'usb', 'two'), false)
})
