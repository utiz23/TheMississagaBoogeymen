// Server-side reads for the Three Stars module's player cards. The same data
// the roster depth chart builds its cards from (app/roster/page.tsx): who is
// a team member, the roster rows and the card progress. Read-only.

import { FIRST_CARD_RELEASE_ORDER } from '@eanhl/db/cards'
import {
  getCardProgressForPlayers,
  getClubMemberIds,
  getEARoster,
  getRosterCarryOvers,
} from '@eanhl/db/queries'
import type { TopPerformer } from '@/lib/match-recap'
import { NO_STAR_CARD_DATA, type StarCardData } from '@/lib/three-stars'

/**
 * Card data for a game's stars (the first three of `starsForMatch`).
 *
 * No read at all when no star is one of our players with a player record
 * (three opponent stars). Else four reads at the same time. Each read can fail
 * alone: a failed read only makes the cards plainer (plain card, name from the
 * gamertag), it never hides the module.
 *
 * Members are `getClubMemberIds`: team members present and past, and the two
 * AI goalies, who have a roster row and a card as every member has.
 *
 * Which card: the roster's rule. For a title with season cards
 * (`releaseOrder` from FIRST_CARD_RELEASE_ORDER) the player's card of the
 * game's title; for an older title his newest card. The look (theme, tier,
 * badge) is the one at the time the page is rendered, not the one on game day.
 * /games/[id] is `revalidate = false`, so a cached page keeps the look of its
 * first render. Accepted for now (task 2026-12-06-three-stars-podium).
 */
export async function loadStarCardData(
  gameTitle: { id: number; releaseOrder: number | null },
  performers: readonly Pick<TopPerformer, 'side' | 'playerId'>[],
): Promise<StarCardData> {
  const ourIds = performers
    .slice(0, 3)
    .flatMap((p) => (p.side === 'bgm' && p.playerId !== null ? [p.playerId] : []))
  if (ourIds.length === 0) return NO_STAR_CARD_DATA

  const cardTitleId =
    (gameTitle.releaseOrder ?? 0) >= FIRST_CARD_RELEASE_ORDER ? gameTitle.id : undefined
  const noCards: Awaited<ReturnType<typeof getCardProgressForPlayers>> = new Map()
  const [members, roster, carryOvers, cardProgress] = await Promise.all([
    safe(() => getClubMemberIds(), []),
    safe(() => getEARoster(gameTitle.id), []),
    safe(() => getRosterCarryOvers(gameTitle.id), []),
    safe(() => getCardProgressForPlayers(ourIds, cardTitleId), noCards),
  ])
  return {
    memberIds: new Set(members),
    // The title's own row wins over a carry-over row of the same player.
    rosterById: new Map([...carryOvers, ...roster].map((r) => [r.playerId, r])),
    cardProgress,
  }
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch {
    return fallback
  }
}
