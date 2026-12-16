import { get } from '../store'

// Original synthesized UI sounds. They run in the browser chrome, never
// inside a page. Close each context when its cue ends or setup is skipped.
type Cue = (audio: AudioContext, output: AudioNode) => void

function cue(length: number, compose: Cue) {
  if (!get().data.settings.sounds || typeof AudioContext === 'undefined') return
  let audio: AudioContext | undefined
  try {
    audio = new AudioContext({ latencyHint: 'interactive' })
    const context = audio
    const master = audio.createGain()
    master.connect(audio.destination)
    compose(audio, master)
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    const close = () => {
      if (context.state !== 'closed') void context.close().catch(() => {})
    }
    const timer = setTimeout(close, length * 1000 + 150)
    return () => {
      clearTimeout(timer)
      if (context.state === 'closed') return
      const now = context.currentTime
      master.gain.setTargetAtTime(0, now, 0.085)
      setTimeout(close, 460)
    }
  } catch {
    if (audio && audio.state !== 'closed') void audio.close().catch(() => {})
    return
  }
}

function noise(audio: AudioContext, seconds: number) {
  const buffer = audio.createBuffer(1, Math.round(audio.sampleRate * seconds), audio.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let n = 0; n < samples.length; n++) samples[n] = Math.random() * 2 - 1
  return buffer
}

// Short shutter snap followed by the quieter, higher mechanism returning.
export function shutter() {
  cue(0.63, (audio, out) => {
    const t = audio.currentTime
    const buffer = noise(audio, 0.63)
    function click(at: number, hz: number, width: number, volume: number, tail: number) {
      const source = audio.createBufferSource()
      source.buffer = buffer
      const filter = audio.createBiquadFilter()
      filter.type = 'bandpass'
      filter.Q.value = width
      filter.frequency.value = hz
      filter.frequency.exponentialRampToValueAtTime(hz * 0.93, t + at + tail)
      const env = audio.createGain()
      const g = env.gain
      g.setValueAtTime(0, t + at)
      g.linearRampToValueAtTime(volume, t + at + 0.002)
      g.exponentialRampToValueAtTime(0.0001, t + at + tail)
      source.connect(filter).connect(env).connect(out)
      source.start(t + at, at, tail)
    }
    click(0.011, 1630, 2.4, 0.2, 0.06)
    click(0.044, 3950, 4, 0.47, 0.052)
    click(0.056, 1740, 6, 0.29, 0.14)
    click(0.065, 420, 3, 0.43, 0.2)
    click(0.087, 4200, 4.5, 0.15, 0.048)
    click(0.154, 2700, 5, 0.34, 0.12)
    click(0.168, 4080, 2, 0.19, 0.046)
    for (let i = 0; i < 11; i++)
      click(0.21 + i * 0.016, 6050 + i * 29, 6, 0.08 + Math.sin(i * 0.31) * 0.1, 0.076)
    click(0.37, 3160, 4, 0.15, 0.083)
    click(0.386, 415, 4, 0.12, 0.19)
  })
}

export function welcomeMusic() {
  return cue(21.3, (audio, out) => {
    const start = audio.currentTime
    const tone = audio.createBiquadFilter()
    tone.type = 'lowpass'
    tone.frequency.value = 580
    tone.frequency.linearRampToValueAtTime(2900, start + 5.25)
    tone.frequency.exponentialRampToValueAtTime(660, start + 17.5)
    tone.connect(out)
    const echo = audio.createDelay(1)
    echo.delayTime.value = 0.384
    const send = audio.createGain()
    send.gain.value = 0.3
    tone.connect(echo).connect(send).connect(out)
    send.connect(echo)
    function swell(
      at: number,
      hz: number,
      gain: number,
      attack: number,
      hold: number,
      tail: number,
      pan: number,
    ) {
      const t = start + at
      const env = audio.createGain()
      const stereo = audio.createStereoPanner()
      stereo.pan.value = pan
      env.connect(stereo).connect(tone)
      const g = env.gain
      g.setValueAtTime(0.00001, t)
      g.linearRampToValueAtTime(gain, t + attack)
      g.linearRampToValueAtTime(gain * 0.83, t + hold)
      g.exponentialRampToValueAtTime(0.00001, t + hold + tail)
      for (const detune of [-7, 6]) {
        const osc = audio.createOscillator()
        osc.type = detune === 6 ? 'triangle' : 'sine'
        osc.frequency.value = hz
        osc.detune.setValueAtTime(detune - 10, t)
        osc.detune.linearRampToValueAtTime(detune, t + attack)
        osc.detune.linearRampToValueAtTime(detune * 0.6, t + hold + tail)
        osc.connect(env)
        osc.start(t)
        osc.stop(t + hold + tail)
      }
    }
    function chord(
      at: number,
      hz: number[],
      gain: number,
      attack: number,
      hold: number,
      release: number,
    ) {
      hz.forEach((h, i) =>
        swell(
          at + 0.036 * i,
          h,
          gain / (1 + i * 0.12),
          attack + 0.042 * i,
          hold,
          release,
          Math.sin(i * 2.1) * 0.59,
        ),
      )
    }
    chord(0, [293.66, 349.23, 523.25, 587.33], 0.022, 1.1, 2.08, 3.2)
    chord(0.72, [195.99, 392, 440, 523.25], 0.023, 0.68, 3.82, 2.7)
    chord(2.4, [220, 293.66, 587.33, 880], 0.019, 1.4, 2, 2.4)
    chord(4.82, [98, 196, 246.94, 293.66, 392, 440], 0.071, 0.33, 2.35, 3.1)
    chord(7.46, [130.81, 196, 261.63, 329.63, 392, 587.33], 0.061, 0.48, 3.65, 3.25)
    chord(11.37, [73.42, 146.83, 185, 293.66, 369.99, 440], 0.061, 0.33, 1.12, 2.36)
    chord(12.81, [82.41, 164.81, 246.94, 329.63, 392, 493.88], 0.057, 0.5, 2.45, 5.28)
    for (const [at, hz, pan] of [
      [5.14, 784, -0.34],
      [6.43, 587, 0.2],
      [8.12, 659, 0.45],
      [9.17, 523, -0.5],
      [12.03, 740, 0.2],
      [13.56, 987, -0.34],
      [14.22, 659, 0.23],
    ])
      swell(at, hz, 0.014, 0.018, 0.15, 2.56, pan)
  })
}
