import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { cardFromRosterRow } from '@/components/cards/card-adapters'
import { PregameRinkCard, type PregameCell } from '@/components/discord/pregame/pregame-rink'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { isInternalRequestRefused } from '@/lib/internal-access'
import {
  PREGAME_SKATER_SLOTS,
  parsePregameQuery,
  type PregameEntry,
  type PregameSkaterSlot,
} from '@/lib/discord/pregame'
import { loadPregameLineup, type PregameRosterRow } from './load'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * Tonight's pregame lineup: the players who answered "in", on a rink by position (3 forwards, 2
 * defense, the goalie placeholder; a bench strip under the rink for the rest). The placement is
 * `buildPregameLineup`, the same as `./lineup/route.ts`. For the discord service to screenshot
 * (#discord-pregame only); the post-game lineup (`../lineup/[matchId]`) stays as it is.
 * `?title=<game title id>&players=<id,id,...>`. A full-viewport backdrop covers the site chrome.
 * Internal: 404 without the token.
 */
export default async function DiscordPregamePage({
  searchParams,
}: {
  searchParams: Promise<{ title?: string | string[]; players?: string | string[] }>
}) {
  const h = await headers()
  if (
    isInternalRequestRefused(h) ||
    !isInternalTokenValid(h.get(INTERNAL_TOKEN_HEADER), process.env['DISCORD_INTERNAL_TOKEN'])
  ) {
    notFound()
  }
  const sp = await searchParams
  const query = parsePregameQuery(sp.title, sp.players)
  if (query === null) notFound()
  const loaded = await loadPregameLineup(query)
  if (loaded === null) notFound()
  const { lineup, summaries } = loaded

  const cell = (
    entry: PregameEntry<PregameRosterRow> | null,
    slot?: PregameSkaterSlot,
  ): PregameCell => {
    if (entry === null) return null
    if (entry.kind === 'unknown') return { kind: 'in' }
    const { player } = entry
    return {
      kind: 'card',
      front: cardFromRosterRow(player, summaries.get(player.playerId), slot).front,
    }
  }
  const slots = Object.fromEntries(
    PREGAME_SKATER_SLOTS.map((s) => [s, cell(lineup.slots[s], s)]),
  ) as Record<PregameSkaterSlot, PregameCell>
  const bench = lineup.bench.map((e) => cell(e) ?? { kind: 'in' as const })

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483647,
        background: 'var(--color-background)',
      }}
    >
      <PregameRinkCard slots={slots} bench={bench} />
    </div>
  )
}
