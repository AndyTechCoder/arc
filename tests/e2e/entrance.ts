import type { Locator } from '@playwright/test'

// Use the component's actual animation and computed styles, even if a slow
// machine has already presented the last frame when the locator resolves.
export function sampleEntrance(target: Locator, fractions: number[]) {
  return target.evaluate((el, fractions) => {
    const node = el as HTMLElement
    const name = getComputedStyle(node).animationName
    node.style.animationName = 'none'
    void node.offsetWidth
    node.style.animationPlayState = 'paused'
    node.style.removeProperty('animation-name')
    const animation = node
      .getAnimations()
      .find((a) => a instanceof CSSAnimation && a.animationName === name)!
    const duration = Number(animation.effect!.getTiming().duration)
    const frames = fractions.map((fraction) => {
      animation.currentTime = fraction * duration
      const style = getComputedStyle(node)
      const bounds = node.getBoundingClientRect()
      const matrix = new DOMMatrixReadOnly(style.transform === 'none' ? undefined : style.transform)
      return {
        opacity: Number(style.opacity),
        scale: matrix.a,
        y: matrix.f,
        left: bounds.x,
        top: bounds.y,
        width: bounds.width,
      }
    })
    animation.finish()
    node.style.removeProperty('animation-play-state')
    return { duration, frames }
  }, fractions)
}
