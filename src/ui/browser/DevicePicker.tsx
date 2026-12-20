import { Bluetooth, Cable, Gamepad2, Usb } from 'lucide-react'
import { useState } from 'react'
import type { PermissionRequest } from '../../shared/bridge'
import { deviceTypes, type DeviceQuestion } from '../../shared/devices'
import { webURL } from '../../shared/urls'
import { request } from '../store'

const hardware = {
  usb: { icon: Usb, label: 'a USB device' },
  hid: { icon: Gamepad2, label: 'a HID device' },
  serial: { icon: Cable, label: 'a serial port' },
  bluetooth: { icon: Bluetooth, label: 'a Bluetooth device' },
}

export function DevicePicker({
  permission,
  device,
}: {
  permission: PermissionRequest
  device: DeviceQuestion
}) {
  const { id, origin } = permission
  const [token, choose] = useState('')
  const [pin, enter] = useState('')
  const { icon: Icon, label } = hardware[device.type]
  const host = webURL(origin)?.host
  const select = device.step === 'select'
  const selected = select && device.options.some((row) => row.token === token)
  const question = select
    ? host + ' wants to ' + (device.type === 'bluetooth' ? 'pair with ' : 'connect to ') + label
    : 'Pair a Bluetooth device with ' + host + '?'
  const canSubmit = select ? selected : device.step !== 'providePin' || pin.length > 0
  const cancel = () => void request('deviceChoice', { id, action: 'cancel' })
  return (
    <form
      className="permission device-picker"
      role="dialog"
      aria-label={question}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
      onSubmit={(e) => {
        e.preventDefault()
        if (!canSubmit) return
        void request(
          'deviceChoice',
          select
            ? { id, action: 'connect', token }
            : { id, action: 'pair', pin: device.step === 'providePin' ? pin : undefined },
        )
      }}
    >
      <div className="permission-question">
        <span className="permission-badge">
          <Icon size={16} aria-hidden />
        </span>
        <h3>{question}</h3>
      </div>
      {select ? (
        <div
          className="device-list"
          role="radiogroup"
          aria-label={deviceTypes[device.type]}
          aria-live="polite"
        >
          {!device.options.length && (
            <div className="device-empty" role="status">
              {device.type === 'bluetooth'
                ? 'Searching for nearby devices…'
                : 'No compatible devices found'}
            </div>
          )}
          {device.options.map((option) => (
            <label key={option.token} className="device-option">
              <input
                type="radio"
                name="device"
                checked={token === option.token}
                onChange={() => choose(option.token)}
              />
              <span>
                <bdi>{option.name}</bdi>
                {option.detail && (
                  <small>
                    <bdi>{option.detail}</bdi>
                  </small>
                )}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <div className="device-pairing">
          {device.step === 'confirmPin' ? (
            <>
              Confirm that the code on your device matches this one.<strong>{device.pin}</strong>
            </>
          ) : device.step === 'providePin' ? (
            <label>
              Enter the PIN shown on your device.
              <input
                autoFocus
                autoComplete="off"
                spellCheck={false}
                aria-label="Device PIN"
                value={pin}
                maxLength={16}
                onChange={(e) => enter(e.target.value)}
              />
            </label>
          ) : (
            'Confirm pairing on your device.'
          )}
        </div>
      )}
      <div className="permission-actions">
        <button type="button" autoFocus={device.step !== 'providePin'} onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="grant" disabled={!canSubmit}>
          {device.type === 'bluetooth' ? 'Pair' : 'Connect'}
        </button>
      </div>
    </form>
  )
}
