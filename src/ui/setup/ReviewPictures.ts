import { MAX_ARCHIVE } from '../../shared/easelArchive'
import type { BoardChoice } from '../../shared/switchEasels'

type Picture = Uint8Array | null

// The originals never change within one review. Keep one converted copy of
// each selected picture, even when two boards or two objects refer to it.
export class ReviewPictures {
  private cache = new Map<number, Picture>()
  constructor(
    private readonly images: Uint8Array[],
    private readonly normalize: (bytes: Uint8Array) => Promise<Picture>,
    private readonly limit = MAX_ARCHIVE,
  ) {}

  async prepare(
    selected: Set<number>,
    signal: AbortSignal,
    progress: (index: number) => void,
  ): Promise<BoardChoice['pictures'] | 'oversize' | undefined> {
    if (signal.aborted) return
    let size = 0
    const pictures = Array<Picture>(this.images.length).fill(null)
    for (const [i, image] of this.cache) {
      if (!selected.has(i)) this.cache.delete(i)
      else {
        pictures[i] = image
        size += image?.length ?? 0
      }
    }
    let n = this.cache.size
    for (const i of selected) {
      if (this.cache.has(i)) continue
      if (signal.aborted) return
      progress(++n)
      const image = await this.normalize(this.images[i]).catch(() => null)
      if (signal.aborted) return
      size += image?.length ?? 0
      // Keep the review and let the user adjust the selection in place.
      if (size > this.limit) return 'oversize'
      this.cache.set(i, image)
      pictures[i] = image
    }
    return pictures
  }
}
