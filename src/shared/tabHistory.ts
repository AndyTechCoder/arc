import type { ID, Workspace } from './types'
import { locate, tabById } from './workspace'

type Visit = { id?: ID; spaceId: ID }

// A window remembers visits, including a second visit to the same tab.
// A background open, a URL change or a focus change within a split does
// not enter this sequence. Leave the MRU order for Control-Tab alone.
export class TabHistory {
  private visits: Visit[] = []
  private index = -1
  record(id: ID | undefined, spaceId: ID) {
    const previous = this.visits[this.index]
    if (previous && previous.id === id && previous.spaceId === spaceId) return
    this.visits.length = this.index + 1
    this.visits.push({ id, spaceId })
    if (this.visits.length > 256) this.visits.shift()
    this.index = this.visits.length - 1
  }
  step(data: Workspace, direction: -1 | 1) {
    const here = this.visits[this.index]
    for (
      let index = this.index + direction;
      index >= 0 && index < this.visits.length;
      index += direction
    ) {
      const { id, spaceId } = this.visits[index]
      if (!id) continue
      const tab = tabById(data, id)
      if (!tab || tab.sleeping) continue
      // Resolve moved tabs in their new Space. Shared Favorites prefer
      // the Space where they were seen.
      const pos = locate(data, id, spaceId)
      if (!pos || (id === here?.id && pos.spaceId === here?.spaceId)) continue
      this.index = index
      const next = { id, spaceId: pos.spaceId }
      this.visits[index] = next
      return next
    }
    return undefined
  }
}
