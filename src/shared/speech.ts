export interface SpeechVoice {
  voiceName: string
  lang: string
  eventTypes: string[]
  remote: false
}

export type SpokenEvent = {
  type:
    'start' | 'end' | 'pause' | 'resume' | 'error' | 'word' | 'sentence' | 'interrupted' | 'cancelled'
  charIndex?: number
  length?: number
  errorMessage?: string
}

export type SpeechLine = {
  text: string
  lang?: string
  voiceName?: string
  rate?: number
  pitch?: number
  volume?: number
}

// The Web Speech service can include online synthesis providers. Resolve
// an installed voice again in the speaker at the point of playback.
export function localVoice<
  T extends Pick<SpeechSynthesisVoice, 'localService' | 'name' | 'lang' | 'default'>,
>(list: T[], line: SpeechLine) {
  const local = list.filter((v) => v.localService)
  if (line.voiceName) {
    const named = local.find((v) => v.name === line.voiceName)
    if (named) return named
  }
  if (line.lang) {
    const lang = line.lang.toLowerCase()
    const base = lang.split('-')[0]
    const matching =
      local.find((v) => v.lang.toLowerCase() === lang) ??
      local.find((v) => v.lang.toLowerCase().split('-')[0] === base)
    if (matching) return matching
  }
  return local.find((v) => v.default) ?? local[0]
}
