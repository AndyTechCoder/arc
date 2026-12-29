import test from 'node:test'
import assert from 'node:assert/strict'
import { localVoice, type SpokenEvent } from '../../src/shared/speech'
import { SpeechQueue, speechRequest, type SpeechChange } from '../../src/main/speechQueue'

const report = () => {}
test('speech validates UTF-8 bytes, language, volume and the Chrome voice ranges before queuing', () => {
  const text = '🌻'.repeat(8192)
  const input = { lang: 'es-ES', rate: 10, pitch: 2, volume: 0, voiceName: 'Ana' }
  assert.deepEqual(speechRequest('reader', text, input, report).line, { text, ...input })
  assert.throws(() => speechRequest('reader', text + '!', {}, report), /too long/)
  for (const options of [
    { rate: Infinity },
    { rate: 0.09 },
    { rate: 10.1 },
    { volume: NaN },
    { volume: 1.01 },
    { volume: -1 },
    { pitch: 2.1 },
    { pitch: '2' },
    { lang: 'bad lang' },
    { lang: 4 },
    { enqueue: 0 },
    { desiredEventTypes: [0] },
    { requiredEventTypes: {} },
    { extensionId: 'other' },
    { voiceName: false },
  ])
    assert.throws(() => speechRequest('reader', 'test', options, report))
})

test('only installed local voices can be selected, even for an explicit name or a language match', () => {
  const remote = { name: 'Service', lang: 'en-US', default: true, localService: false }
  const a = { name: 'Clara', lang: 'fr-CA', default: false, localService: true }
  const b = { name: 'Sofia', lang: 'it-IT', default: true, localService: true }
  const voices = [remote, a, b]
  assert.equal(localVoice(voices, { text: 'ciao' }), b)
  assert.equal(localVoice(voices, { text: 'hello', voiceName: 'Service', lang: 'en' }), b)
  assert.equal(localVoice(voices, { text: 'bonjour', lang: 'fr-FR' }), a)
  assert.equal(localVoice(voices, { text: 'hello', voiceName: 'Clara', lang: 'it-IT' }), a)
  assert.equal(localVoice([remote], { text: 'hello', lang: 'en' }), undefined)
})

test('dialect beats a generic voice, which beats a different region, and the app locale breaks ties', () => {
  const voice = (lang: string, name = lang) => ({ name, lang, default: false, localService: true })
  const local = [voice('it-CH'), voice('it'), voice('it-IT'), voice('en-GB')]
  const line = (lang: string) => ({ text: 'Una lettera', lang })
  assert.equal(localVoice(local, line('it-IT'), 'it-CH'), local[2])
  assert.equal(localVoice(local.slice(0, 2), line('it-IT'), 'it-CH'), local[1])
  assert.equal(localVoice(local, line('it'), 'it-IT'), local[2])
  assert.equal(localVoice(local, line('da'), 'en-GB'), local[3])
  assert.equal(localVoice(local, line('it-Latn-IT'), 'it-CH'), local[2])
  assert.equal(localVoice(local, line('it'), 'en-US'), local[0])
  const same = [voice('en-GB', 'Sam'), voice('en-US', 'Sam'), voice('en-US', 'Will')]
  assert.equal(localVoice(same, { ...line('en-US'), voiceName: 'Sam' }, 'en-GB'), same[1])
  assert.equal(localVoice(same, { ...line('en-GB'), voiceName: 'Will' }, 'en-US'), same[2])
})

function setup() {
  const controls: string[] = []
  const results: [string, string | undefined, boolean][] = []
  const events = new Map<string, SpeechChange>()
  const q = new SpeechQueue(
    (line, emit) => {
      const text = line.text
      events.set(text, emit)
      controls.push(text)
      return (action) => controls.push(text + '.' + action)
    },
    () => {},
  )
  const speak = (text: string, options: object = {}, owner = 'A') =>
    q.speak(
      speechRequest(owner, text, options, (event, final) => {
        results.push([text, event?.type, final])
      }),
    )
  const send = (text: string, type: SpokenEvent['type']) => events.get(text)!({ type })
  return { q, controls, results, events, speak, send }
}

test('replacing a line interrupts it, cancels queued speech once and ignores late voice events', () => {
  const { q, controls, results, send, speak } = setup()
  speak('one')
  speak('two', { enqueue: true })
  send('one', 'start')
  speak('three')
  send('one', 'end')
  assert.deepEqual(controls, ['one', 'one.stop', 'three'])
  assert.deepEqual(results, [
    ['one', 'start', false],
    ['one', 'interrupted', true],
    ['two', 'cancelled', true],
  ])
  assert.equal(q.speaking('A'), true)
  send('three', 'end')
  assert.equal(q.busy, false)
  assert.deepEqual(results.at(-1), ['three', 'end', true])
})

test('pause survives replacement, resumes once and a failed item advances the queue', () => {
  const { q, controls, speak, send } = setup()
  speak('one')
  q.pause('A')
  q.pause('A')
  speak('two')
  speak('three', { enqueue: true })
  assert.deepEqual(controls, ['one', 'one.pause', 'one.stop'])
  q.resume('A')
  send('two', 'error')
  q.pause('A')
  q.resume('A')
  q.resume('A')
  q.stop('A')
  assert.deepEqual(controls, [
    'one',
    'one.pause',
    'one.stop',
    'two',
    'three',
    'three.pause',
    'three.resume',
    'three.stop',
  ])
  assert.equal(q.busy, false)
})

test('each reader controls only its own speech and disabled readers cannot receive a late event', () => {
  const { q, controls, results, send, speak } = setup()
  speak('one')
  speak('two', {}, 'B')
  assert.equal(q.speaking('B'), false)
  q.pause('B')
  q.stop('B')
  speak('three', {}, 'B')
  assert.deepEqual(controls, ['one'])
  q.stop('A', true)
  send('one', 'end')
  send('three', 'word')
  assert.deepEqual(controls, ['one', 'one.stop', 'three'])
  assert.deepEqual(results, [
    ['two', 'cancelled', true],
    ['three', 'word', false],
  ])
  assert.equal(q.speaking('A'), false)
  assert.equal(q.speaking('B'), true)
})

test('a filtered ending still releases the callback and a paused queue is finite', () => {
  const { q, results, send, speak } = setup()
  speak('one', { desiredEventTypes: ['word'] })
  send('one', 'start')
  send('one', 'word')
  send('one', 'end')
  assert.deepEqual(results, [
    ['one', 'word', false],
    ['one', undefined, true],
  ])
  q.pause('A')
  for (let i = 0; i < 128; i++) speak(String(i), { enqueue: true })
  assert.throws(() => speak('overflow', { enqueue: true }))
  speak('replacement')
  q.resume('A')
  assert.equal(q.speaking('A'), true)
})
