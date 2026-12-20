import { parentPort, workerData } from 'node:worker_threads'
import { compileFilters } from './filterCompiler'

const bytes = compileFilters(workerData as string[])
parentPort!.postMessage(bytes, [bytes.buffer as ArrayBuffer])
