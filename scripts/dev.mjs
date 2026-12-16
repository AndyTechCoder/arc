import { watch } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import electron from 'electron'

const env = { ...process.env, ARC_DEVELOPMENT: '1' }
let running,
  timer,
  building = false,
  dirty = false

async function restart() {
  if (building) {
    dirty = true
    return
  }
  building = true
  const builder = spawn(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit', env })
  const [code] = await once(builder, 'exit')
  if (code === 0) {
    if (running && running.exitCode === null && !running.signalCode) {
      const exited = once(running, 'exit')
      running.kill()
      await exited
    }
    running = spawn(electron, ['.'], { stdio: 'inherit', env })
  }
  building = false
  if (dirty) {
    dirty = false
    await restart()
  }
}
watch('src', { recursive: true }, () => {
  clearTimeout(timer)
  timer = setTimeout(restart, 150)
})
process.on('SIGINT', () => {
  running?.kill()
  process.exit()
})
await restart()
