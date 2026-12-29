import { workerData, parentPort } from 'node:worker_threads'
import { SwitchError } from './files'
import { chosenDictionary, dictionaryWords, profileDictionary } from './spelling'

export type SpellingSource = {
  profileId: string
  profile: string
} & ({ root: string; directory: string } | { path: string })
export type SpellingPlan = ReturnType<typeof dictionaryWords> & {
  backup: boolean
  profileId: string
  profile: string
}
export type SpellingRead = SpellingPlan | { missing: true } | { error: string }

function read(source: SpellingSource): SpellingRead {
  const { profileId, profile } = source
  try {
    if ('path' in source) return { ...chosenDictionary(source.path), profileId, profile }
    const result = profileDictionary(source.root, source.directory)
    return result ? { ...result, profileId, profile, backup: false } : { missing: true }
  } catch (error) {
    return {
      error:
        error instanceof SwitchError
          ? error.message
          : 'Choose a readable copy of Custom Dictionary.txt.',
    }
  }
}

parentPort!.postMessage(read(workerData))
