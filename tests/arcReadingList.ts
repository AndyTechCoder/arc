import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire'
import { join } from 'node:path'
import { logDatabase } from './levelLog'

const field = WireType.LengthDelimited
const stamp = WireType.Varint
export const savedStory = 'https://reading.example.org/poetry#spring'
export const nextStory = 'https://reading.example.org/sketch'
export const savedTime = 1716878922679

function entry(url: string, title: string, status = 2, readChange = 0, titleChange = 0) {
  const start = BigInt(savedTime) * 1000n
  const writer = new BinaryWriter()
    .tag(1, field)
    .string(url)
    .tag(2, field)
    .string(title)
    .tag(3, field)
    .string(url)
    .tag(4, stamp)
    .int64(start)
    .tag(5, stamp)
    .int64(start + BigInt(readChange))
    .tag(6, stamp)
    .int32(status)
    .tag(8, field)
    .string('unrelated/offline-content.html')
    .tag(12, stamp)
    .int64(start + BigInt(titleChange))
    .tag(17, stamp)
    .int32(130)
  if (status === 1) writer.tag(11, stamp).int64(start + BigInt(readChange))
  return Buffer.from(writer.finish())
}

export function addReadingLists(root: string, broken = false) {
  const where = (name: string) => join(root, 'User Data', name, 'Sync Data', 'LevelDB')
  const local = 'reading_list-dt-',
    account = 'A-' + local
  const deleted = 'https://removed.example.org/'
  const work = 'https://work.example.org/paper'
  const personal: [string, Buffer?][] = [
    [local + savedStory, entry(savedStory, 'Early draft')],
    [local + savedStory, entry(savedStory, 'Haru · 春', 0, 2000, 3529)],
    [account + savedStory, entry(savedStory, 'Earlier title', 1, 2517, 3500)],
    [local + nextStory, entry(nextStory, 'Sketches')],
    [local + deleted, entry(deleted, 'Removed')],
    [local + deleted],
    [account + nextStory, entry(nextStory, 'Old account copy', 1)],
    [account + nextStory],
    ['reading_list-md-' + work, entry(work, 'Unrelated metadata')],
    ['preferences-dt-' + work, entry(work, 'Unrelated setting')],
  ]
  if (broken)
    personal.push(
      [local + 'https://broken.example/', Buffer.of(18, 255, 255)],
      [account + work, entry(nextStory, 'Wrong record')],
      [local + 'file:///tmp/article', entry('file:///tmp/article', 'Local')],
      [local + deleted, entry(deleted, 'Invalid state', 4)],
    )
  logDatabase(where('Default'), personal)
  logDatabase(where('Profile 2'), [
    [local + savedStory, entry(savedStory, 'Work copy', 0)],
    [account + work, entry(work, 'Research draft', 1, 3200)],
  ])
  return where('Default')
}
