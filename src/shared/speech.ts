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

function locale(tag: string | undefined) {
  if (tag) {
    try {
      return new Intl.Locale(tag)
    } catch {
      // Ignore a malformed locale from a system voice.
    }
  }
  return undefined
}

function match(voice?: Intl.Locale, target?: Intl.Locale) {
  if (!voice || !target || voice.language !== target.language) return 0
  if (!target.region || voice.region === target.region) return 3
  return voice.region ? 1 : 2
}

// The Web Speech service can include online synthesis providers. Resolve
// an installed voice again in the speaker at the point of playback.
export function localVoice<
  T extends Pick<SpeechSynthesisVoice, 'localService' | 'name' | 'lang' | 'default'>,
>(list: T[], line: SpeechLine, appLanguage?: string) {
  const local = list.filter((v) => v.localService)
  const named = line.voiceName ? local.filter((v) => v.name === line.voiceName) : []
  const language = locale(line.lang)
  const app = locale(appLanguage)
  let best: T | undefined
  let score = -1
  // Chromium ranks the requested dialect first and uses the application
  // locale to distinguish otherwise equivalent voices.
  for (const voice of named.length ? named : local) {
    const tag = locale(voice.lang)
    const rank = 4 * match(tag, language) + match(tag, app)
    if (rank > score || (rank === score && voice.default && !best?.default)) {
      best = voice
      score = rank
    }
  }
  return best
}
