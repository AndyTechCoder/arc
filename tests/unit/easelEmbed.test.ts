import assert from 'node:assert/strict'
import test from 'node:test'
import { previewTarget, videoPlayer } from '../../src/shared/easelEmbed'
import type { EaselObject } from '../../src/shared/types'

test('players accept recognized video addresses and reconstruct only playback fields', () => {
  const id = 'AbC1234-_5z'
  const embed = 'https://www.youtube-nocookie.com/embed/' + id
  for (const address of [
    'https://m.youtube.com/watch?v=' + id + '&t=1m32s&autoplay=true',
    'https://youtube.com/shorts/' + id + '?start=92',
    'https://youtu.be/' + id + '#t=92',
    'https://www.youtube-nocookie.com/embed/' + id + '?t=92s',
  ])
    assert.equal(videoPlayer(address), embed + '?start=92')
  assert.equal(
    videoPlayer('https://vimeo.com/124/12fd4d1?t=1h02m05s'),
    'https://player.vimeo.com/video/124?h=12fd4d1#t=3725s',
  )
  assert.equal(
    videoPlayer('https://player.vimeo.com/video/321?h=3dd9aa22&loop=1'),
    'https://player.vimeo.com/video/321?h=3dd9aa22',
  )
  for (const address of [
    'https://youtube.com.example.org/watch?v=' + id,
    'javascript:void 0',
    'https://youtu.be/abcd',
    'https://user@youtube.com/embed/' + id,
    'https://vimeo.com:4433/124',
    'https://vimeo.com/hello',
    'https://www.youtube.com/results?search_query=' + id,
  ])
    assert.equal(videoPlayer(address), undefined)
})
test('only the corresponding public address or supported player can be previewed', () => {
  const item: EaselObject = {
    id: 'a',
    kind: 'link',
    x: 0,
    y: 0,
    width: 45,
    height: 23,
    href: 'https://example.net/',
    color: '#fff',
  }
  assert.equal(previewTarget(item), item.href)
  assert.equal(previewTarget({ ...item, kind: 'image' }), undefined)
  assert.equal(
    previewTarget({ ...item, kind: 'image', source: { title: 'a', url: 'https://a.org/photo' } }),
    'https://a.org/photo',
  )
  assert.equal(
    previewTarget({ ...item, embed: { type: 'video', url: 'https://vimeo.com/235' } }),
    'https://player.vimeo.com/video/235',
  )
  assert.equal(
    previewTarget({ ...item, embed: { type: 'video', url: 'https://other.invalid/posts' } }),
    undefined,
  )
  assert.equal(
    previewTarget({ ...item, href: 'file:///tmp/hello', embed: { type: 'browser' } }),
    undefined,
  )
})
