import type { DiscordNightCard } from '@eanhl/db/discord'
import {
  getClubMemberIds,
  listAllGameTitles,
  listNewsProfiles,
  listNightCardGames,
  listNightCardPlayers,
  listPlayerTitleTotals,
  listTitleResultsUpTo,
} from '@eanhl/db/queries'
import { buildNightCard, type NightCardTotals } from './night-card'

/**
 * Everything the night card shows for one night (active title only), read straight from the games
 * tables, not from the news fact sheet: that sheet leaves out "Leave me out" names and caps
 * milestones at 3. Null when the night has no counted game (the route answers 404). Throws on a
 * database failure; the discord service retries.
 */
export async function loadDiscordNightCard(
  night: string,
  opts: { soFar: boolean },
): Promise<DiscordNightCard | null> {
  const found = await listNightCardGames(night)
  const titleId = found[0]?.gameTitleId
  if (titleId === undefined) return null
  const games = found.filter((g) => g.gameTitleId === titleId)
  const countedIds = games.filter((g) => g.result !== 'DNF').map((g) => g.id)
  if (countedIds.length === 0) return null
  const first = games[0]!
  const last = games[games.length - 1]!

  const [players, memberIdList, titles, titleResults] = await Promise.all([
    listNightCardPlayers(countedIds),
    getClubMemberIds(),
    listAllGameTitles(),
    listTitleResultsUpTo(titleId, last.id),
  ])
  const memberIds = new Set(memberIdList)
  const humanIds = players.filter((p) => !p.aiGoalie).map((p) => p.playerId)
  const [profiles, totals] = await Promise.all([
    listNewsProfiles(humanIds),
    listPlayerTitleTotals({
      gameTitleId: titleId,
      playerIds: humanIds.filter((id) => memberIds.has(id)),
      firstMatchId: first.id,
      lastMatchId: last.id,
    }),
  ])
  const names = new Map<number, string>()
  for (const [id, profile] of profiles) if (profile.name !== null) names.set(id, profile.name)

  return buildNightCard({
    night,
    titleName: titles.find((t) => t.id === titleId)?.name ?? '',
    games,
    players,
    names,
    memberIds,
    totalsBefore: totals.before as ReadonlyMap<number, NightCardTotals>,
    totalsAfter: totals.after as ReadonlyMap<number, NightCardTotals>,
    titleResults,
    soFar: opts.soFar,
  })
}
