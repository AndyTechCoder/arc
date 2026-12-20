// A damped step response. Response is the undamped period in seconds.
// Return velocity in points per second so a press can reverse without
// first coming to rest. All current UI springs are underdamped.
export function spring(response: number, damping: number, from = 0, to = 1, velocity = 0) {
  if (!(response > 0 && damping >= 0 && damping < 1)) throw new RangeError('Invalid spring coefficients')
  const frequency = (2 * Math.PI) / response
  const decay = frequency * damping
  const damped = Math.sqrt(frequency * frequency - decay * decay)
  const a = from - to
  const b = (velocity + decay * a) / damped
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
