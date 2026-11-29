import { listNewsProfiles } from '@eanhl/db/queries'
import type { PlayerMeta } from './stats-table/player-label.ts'
import { withSiteNames } from './stats-table/player-label.ts'
import type { PositionData } from './stats-table/position-adapters.ts'

/**
 * Server only (reads the database). Gives the stats tables the site name of each player
 * (`player_profiles.player_name`), the name the player page heading and the contract views show.
 * A failed read leaves the names out: the tables then show the gamertag, never an error.
 */

/** Player ids of a position table set: every pill and the career lists. */
export function positionPlayerIds(positions: PositionData | undefined): number[] {
  const ids: number[] = []
  if (positions === undefined) return ids
  if (positions.current !== 'error') {
    for (const slot of Object.values(positions.current.positions)) {
      if ('rows' in slot) for (const r of slot.rows) ids.push(r.playerId)
    }
  }
  if (positions.allTime !== undefined && positions.allTime !== 'error') {
    for (const list of Object.values(positions.allTime)) {
      for (const r of list) ids.push(r.playerId)
    }
  }
  return ids
}

/** The player metadata with the site names added. Ids may repeat or be null. */
export async function withTableNames<M extends Omit<PlayerMeta, 'siteName'>>(
  meta: Record<number, M>,
  ids: readonly (number | null)[],
): Promise<Record<number, M & { siteName?: string | null }>> {
  const wanted = [...new Set(ids.filter((id): id is number => id !== null))]
  if (wanted.length === 0) return meta
  try {
    const profiles = await listNewsProfiles(wanted)
    return withSiteNames(meta, new Map([...profiles].map(([id, p]) => [id, p.name] as const)))
  } catch {
    return meta
  }
}
