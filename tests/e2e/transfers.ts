import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Desktop } from './browser'

export async function transfers(
  d: Desktop,
  work: (
    finish: () => void,
    requests: () => number,
    writeChunk: (bytes: number) => void,
  ) => Promise<void>,
  file: { name?: string; unknownSize?: boolean } = {},
) {
  let pipe: ServerResponse | undefined
  let requests = 0
  const server = createServer((_, res) => {
    requests++
    pipe = res
    res.writeHead(200, {
      'Content-Type': 'text/plain',
      ...(file.unknownSize ? {} : { 'Content-Length': 160000 }),
      'Content-Disposition': 'attachment; filename="' + (file.name ?? 'Guide.txt') + '"',
    })
    res.write('A'.repeat(64000))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  try {
    await d.skip()
    await d.app.evaluate(({ app }, dir) => app.setPath('downloads', dir), d.profile)
    await d.open()
    await d.ready('Hotel de Russie')
    await d.guest(
      'document.querySelector("#file").href="http://127.0.0.1:' +
        (server.address() as AddressInfo).port +
        '/files"',
    )
    let remaining = 96000
    await work(
      () => pipe!.end('B'.repeat(remaining)),
      () => requests,
      (bytes) => {
        remaining -= bytes
        pipe!.write('B'.repeat(bytes))
      },
    )
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}
