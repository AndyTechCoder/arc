import { createSocket } from 'node:dgram'
import { createServer, type TLSSocket } from 'node:tls'
import { once } from 'node:events'
import { castDevice } from './castDevice'
import { MessageReader, Fields, channel, pack, type Envelope } from '../../src/main/cast/messages'
import type { Track } from '../../src/main/cast/rtp'

const local = '127.0.0.1'
const appId = '0F5096E8'
const app = { appId, sessionId: 'living-room', transportId: 'tv-1' }

// A receiver used only by tests. Listen on loopback, never advertise, send
// no discovery packets and trust nothing outside this ephemeral connection.
export async function castReceiver() {
  const { credentials, reply, roots } = castDevice()
  const traces: string[] = []
  const udp = createSocket('udp4')
  udp.bind(0, local)
  await once(udp, 'listening')
  const tracks: ReturnType<Track['offer']>[] = []
  const clients = new Set<TLSSocket>()
  const server = createServer(credentials, (socket) => {
    clients.add(socket)
    socket.on('close', () => clients.delete(socket))
    socket.on('error', () => {})
    const reader = new MessageReader()
    function json(namespace: string, from: string, to: string, data: unknown) {
      socket.write(pack({ from, to, namespace, payload: JSON.stringify(data) }))
    }
    function handle({ from, to, namespace, payload }: Envelope) {
      if (namespace === channel.auth && typeof payload !== 'string') {
        traces.push('auth')
        const nonce = new Fields(new Fields(payload).bytes(1)).bytes(2)
        const proof = pack({ from: to, to: from, namespace, payload: reply(nonce) })
        socket.write(proof.subarray(0, 2))
        socket.write(proof.subarray(2))
        return
      }
      if (typeof payload !== 'string') return
      const message = JSON.parse(payload)
      const { type, requestId } = message
      traces.push(type)
      if (type === 'GET_STATUS' || (type === 'LAUNCH' && message.appId === appId)) {
        const status = { applications: type === 'LAUNCH' ? [app] : [] }
        json(namespace, to, from, { type: 'RECEIVER_STATUS', requestId, status })
      }
      if (type === 'OFFER' && to === app.transportId && namespace === channel.mirror) {
        tracks.push(...message.offer.supportedStreams)
        const answer = {
          udpPort: udp.address().port,
          sendIndexes: tracks.map((t) => t.index),
          ssrcs: tracks.map((t) => t.ssrc + 1),
        }
        json(channel.heartbeat, 'receiver-0', '*', { type: 'PING' })
        json(namespace, to, from, { type: 'ANSWER', seqNum: message.seqNum - 1, result: 'error' })
        json(namespace, to, from, { type: 'ANSWER', seqNum: message.seqNum, result: 'ok', answer })
      }
      if (type === 'STOP' && message.sessionId === app.sessionId) traces.push('stopped')
    }
    socket.on('data', (data) => reader.read(data, handle))
  })
  udp.on('message', (packet, addr) => {
    if (packet[1] !== 200 || packet.length !== 28) return
    const reply = Buffer.alloc(8)
    reply.writeUInt32BE(0x80c90001)
    reply.writeUInt32BE(packet.readUInt32BE(4) + 1, 4)
    udp.send(reply, addr.port, addr.address)
  })
  server.listen(0, local)
  await once(server, 'listening')
  const address = server.address()
  if (typeof address !== 'object' || !address) throw Error('Missing address')
  return {
    port: address.port,
    roots,
    server,
    udp,
    traces,
    tracks,
    close() {
      for (const socket of clients) socket.destroy()
      udp.close()
      server.close()
    },
  }
}
