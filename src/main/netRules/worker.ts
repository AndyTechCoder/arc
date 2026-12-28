import { parentPort } from 'node:worker_threads'
import { Lists } from './lists'
import { requestFacts, type Request } from './match'
import type { Work, Reply } from './messages'

const lists = new Map<number, Lists>()
function execute(task: Work, reply: Reply) {
  if ('request' in task) {
    const r = requestFacts(task.request)
    if (!r) return
    const parents = task.frames.map(requestFacts).filter((v): v is Request => !!v)
    reply.blocked = []
    for (const [key, instance] of lists) {
      if (!instance.size) continue
      const result = instance.action(r, parents)
      if (result?.action === 'block') reply.blocked.push(key)
      else if (result?.action === 'modifyHeaders') {
        reply.additions ??= []
        reply.additions.push({ key, policies: result.policies, count: result.count })
      } else if (result?.redirectURL) {
        reply.redirects ??= []
        reply.redirects.push({ key, url: result.redirectURL })
      }
    }
    return
  }
  const { key, instruction: i } = task
  switch (i.op) {
    case 'load':
      lists.set(key, new Lists(i.info))
      break
    case 'drop':
      lists.delete(key)
      break
    case 'static':
      lists.get(key)?.configure(i.sets)
      break
    case 'dynamic':
      lists.get(key)?.refresh()
      break
    case 'session':
      lists.get(key)?.temporary(i.rules)
      break
  }
  reply.size = lists.get(key)?.size ?? 0
  reply.headers = lists.get(key)?.headers()
  reply.editsFrames = lists.get(key)?.editsFrames
}

parentPort!.on('message', ({ sequence, task }: { sequence: number; task: Work }) => {
  const reply: Reply = { sequence }
  try {
    execute(task, reply)
  } catch {
    /* Let the request proceed if a list is unavailable. */
  }
  parentPort!.postMessage(reply)
})
