// A damped step response. Response is the undamped period in seconds.
// Return velocity in points per second so a press can reverse without
// first coming to rest.
export function spring(response: number, damping: number, from = 0, to = 1, velocity = 0) {
  if (!(response > 0 && damping >= 0 && damping <= 1))
    throw new RangeError('Invalid spring coefficients')
  const frequency = (2 * Math.PI) / response
  const decay = frequency * damping
  const a = from - to
  const slope = velocity + decay * a
  // At critical damping the two exponential roots coincide.
  if (damping === 1) {
    return function at(ms: number): [position: number, velocity: number] {
      if (ms <= 0) return [from, velocity]
      const t = ms / 1000
      const envelope = Math.exp(-frequency * t)
      const offset = (a + slope * t) * envelope
      return [to + offset, slope * envelope - frequency * offset]
    }
  }
  const damped = Math.sqrt(frequency * frequency - decay * decay)
  const b = slope / damped
  return function at(ms: number): [position: number, velocity: number] {
    if (ms <= 0) return [from, velocity]
    const t = ms / 1000
    const cos = Math.cos(damped * t)
    const sin = Math.sin(damped * t)
    const envelope = Math.exp(-decay * t)
    const offset = (a * cos + b * sin) * envelope
    return [to + offset, damped * (b * cos - a * sin) * envelope - decay * offset]
  }
}

// Sample once so the compositor can advance related properties on the
// same timeline. Use a fixed endpoint after the last sampled frame.
// Initial velocity is in multiples of the total travel per second.
export function springEasing(period: number, damping: number, duration: number, velocity = 0) {
  const count = Math.ceil(duration * 60)
  const sample = spring(period, damping, 0, 1, velocity)
  const values = Array.from({ length: count }, (_, i) =>
    Number(sample((i * duration * 1000) / count)[0].toFixed(5)),
  )
  values.push(1)
  return 'linear(' + values.join(',') + ')'
}

export function springTiming(period: number, damping: number, duration: number) {
  return duration + 's ' + springEasing(period, damping, duration)
}
