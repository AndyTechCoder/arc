// Only used after the stock installer exhausts its retries on CI. Keep
// Electron's own URL, cache and SHA-256 validation. Change the HTTP client.
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

const require = createRequire(import.meta.url)
const fromElectron = createRequire(require.resolve('electron/package.json'))
const { downloadArtifact } = fromElectron('@electron/get')
const { version } = fromElectron('./package.json')
const checksums = fromElectron('./checksums.json')
const { platform, arch } = process
const filename = `electron-v${version}-${platform}-${arch}.zip`
const release = `https://github.com/electron/electron/releases/download/v${version}/${filename}`
if (!/^[0-9a-f]{64}$/.test(checksums[filename])) throw Error('Missing bundled checksum for ' + filename)

await downloadArtifact({
  version,
  platform,
  arch,
  artifactName: 'electron',
  checksums,
  cacheRoot: process.env.electron_config_cache,
  downloader: {
    async download(url, output) {
      if (url !== release) throw Error('Expected the official Electron release URL')
      console.log('Retrying ' + filename + ' with curl')
      await promisify(execFile)('curl', [
        '--disable',
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        '--fail',
        '--location',
        '--silent',
        '--show-error',
        '--connect-timeout',
        '15',
        '--max-time',
        '100',
        '--output',
        output,
        url,
      ])
    },
  },
})
console.log('Verified ' + filename + ' against the locked Electron package')
