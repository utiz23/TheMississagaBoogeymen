/** Words and money for pretend contracts. Pure; shared by every page that shows a deal. */

export type ContractTypeId = 'entry-level' | 'two-way' | 'one-way'

export const PRETEND_LINE = 'Pretend contracts, for fun. Set by the GM.'
export const PRETEND_TAG = 'Pretend · set by the GM'

/**
 * The type as people read it. "2-way deal", not "two-way": the archetype pill TWO-WAY FWD would
 * clash. Entry-level and one-way stay as written. Pages that want capitals use CSS `uppercase`.
 */
export function typeLabel(type: ContractTypeId): string {
  switch (type) {
    case 'entry-level':
      return 'Entry-level'
    case 'two-way':
      return '2-way deal'
    case 'one-way':
      return 'One-way'
  }
}

/** $850K, $1.1M, $6.25M, $10M. Whole dollars in; the steps are $25K so three decimals at most. */
export function formatCapHit(dollars: number): string {
  if (!Number.isFinite(dollars) || dollars <= 0) return '—'
  if (dollars < 1_000_000) return `$${String(Math.round(dollars / 1000))}K`
  const trimmed = (dollars / 1_000_000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `$${trimmed}M`
}

/** The type with the entry-level rule spelled out: entry-level deals are always two-way. */
export function typeDetail(type: ContractTypeId): string {
  return type === 'entry-level' ? 'Entry-level (2-way)' : typeLabel(type)
}

/** "1 season" / "3 seasons" (tables, sentences). A term counts club seasons. */
export function termShort(seasons: number): string {
  return `${String(seasons)} ${seasons === 1 ? 'season' : 'seasons'}`
}

/** "1 szn" / "3 szn" (the narrow places on the player card). */
export function termCompact(seasons: number): string {
  return `${String(seasons)} szn`
}

/** Same as `termShort` (sentences). */
export function termLong(seasons: number): string {
  return termShort(seasons)
}

/** "$ per point" for the table: cap hit over points, as $7.1K / $1.2M. Null when points are 0 or missing. */
export function formatPerPoint(capHit: number, points: number | null): string | null {
  if (points === null || !Number.isFinite(points) || points <= 0) return null
  const per = capHit / points
  if (per >= 1_000_000) return `$${(per / 1_000_000).toFixed(2)}M`
  if (per >= 100_000) return `$${String(Math.round(per / 1000))}K`
  return `$${(per / 1000).toFixed(1)}K`
}

/**
 * The name of the title `offset` releases after `name`: "NHL 27" + 1 = "NHL 28". The later titles
 * are not in the database yet, so the name is built from the trailing number. Null when the name
 * has none.
 */
export function titleNameOffset(name: string, offset: number): string | null {
  const m = /^(.*?)(\d+)$/.exec(name.trim())
  if (m === null) return null
  return `${m[1] ?? ''}${String(Number(m[2]) + offset)}`
}
