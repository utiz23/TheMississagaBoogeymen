// Test support (talk v3): a generator of broken model answers for the hard-limit checks. The
// property tests (`limits.test.ts`) and the simulator's fake model (`sim/model.ts`, mode `fuzz`)
// use it. The service never calls it.

/**
 * Deals no honest model would send: far outside the range, below zero, off the step, a broken
 * term, a wrong contract type, the same term twice, too many deals, and things that are no deal.
 */
export function fuzzOffers(rand: () => number): unknown {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T
  const shape = rand()
  if (shape < 0.05) return 'two deals'
  if (shape < 0.1) return null
  const n = Math.floor(rand() * 5)
  const out: unknown[] = []
  for (let i = 0; i < n; i++) {
    const kind = rand()
    if (kind < 0.08) {
      out.push(pick([null, 7, 'deal', [], {}]))
      continue
    }
    out.push({
      capHit: pick([
        Math.round(rand() * 40_000_000),
        Math.round(rand() * 25_000_000 * 4) / 4,
        -1_000_000,
        0,
        1e12,
        850_000,
        20_800_000,
        Math.round(rand() * 800) * 25_000,
        '12000000',
        null,
      ]),
      seasons: pick([1, 2, 3, 4, 5, 6, 7, 0, 8, -1, 2.5, 99, '3', null]),
      contractType: pick(['one-way', 'two-way', 'entry-level', 'PTO', 5]),
    })
  }
  return out
}
