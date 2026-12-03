/**
 * A movable clock for the simulator (design 12.2). Time moves only when a step moves it, so a run
 * is the same on every machine. The talk code reads `now()` from its dependencies; nothing in the
 * simulator reads the wall clock for a decision (latency is measured with the wall clock but never
 * decides anything).
 */

export const HOUR_MS = 3_600_000
export const DAY_MS = 24 * HOUR_MS

export interface SimClock {
  now(): Date
  /** Move forward (never back). */
  advanceMs(ms: number): void
  advanceHours(h: number): void
  set(iso: string): void
}

export function createClock(startIso: string): SimClock {
  let t = Date.parse(startIso)
  if (!Number.isFinite(t)) throw new RangeError(`createClock: bad start ${startIso}`)
  return {
    now: () => new Date(t),
    advanceMs(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError('the clock never moves back')
      t += ms
    },
    advanceHours(h) {
      this.advanceMs(h * HOUR_MS)
    },
    set(iso) {
      const n = Date.parse(iso)
      if (!Number.isFinite(n)) throw new RangeError(`clock: bad time ${iso}`)
      t = n
    },
  }
}

/** A small seeded generator (mulberry32): every random choice of a run comes from here. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
