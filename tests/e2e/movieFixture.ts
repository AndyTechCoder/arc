import { readFile } from 'node:fs/promises'

// VP8 video, silent except for playing.webm. Test decoding, playback and
// looping, so avoid depending on a second real-time canvas encoder during
// startup. See ../fixtures/movies/create.sh to reproduce the clips.
export function movieFixture(kind: 'hues' | 'long' | 'wide' | 'playing' = 'hues') {
  return readFile(new URL('../fixtures/movies/' + kind + '.webm', import.meta.url))
}
