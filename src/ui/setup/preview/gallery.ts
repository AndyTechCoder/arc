import type { Canvas } from './pictures'

// The gallery recenters by roughly half of the sidebar's travel. Keep the
// grid stationary inside that page as the left-hand clip opens and closes.
export function gallery(s: Canvas, position: number) {
  const c = s.ctx
  const x = 6.75 + 149.5 * position
  s.shadow(3, 0, () => s.box(x, 6.4, 767 - x, 451, 3, 'white'))
  s.within(
    x,
    6.4,
    767 - x,
    451,
    () => {
      c.translate(-73 * position, 0)
      s.within(0, 0, 166.2, 202, () => {
        const source = s.photos.beach
        if (!source.naturalWidth) return
        c.translate(166.2, 0)
        c.rotate(Math.PI / 2)
        c.drawImage(source, 262, 66, 638, 525, 0, 0, 202, 166.2)
        s.box(0, 0, 202, 166.2, 0, '#ffe6d327')
      })
      s.image('atrium', 0, 211, 166.2, 255)
      s.box(0, 211, 166.2, 255, 0, '#996e2c26')
      s.within(175, 0, 206.2, 122, () => {
        s.box(0, 0, 207, 122, 0, '#f2f1f6')
        const shadow = c.createLinearGradient(30, 60, 184, 60)
        shadow.addColorStop(0, '#142636')
        shadow.addColorStop(1, '#8594a1')
        c.save()
        c.filter = 'blur(2px)'
        c.beginPath()
        c.moveTo(0, 19)
        c.quadraticCurveTo(122, 25, 172, 42)
        c.quadraticCurveTo(133, 63, 0, 73)
        c.fillStyle = shadow
        c.fill()
        c.restore()
        const hedge = s.photos.hedge
        if (hedge.naturalWidth) {
          c.save()
          c.clip(new Path2D('M-1 72Q51 69 84 51Q99 43 88-2H-1ZM127-1Q130 22 210 20V0Z'))
          c.drawImage(hedge, 0, 0, 193, 105, -4, -2, 105, 78)
          c.drawImage(hedge, 88, 85, 93, 36, 114, -3, 92, 33)
          const shade = c.createRadialGradient(54, 43, 7, 40, 26, 123)
          shade.addColorStop(0, '#000000fb')
          shade.addColorStop(1, '#00000082')
          c.fillStyle = shade
          c.fillRect(0, 0, 206, 122)
          c.restore()
        }
        s.path('M206 35l-16 7 15 77M206 40l-12 5 14 65', '#fff', 1.5)
      })
      s.within(175, 131.1, 412.5, 274.5, () => {
        c.translate(412.5, 0)
        c.scale(-1, 1)
        const photo = s.photos.desert
        if (photo.naturalWidth) c.drawImage(photo, 0, 376, 1024, 682, 0, 0, 412.5, 274.5)
        const air = c.createLinearGradient(0, 0, 0, 275)
        air.addColorStop(0, '#87a8a7a3')
        air.addColorStop(0.45, '#b8c1cca3')
        air.addColorStop(0.75, '#abc1c83b')
        air.addColorStop(1, '#22161d60')
        c.fillStyle = air
        c.fillRect(0, 0, 412.5, 274.5)
      })
      s.image('sky', 175, 415, 412.5, 137)
      s.image('hedge', 390, 0, 197, 122)
      s.image('kitchen', 596, 0, 164, 191)
      s.image('concrete', 596, 201, 164, 250)
    },
    3,
  )
}
