import { addDays, startOfDay } from 'date-fns'
import type { StatsRange } from './types'

const DAY_MS = 86_400_000

export interface RangeWindow {
  start: number
  end: number
  chunkDays: number
  horizonDays: number
}

export function rangeWindow(range: StatsRange, now = new Date()): RangeWindow {
  const end = now.getTime()
  if (range === 'month') {
    return { start: addLocalDays(now, -30).getTime(), end, chunkDays: 1, horizonDays: 31 }
  }
  if (range === 'year') {
    return { start: addLocalDays(now, -364).getTime(), end, chunkDays: 7, horizonDays: 365 }
  }
  return { start: 0, end, chunkDays: 30, horizonDays: 365 }
}

/** A calendar day number remains consecutive across daylight-saving changes. */
export function localDay(at: number): number {
  const offset = new Date(at).getTimezoneOffset() * 60_000
  return Math.floor((at - offset) / DAY_MS)
}

export function dayOffset(at: number, from: Date): number {
  return localDay(at) - localDay(from.getTime())
}

export function addLocalDays(from: Date, days: number): Date {
  return addDays(startOfDay(from), days)
}
