import { headingName } from '../../../lib/format.ts'

export interface PlayerMeta {
  /** The site name (`player_profiles.player_name`), null or blank when the player has none. */
  siteName?: string | null
  jerseyNumber: number | null
  preferredPosition: string | null
  position: string | null
  lastSeenIso: string | null
}

const POSITION_ABBR: Record<string, string> = {
  center: 'C',
  leftWing: 'LW',
  rightWing: 'RW',
  defenseMen: 'D',
  leftDefenseMen: 'LD',
  rightDefenseMen: 'RD',
  goalie: 'G',
}

/** Map a stored position to its abbreviation; unknown values pass through, blank → null. */
export function abbreviatePosition(pos: string | null | undefined): string | null {
  if (pos === null || pos === undefined || pos === '') return null
  return POSITION_ABBR[pos] ?? pos
}

/** Jersey (`#85`) and position for the second line under the name. Prefers preferredPosition. */
export function playerSubline(
  meta: PlayerMeta | undefined,
  fallbackPosition: string | null,
): { jersey: string | null; pos: string | null } {
  const jersey = meta?.jerseyNumber != null ? `#${meta.jerseyNumber.toString()}` : null
  const pos = abbreviatePosition(meta?.preferredPosition ?? meta?.position ?? fallbackPosition)
  return { jersey, pos }
}

/** Accessible title text: name, jersey, last-known position, last local capture. */
export function playerTooltip(
  meta: PlayerMeta | undefined,
  gamertag: string,
  fallbackPosition: string | null,
): string {
  const { jersey, pos } = playerSubline(meta, fallbackPosition)
  const parts: string[] = [gamertag]
  if (jersey !== null) parts.push(jersey)
  if (pos !== null) parts.push(`${pos} (last known position)`)
  if (meta?.lastSeenIso != null) parts.push(`Last locally captured ${meta.lastSeenIso}`)
  return parts.join(' · ')
}

const NO_META: Omit<PlayerMeta, 'siteName'> = {
  jerseyNumber: null,
  preferredPosition: null,
  position: null,
  lastSeenIso: null,
}

/**
 * The name a table row shows: what the player page heading shows (`headingName` of the profile
 * name), else the gamertag. The gamertag stays in the row tooltip.
 */
export function tableName(meta: PlayerMeta | undefined, gamertag: string): string {
  const site = meta?.siteName?.trim() ?? ''
  return site === '' ? gamertag : headingName(site)
}

/**
 * Adds the site names to the per-player metadata. A player with a name but no metadata row gets an
 * empty one, so the name still shows. Input is not changed.
 */
export function withSiteNames<M extends Omit<PlayerMeta, 'siteName'>>(
  meta: Record<number, M>,
  names: ReadonlyMap<number, string | null>,
): Record<number, M & { siteName?: string | null }> {
  const out: Record<number, M & { siteName?: string | null }> = { ...meta }
  for (const [id, name] of names) {
    if (name === null || name.trim() === '') continue
    const base = out[id] ?? (NO_META as M)
    out[id] = { ...base, siteName: name }
  }
  return out
}
