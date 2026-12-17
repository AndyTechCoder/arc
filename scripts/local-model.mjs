import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'

// Build both slices on either kind of Mac. The Intel slice reports the
// availability of the service without linking the Apple Intelligence API.
export async function buildLocalModel() {
  if (process.platform !== 'darwin') return
  const folder = await mkdtemp(join(tmpdir(), 'arc-model-'))
  const output = 'dist/local-model'
  try {
    const parts = ['arm64', 'x86_64'].map((arch) => {
      const part = join(folder, arch)
      execFileSync(
        'xcrun',
        [
          'swiftc',
          '-parse-as-library',
          '-O',
          '-target',
          arch + '-apple-macosx12.0',
          'src/mac/LocalModel.swift',
          '-o',
          part,
        ],
        { stdio: 'inherit' },
      )
      return part
    })
    execFileSync('xcrun', ['lipo', '-create', ...parts, '-output', output], { stdio: 'inherit' })
    // Locally built Apple Silicon binaries need at least an ad-hoc signature.
    execFileSync('codesign', ['--force', '--sign', '-', output], { stdio: 'inherit' })
    const status = JSON.parse(
      execFileSync('./' + output, [], { input: '{"task":"status"}', timeout: 15000, encoding: 'utf8' }),
    )
    if (typeof status.available !== 'boolean') throw Error('Unexpected model availability result')
    console.log('On-device language model available:', status.available)
  } catch (error) {
    await rm(output, { force: true })
    if (process.env.CI) throw error
    console.warn(
      'Using local title rules. Install recent Xcode Command Line Tools for Apple Intelligence.',
    )
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
