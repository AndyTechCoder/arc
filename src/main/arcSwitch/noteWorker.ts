import { parentPort, workerData } from 'node:worker_threads'
import type { ID } from '../../shared/types'
import { SwitchError } from './files'
import { readNoteFiles, type NoteExport } from './noteExport'

export type NoteSource = { receipt: ID; profileId: ID; paths: string[] }
export type NotePlan = Omit<NoteSource, 'paths'> & NoteExport
export type NoteResult = NotePlan | { error: string }

const { paths, receipt, profileId } = workerData as NoteSource
readNoteFiles(paths).then(
  (selection) => parentPort!.postMessage({ ...selection, receipt, profileId } satisfies NotePlan),
  (e) =>
    parentPort!.postMessage({
      error:
        e instanceof SwitchError
          ? e.message
          : 'Choose an intact Arc Notes ZIP or HTML, Markdown and plain text files.',
    }),
)
