import type { PlayerPartner, PlayerPartners } from '@eanhl/db/queries'

/**
 * Text and rules of the Partners sheet (PRT) on the player page. Pure, so a test can run it.
 * The numbers come from `getPlayerPartners` (`packages/db/src/queries/chemistry-partners.ts`);
 * nothing here computes a new rate.
 */

/** Counted games a rate needs on its side (the same number the query uses). */
export const PARTNERS_RATE_MIN_GAMES = 10

/** Points a game, two decimals: "1.52". */
export function formatPerGame(value: number): string {
  return value.toFixed(2)
}

/** The record together: wins, losses, overtime losses ("86–43–7"). DNF games are not in it. */
export function formatPartnerRecord(p: Pick<PlayerPartner, 'wins' | 'losses' | 'otl'>): string {
  return `${p.wins.toString()}–${p.losses.toString()}–${p.otl.toString()}`
}

/** The text of the "without" side: a rate, or a dash with the reason. */
export function withoutText(p: Pick<PlayerPartner, 'gamesWithout' | 'pointsPerGameWithout'>): {
  value: string
  note: string
} {
  if (p.pointsPerGameWithout === null) {
    return {
      value: '—',
      note:
        p.gamesWithout === 0
          ? 'no games without him'
          : `too few games (${p.gamesWithout.toString()} without him)`,
    }
  }
  return { value: formatPerGame(p.pointsPerGameWithout), note: `${p.gamesWithout.toString()} GP` }
}

/** The baseline line on top of the sheet. Null when the sheet must not show. */
export function baselineText(partners: PlayerPartners): string | null {
  if (partners.pointsPerGame === null) return null
  return `${formatPerGame(partners.pointsPerGame)} points a game over ${partners.games.toString()} games`
}

/**
 * Whether the sheet shows (and the rail lists it): the player has 10+ counted games and at
 * least one partner with 10+ games together.
 */
export function shouldShowPartners(partners: PlayerPartners | null): partners is PlayerPartners {
  return (
    partners !== null && partners.games >= PARTNERS_RATE_MIN_GAMES && partners.partners.length > 0
  )
}
