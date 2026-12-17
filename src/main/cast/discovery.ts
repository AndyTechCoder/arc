import mdns from 'multicast-dns'
import type { Answer } from 'dns-packet'
import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { safeLabel } from '../../shared/display'

const service = '_googlecast._tcp.local'
const normalize = (s: string) => s.toLowerCase().replace(/\.$/, '')
export type Device = { address: string; name: string; ttl: number }
const integer = (ip: string) => ip.split('.').reduce((a, s) => (a << 8) | Number(s), 0)
export function localCastAddress(ip: string, nets = networkInterfaces()) {
  if (!isIPv4(ip) || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip)) return false
  const n = integer(ip)
  return Object.values(nets).some((group) =>
    group?.some((net) => {
      if (net.internal || net.family !== 'IPv4' || net.address === ip || !isIPv4(net.netmask))
        return false
      const mask = integer(net.netmask)
      return (
        !!mask &&
        (n & mask) === (integer(net.address) & mask) &&
        (n & ~mask) !== 0 &&
        (n & ~mask) !== ~mask
      )
    }),
  )
}

// Match one standard Cast advertisement. A service cannot direct a socket
// to someone else's IP, port or hostname. Only return receivers with video
// output and a display name. Treat every label as untrusted text.
export function advertisement(records: Answer[], address: string): Device | undefined {
  if (records.length > 96) return
  for (const ptr of records) {
    if (ptr.type !== 'PTR' || normalize(ptr.name) !== service) continue
    const instance = normalize(ptr.data)
    if (!instance.endsWith('.' + service)) continue
    const associated = records.filter((record) => normalize(record.name) === instance)
    const srv = associated.find((r) => r.type === 'SRV')
    const txt = associated.find((r) => r.type === 'TXT')
    if (srv?.type !== 'SRV' || srv.data.port !== 8009 || txt?.type !== 'TXT') continue
    const host = normalize(srv.data.target)
    if (
      !host.endsWith('.local') ||
      !records.some((r) => r.type === 'A' && normalize(r.name) === host && r.data === address)
    )
      continue
    const values = (Array.isArray(txt.data) ? txt.data : [txt.data]).map((s) => s.toString())
    const value = (key: string) =>
      values.find((record) => record.startsWith(key + '='))?.slice(key.length + 1) ?? ''
    const name = safeLabel(value('fn')).slice(0, 64)
    if (!name || !(Number(value('ca')) & 1)) continue
    return { address, name, ttl: Math.min(55, ptr.ttl ?? 30, srv.ttl ?? 30, txt.ttl ?? 30) }
  }
  return undefined
}

// The chooser owns this single service subscription. No listener runs at
// startup, in the background after dismissal or while a route is playing.
export function browseDevices(change: (device: Device) => void, unavailable: () => void) {
  const bus = mdns({ type: 'udp4', loopback: false })
  let timer: NodeJS.Timeout | undefined
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    bus.destroy()
  }
  bus.on('error', () => {
    if (!closed) {
      close()
      unavailable()
    }
  })
  bus.on('response', (reply, peer) => {
    if (closed || peer.port !== 5353 || !localCastAddress(peer.address)) return
    const found = advertisement([...reply.answers, ...reply.additionals], peer.address)
    if (found) change(found)
  })
  let interval = 1000
  function query() {
    if (closed) return
    bus.query(service, 'PTR')
    timer = setTimeout(query, interval)
    interval = Math.min(18000, interval * 3)
  }
  bus.once('ready', query)
  return close
}
