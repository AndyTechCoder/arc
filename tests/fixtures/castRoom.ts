// Compile a disposable main process with loopback discovery and a single
// disposable test authority. There are no test credentials, trusted hosts,
// IPC overrides or flags for this path in the actual browser.
import { build, type BuildOptions } from 'esbuild'
import electronTarget from '../../scripts/electron-target.json' with { type: 'json' }
import { cp, mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createDecipheriv } from 'node:crypto'
import { castReceiver } from './castReceiver'

export async function room(clockSkew = 0, audioPause = 0, pictureDelay = 0) {
  const folder = await mkdtemp(join(process.cwd(), 'node_modules', '.cast-room-'))
  const tv = await castReceiver()
  const root = tv.roots.revocation.raw.toString('base64')
  const entry = join(folder, 'main.cjs')
  const dispose = async () => {
    tv.close()
    await rm(folder, { force: true, recursive: true, maxRetries: 3 })
  }
  try {
    await cp('dist', folder, { recursive: true })
    // Observe the actual isolated-world tracks. Chromium can keep a
    // capturer on both the shell and the guest for automated screenshots.
    const preload = join(folder, 'shell.cjs')
    const observe = `
    // The browser may have been running since before a laptop clock
    // correction. Shift only the epoch associated with the renderer.
    if (${clockSkew}) Object.defineProperty(performance,'timeOrigin',{
      value: performance.timeOrigin + ${clockSkew}
    })
    // An encoder can dequeue work before its first output is ready.
    // Delay that one real VP8 picture and report competing submissions.
    if (${pictureDelay}) {
      const NativeVideo = VideoEncoder
      globalThis.VideoEncoder = class extends NativeVideo {
        constructor(options) {
          let first = true
          super({ ...options, output: (...args) => {
            if (!first) return options.output(...args)
            first = false
            this.delivery = new Promise(resolve => setTimeout(() => {
              this.waiting = false
              console.log('Receiver test picture ready')
              if (this.state !== 'closed') options.output(...args)
              resolve()
            }, ${pictureDelay}))
          }})
        }
        encode(...args) {
          if (this.waiting) console.log('Receiver test picture overlap')
          if (!this.delivery) this.waiting = true
          super.encode(...args)
        }
        async flush() {
          await super.flush()
          await this.delivery
        }
      }
    }
    // Simulate a temporary interruption of the captured audio device. The
    // real track and encoder stay alive and video continues on its own.
    if (${audioPause}) {
      const NativeProcessor = MediaStreamTrackProcessor
      globalThis.MediaStreamTrackProcessor = class extends NativeProcessor {
        constructor(options) {
          super(options)
          if (options.track.kind !== 'audio') return
          const stream = this.readable
          const open = stream.getReader.bind(stream)
          stream.getReader = () => {
            const reader = open()
            const read = reader.read.bind(reader)
            let frames = 0, resume
            reader.read = async () => {
              for (;;) {
                const packet = await read()
                if (packet.done) return packet
                if (frames >= 24000 && resume === undefined) resume = performance.now() + ${audioPause}
                if (resume && performance.now() < resume) {
                  packet.value.close()
                  continue
                }
                frames += packet.value.numberOfFrames
                return packet
              }
            }
            return reader
          }
        }
      }
    }
    const stopTrack = MediaStreamTrack.prototype.stop
    MediaStreamTrack.prototype.stop = function(){
      Reflect.apply(stopTrack,this,[])
      console.log('Receiver test track '+this.kind+' '+this.readyState)
    }
    `
    await writeFile(preload, observe + (await readFile(preload, 'utf8')))
    await build({
      entryPoints: ['src/main/index.ts'],
      // Bundle the real main process, including the same embedded assets.
      ...(electronTarget as BuildOptions),
      bundle: true,
      outfile: entry,
      logLevel: 'error',
      define: { ARC_BUILD: JSON.stringify({ commit: '', number: 0 }) },
      plugins: [
        {
          name: 'local-cast',
          setup(builder) {
            builder.onLoad({ filter: /[/\\]cast[/\\]provider\.ts$/ }, () => ({
              loader: 'ts',
              resolveDir: resolve('src/main/cast'),
              contents: `
              import {X509Certificate} from 'node:crypto'
              import {connect} from 'node:tls'
              import {negotiate} from './connection'
              import {verifyDevice} from './identity'
              const host='127.0.0.1'
              const authority=new X509Certificate(Buffer.from('${root}','base64'))
              export function discover(change){
                change({address:host,name:'Living room TV',ttl:55})
                return ()=>{}
              }
              export function connectDevice(address,audio,events){
                if(address!==host)throw Error('Unexpected receiver')
                const socket=connect({host,port:${tv.port},rejectUnauthorized:false})
                return negotiate(socket,audio,events,(data,nonce,peer)=>verifyDevice(data,nonce,peer,{devices:[authority],revocation:authority}))
              }
            `,
            }))
          },
        },
      ],
    })
  } catch (error) {
    await dispose()
    throw error
  }
  const frames: { video: Buffer[]; audio: Buffer[] } = { video: [], audio: [] }
  const audioTimes: number[] = []
  const parts = new Map<string, Map<number, Buffer>>()
  tv.udp.on('message', (data) => {
    if (data[1] === 200 || data.length < 20) return
    const track = tv.tracks.find((t) => t.ssrc === data.readUInt32BE(8))
    if (!track) return
    const kind = track.type === 'video_source' ? 'video' : 'audio'
    const id = data[13]
    if (id >= 120 || frames[kind].length >= 90) return
    const name = kind + id
    const sent = parts.get(name) ?? new Map<number, Buffer>()
    parts.set(name, sent)
    sent.set(data.readUInt16BE(14), data.subarray(data[12] & 1 ? 23 : 19))
    if (sent.size !== data.readUInt16BE(16) + 1) return
    parts.delete(name)
    if (kind === 'audio') audioTimes.push(data.readUInt32BE(4))
    const iv = Buffer.from(track.aesIvMask, 'hex')
    iv[11] ^= id
    const decrypt = createDecipheriv('aes-128-ctr', Buffer.from(track.aesKey, 'hex'), iv)
    const body = Buffer.concat(Array.from({ length: sent.size }, (_, i) => sent.get(i)!))
    frames[kind].push(Buffer.concat([decrypt.update(body), decrypt.final()]))
  })
  return { entry, dispose, frames, audioTimes, traces: tv.traces }
}
