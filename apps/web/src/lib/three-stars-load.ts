// Server-side reads for the Three Stars module's player cards. The same data
// the Discord lineup image loads (lib/discord/load-game-result.ts): who is a
// team member, the roster rows and the card progress. Read-only.

import {
  getCardProgressForPlayers,
  getEARoster,
  getRosterCarryOvers,
  listRosterMenuMembers,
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
 * Members are `listRosterMenuMembers`: the team members with a player page,
 * present and past, WITHOUT the AI goalies. The AI goalies are members for
 * page links, but on this module they get the plain card.
 *
 * The card look (theme, tier, badge) is the player's newest card at the time
 * the page is rendered, not the card he had on game day. /games/[id] is
 * `revalidate = false`, so a cached page keeps the look of its first render.
 * Accepted for now (task 2026-12-06-three-stars-podium).
 */
export async function loadStarCardData(
  gameTitleId: number,
  performers: readonly Pick<TopPerformer, 'side' | 'playerId'>[],
): Promise<StarCardData> {
  const ourIds = performers
    .slice(0, 3)
    .flatMap((p) => (p.side === 'bgm' && p.playerId !== null ? [p.playerId] : []))
  if (ourIds.length === 0) return NO_STAR_CARD_DATA

  const noCards: Awaited<ReturnType<typeof getCardProgressForPlayers>> = new Map()
  const [members, roster, carryOvers, cardProgress] = await Promise.all([
    safe(() => listRosterMenuMembers(gameTitleId), []),
    safe(() => getEARoster(gameTitleId), []),
    safe(() => getRosterCarryOvers(gameTitleId), []),
    safe(() => getCardProgressForPlayers(ourIds), noCards),
  ])
  return {
    memberIds: new Set(members.map((m) => m.id)),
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
