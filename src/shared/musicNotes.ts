// The two sprites are emitted independently. Distances are points and the
// animation clock uses seconds. Both streams start with a full history.
export const musicRates = { single: 1.4, pair: 1 }
export const noteLife = 2

export function noteMotion(random = Math.random) {
  const angle = ((random() - 0.5) * Math.PI) / 3
  const speed = 15 + random() * 10
  const offset = random() * Math.PI * 2
  const radius = Math.sqrt(random()) * 3
  const x = Math.cos(offset) * radius
  const y = Math.sin(offset) * radius
  const size = (random() - 0.5) * 0.2
  const opacity = 0.85 + random() * 0.15
  return (age: number) => ({
    x: x + Math.sin(angle) * speed * age,
    y: y - Math.cos(angle) * speed * age,
    scale: Math.max(0, size + age),
    opacity: Math.max(0, opacity - age * 0.5),
  })
}

export function noteAges(rate: number, time: number) {
  const period = 1 / rate
  const ages: number[] = []
  for (let age = time % period; age < noteLife; age += period) ages.push(age)
  return ages
}
