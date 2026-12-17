import type { Stage } from '../tour/stage'
import beach from './beach.jpg'
import atrium from './atrium.jpg'
import hedge from './hedge.jpg'
import desert from './desert.jpg'
import sky from './sky.jpg'
import kitchen from './kitchen.jpg'
import bowls from './bowls.jpg'
import plates from './plates.jpg'
import house from './house.jpg'
import concrete from './concrete.jpg'

export const pictures = { beach, atrium, hedge, desert, sky, kitchen, bowls, plates, house, concrete }
export type Images = Record<keyof typeof pictures, HTMLImageElement>
export type Canvas = Stage<Images>
