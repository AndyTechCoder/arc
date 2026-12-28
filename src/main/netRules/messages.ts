import type { FramePolicy } from './policy'
import type { RequestFacts } from './match'
import type { Resource, PackageRules } from './lists'
export type Instruction =
  | { op: 'load'; info: PackageRules }
  | { op: 'drop' | 'dynamic' }
  | { op: 'static'; sets: Resource[] }
  | { op: 'session'; rules: unknown }
export type Work =
  { key: number; instruction: Instruction } | { request: RequestFacts; frames: RequestFacts[] }
export type Reply = {
  sequence: number
  size?: number
  headers?: [string, boolean][]
  editsFrames?: boolean
  additions?: { key: number; count: number; policies: FramePolicy[] }[]
  blocked?: number[]
  redirects?: { key: number; url: string }[]
}
