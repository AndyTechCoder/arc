import { randomInt } from 'node:crypto'
import { connect, type TLSSocket } from 'node:tls'
import type { CastFrame } from '../../shared/cast'
import { localCastAddress } from './discovery'
import { channel, pack, MessageReader, type Envelope } from './messages'
import { challenge, verifyDevice } from './identity'
import { Track } from './rtp'
import { startStream, type CastEvents } from './stream'

const receiver = 'receiver-0'
const sender = 'sender-0'
const appId = '0F5096E8'
const unavailable = 'Couldn’t connect to the device.'
const unsupported = 'This device cannot mirror video.'
const disconnected = 'Lost connection to the device.'
const identifier = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256 && value !== '*'

export function connectDevice(address: string, audio: boolean, events: CastEvents) {
  if (!localCastAddress(address)) throw Error(unavailable)
  // Cast endpoints present a self-signed, short-lived transport certificate.
  // The mandatory proof in authenticate() binds that certificate to a Cast
  // trust root before we even create the virtual connection or media keys.
  const socket = connect({ host: address, port: 8009, minVersion: 'TLSv1.2', rejectUnauthorized: false })
  return negotiate(socket, audio, events)
}

export function negotiate(
  socket: TLSSocket,
  audio: boolean,
  events: CastEvents,
  authenticate = verifyDevice,
) {
  const reader = new MessageReader()
  const { nonce, payload } = challenge()
  const source = 'sender-' + randomInt(1, 0x7fffffff)
  const seqNum = randomInt(1, 0x7fffffff)
  let phase: 'auth' | 'status' | 'launch' | 'offer' | 'stream' | 'closed' = 'auth'
  let appSession: string | undefined
  let destination = ''
  const offered: Track[] = []
  let stream: ReturnType<typeof startStream> | undefined
  let deadline = setTimeout(() => close(unavailable), 12000)
  function extend() {
    clearTimeout(deadline)
    deadline = setTimeout(() => close(unavailable), 18000)
  }
  function send(namespace: string, message: Record<string, unknown>, from = sender, to = receiver) {
    if (socket.destroyed || socket.writableLength > 128 * 1024) throw Error(unavailable)
    socket.write(pack({ namespace, from, to, payload: JSON.stringify(message) }))
  }
  function close(error?: string, stop = true) {
    if (phase === 'closed') return
    phase = 'closed'
    clearTimeout(deadline)
    stream?.stop()
    stream = undefined
    if (appSession && stop && !socket.destroyed && socket.writable) {
      try {
        send(channel.receiver, { type: 'STOP', sessionId: appSession, requestId: 3 })
        socket.end()
        socket.setTimeout(1000, () => socket.destroy())
      } catch {
        socket.destroy()
      }
    } else socket.destroy()
    events.closed(error)
  }
  function deliver({ namespace, from, to, payload }: Envelope) {
    if (phase === 'closed') return
    if (namespace === channel.heartbeat) {
      if (
        from &&
        from !== '*' &&
        to &&
        typeof payload === 'string' &&
        JSON.parse(payload)?.type === 'PING'
      ) {
        send(channel.heartbeat, { type: 'PONG' }, to === '*' ? 'transport-0' : to, from)
      }
      return
    }
    if (to !== '*' && to !== sender && to !== source) return
    if (phase === 'auth') {
      if (namespace !== channel.auth || from !== receiver || typeof payload === 'string') return
      const certificate = socket.getPeerX509Certificate()
      if (!certificate) throw Error(unavailable)
      try {
        authenticate(payload, nonce, certificate)
      } catch {
        return close('Couldn’t verify this Cast device.')
      }
      phase = 'status'
      send(channel.connect, { type: 'CONNECT', origin: {} })
      send(channel.receiver, { type: 'GET_STATUS', requestId: 1 })
      return
    }
    if ((from !== receiver && from !== destination) || typeof payload !== 'string') return
    const message = JSON.parse(payload)
    if (!message || typeof message.type !== 'string') return
    if (namespace === channel.connect && message.type === 'CLOSE') return close(undefined, false)
    if (namespace === channel.receiver && from === receiver) {
      if (message.type === 'LAUNCH_ERROR' || message.type === 'INVALID_REQUEST')
        return close(unsupported)
      if (message.type !== 'RECEIVER_STATUS' || !message.status) return
      if (phase === 'status') {
        phase = 'launch'
        extend()
        send(channel.receiver, { type: 'LAUNCH', appId, requestId: 2 })
        return
      }
      const apps = message.status.applications
      if (!Array.isArray(apps)) return
      const app = apps.find((item) => item?.appId === appId)
      if (appSession) {
        if (appSession !== app?.sessionId) return close(undefined, false)
        return
      }
      if (phase !== 'launch' || !app || (message.requestId !== 2 && message.requestId)) return
      if (!identifier(app.transportId) || !identifier(app.sessionId) || app.transportId === receiver)
        throw Error(unsupported)
      appSession = app.sessionId
      destination = app.transportId
      send(channel.connect, { type: 'CONNECT', origin: {} }, source, destination)
      if (audio) offered.push(new Track('audio'))
      offered.push(new Track('video'))
      phase = 'offer'
      extend()
      const supportedStreams = offered.map((track, index) => track.offer(index))
      send(
        channel.mirror,
        { type: 'OFFER', seqNum, offer: { castMode: 'mirroring', supportedStreams } },
        source,
        destination,
      )
      return
    }
    if (
      phase !== 'offer' ||
      from !== destination ||
      namespace !== channel.mirror ||
      message.type !== 'ANSWER' ||
      message.seqNum !== seqNum
    )
      return
    if (message.result !== 'ok' || !socket.remoteAddress) return close(unsupported)
    phase = 'stream'
    try {
      stream = startStream(socket.remoteAddress, message.answer, offered, {
        ...events,
        ready: (encoding) => {
          clearTimeout(deadline)
          events.ready(encoding)
        },
        closed: close,
      })
    } catch {
      close(unsupported)
    }
  }
  socket.setNoDelay(true)
  socket.once('secureConnect', () => {
    if (phase !== 'auth') return
    socket.write(pack({ namespace: channel.auth, from: sender, to: receiver, payload }))
  })
  socket.on('data', (bytes) => {
    try {
      reader.read(bytes, deliver)
    } catch {
      close(unavailable)
    }
  })
  function lost() {
    close(phase === 'stream' ? disconnected : unavailable, false)
  }
  socket.on('error', lost)
  socket.on('close', lost)
  return {
    frame: (value: CastFrame, sentAt: number) => stream?.frame(value, sentAt) ?? false,
    stop: () => close(),
  }
}
