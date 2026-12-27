import type { Size } from 'electron'
import { littleMinimum } from '../shared/littleFrame'
import type { LibraryDB } from './storage'

const key = 'littleWindowSize'
const pending = new WeakMap<LibraryDB, Size>()

// CGSize can be saved as a pair of numbers, an AppKit size string, or
// a pair of named fields. A window frame is not a size. Never reuse an
// origin, a screen identifier or a partial pair on another display.
export function readLittleSize(value: unknown): Size | undefined {
  let width: unknown, height: unknown
  if (typeof value === 'string' && value.length <= 64) {
    const pair = /^\s*\{\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\}\s*$/.exec(value)
    if (!pair) return
    width = Number(pair[1])
    height = Number(pair[2])
  } else if (Array.isArray(value) && value.length === 2) {
    ;[width, height] = value
  } else if (
    value &&
    typeof value === 'object' &&
    Object.keys(value).length === 2 &&
    Object.hasOwn(value, 'width') &&
    Object.hasOwn(value, 'height')
  ) {
    ;({ width, height } = value as Record<string, unknown>)
  }
  if (
    typeof width === 'number' &&
    width >= littleMinimum.width &&
    width <= 16384 &&
    typeof height === 'number' &&
    height >= littleMinimum.height &&
    height <= 16384
  )
    return { width: Math.round(width), height: Math.round(height) }
  return undefined
}

export function preferredLittleSize(db: LibraryDB) {
  return pending.get(db) ?? db.get<Size | null>(key, null)
}

export function saveLittleSize(db: LibraryDB, size: Size) {
  db.put(key, size)
  pending.delete(db)
}

// Use a resize immediately when opening a second panel. A newer resize
// or a completed switch makes the first panel's delayed write obsolete.
export function deferLittleSize(db: LibraryDB, size: Size) {
  pending.set(db, size)
  return () => {
    if (pending.get(db) === size) saveLittleSize(db, size)
  }
}
