import type { IncomingMessage, ServerResponse } from 'node:http'

// Real, locally generated PCM for Chromium's decoder. No remote streams,
// permission prompts, third-party codecs or downloaded recordings.
export function wave(seconds: number) {
  const rate = 8000
  const samples = seconds * rate
  const data = Buffer.alloc(44 + samples * 2)
  data.write('RIFF')
  data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(data.length - 44, 40)
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(Math.round(Math.sin((i * 440 * 2 * Math.PI) / rate) * 450), 44 + i * 2)
  return data
}
const long = wave(60)
const ding = wave(1)
export function sound(req: IncomingMessage, res: ServerResponse) {
  const data = req.url === '/ding.wav' ? ding : long
  const match = /^bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '')
  const start = Number(match?.[1] ?? 0)
  const end = Math.min(data.length - 1, Number(match?.[2] || data.length - 1))
  res.writeHead(match ? 206 : 200, {
    'Content-Type': 'audio/wav',
    'Accept-Ranges': 'bytes',
    ...(match ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length } : {}),
    'Content-Length': end - start + 1,
  })
  res.end(data.subarray(start, end + 1))
}
