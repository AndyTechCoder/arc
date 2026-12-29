import { ipcRenderer } from 'electron'
import { localVoice, type SpeechLine, type SpokenEvent, type SpeechVoice } from '../shared/speech'

// This isolated document has no website, extension, or network access.
// Use the installed voices exposed by Chromium. Do not silently fall back
// to the platform's default if a local voice has disappeared.
const system = window.speechSynthesis
let current: SpeechSynthesisUtterance | undefined
let generation = 0
let ready = false
function changed() {
  const local: SpeechVoice[] = []
  for (const voice of system.getVoices()) {
    if (!voice.localService) continue
    local.push({
      voiceName: voice.name,
      lang: voice.lang,
      remote: false,
      eventTypes: ['start', 'end', 'word', 'pause', 'resume'],
    })
  }
  if (!ready && !local.length) return
  ready = true
  ipcRenderer.send('arc:speech:voices', local)
}
system.addEventListener('voiceschanged', changed)
if (document.readyState === 'loading')
  window.addEventListener('DOMContentLoaded', changed, { once: true })
else changed()
if (!ready)
  window.setTimeout(
    () => {
      if (!ready) {
        ready = true
        changed()
      }
    },
    process.platform === 'darwin' ? 5500 : 2000,
  )

// Chrome can strip Speech Synthesis Markup Language for a voice which
// does not process it. Read text nodes from an inert document. Never
// accept document type definitions, resolve entities or insert markup.
function plainText(text: string) {
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<speak[\s>]/i.test(text) || text.includes('<!')) return text
  const root = new DOMParser().parseFromString(text, 'application/xml').documentElement
  return root?.localName === 'speak' ? (root.textContent ?? '') : text
}
function report(id: number, event: SpokenEvent) {
  ipcRenderer.send('arc:speech:event', id, event)
}

ipcRenderer.on('arc:speech:read', (_, id: number, line: SpeechLine) => {
  const voice = localVoice(system.getVoices(), line, navigator.language)
  if (!voice) return report(id, { type: 'error', errorMessage: 'No local system voice is available.' })
  const text = plainText(line.text)
  // Chromium's Mac extension API uses the UTF-8 size of the parsed
  // utterance at the end. Word ranges come directly from AppKit.
  const end = process.platform === 'darwin' ? new TextEncoder().encode(text).length : text.length
  if (!text.trim()) {
    report(id, { type: 'start', charIndex: 0 })
    return report(id, { type: 'end', charIndex: end })
  }
  const speech = new SpeechSynthesisUtterance(text)
  current = speech
  generation = id
  speech.voice = voice
  speech.lang = line.lang || voice.lang
  if (line.pitch !== undefined) speech.pitch = line.pitch
  if (line.rate !== undefined) speech.rate = line.rate
  if (line.volume !== undefined) speech.volume = line.volume

  function emit(type: SpokenEvent['type'], e: SpeechSynthesisEvent) {
    if (current !== speech) return
    if (type === 'end') current = undefined
    const event: SpokenEvent = { type, charIndex: type === 'end' ? end : e.charIndex }
    if (e.charLength > 0) event.length = e.charLength
    report(id, event)
  }
  speech.onstart = (e) => emit('start', e)
  speech.onpause = (e) => emit('pause', e)
  speech.onresume = (e) => emit('resume', e)
  speech.onboundary = (e) => emit(e.name === 'sentence' ? 'sentence' : 'word', e)
  speech.onend = (e) => emit('end', e)
  speech.onerror = (e) => {
    if (current !== speech) return
    current = undefined
    if (e.error === 'interrupted' || e.error === 'canceled') report(id, { type: 'interrupted' })
    else report(id, { type: 'error', errorMessage: 'Unable to speak with the selected system voice.' })
  }
  try {
    system.speak(speech)
  } catch {
    current = undefined
    report(id, { type: 'error', errorMessage: 'Unable to start the selected system voice.' })
  }
})
ipcRenderer.on('arc:speech:control', (_, id: number, op: string) => {
  if (id !== generation || !current) return
  if (op === 'stop') {
    current = undefined
    system.cancel()
  } else if (op === 'pause') system.pause()
  else if (op === 'resume') system.resume()
})
