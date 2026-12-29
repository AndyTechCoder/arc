import { readFile } from 'node:fs/promises'

// Real VP8 video with no audio. The tests exercise decoding, playback and
// looping, so avoid depending on a second real-time canvas encoder during
// startup. See ../fixtures/movies/create.sh to reproduce all three clips.
export function movieFixture(kind: 'hues' | 'long' | 'wide' = 'hues') {
  return readFile(new URL('../fixtures/movies/' + kind + '.webm', import.meta.url))
}
