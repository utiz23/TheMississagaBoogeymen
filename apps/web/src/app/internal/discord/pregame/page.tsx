import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { getCardProgressForPlayers, getEARoster, getRosterCarryOvers } from '@eanhl/db/queries'
import { PlayerCardCompact } from '@/components/cards/player-card-compact'
import { cardFromRosterRow } from '@/components/cards/card-adapters'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { parsePregameQuery, pregameColumns } from '@/lib/discord/pregame'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * Tonight's pregame lineup: the players who answered "in", each on their normal compact card (no
 * game stats; there is no game yet). For the discord service to screenshot (#discord-pregame
 * only), the same way as the post-game lineup (`../lineup/[matchId]`, which stays as it is).
 * `?title=<game title id>&players=<id,id,...>`. A full-viewport backdrop covers the site chrome.
 * Internal: 404 without the token.
 */
export default async function DiscordPregamePage({
  searchParams,
}: {
  searchParams: Promise<{ title?: string | string[]; players?: string | string[] }>
}) {
  const h = await headers()
  if (!isInternalTokenValid(h.get(INTERNAL_TOKEN_HEADER), process.env['DISCORD_INTERNAL_TOKEN'])) {
    notFound()
  }
  const sp = await searchParams
  const query = parsePregameQuery(sp.title, sp.players)
  if (query === null) notFound()

  const [roster, carryOvers, summaries] = await Promise.all([
    getEARoster(query.titleId),
    getRosterCarryOvers(query.titleId),
    getCardProgressForPlayers(query.playerIds, query.titleId),
  ])
  const rosterById = new Map([...roster, ...carryOvers].map((r) => [r.playerId, r]))
  const slots = query.playerIds.map((playerId) => {
    const row = rosterById.get(playerId)
    return {
      playerId,
      card: row ? cardFromRosterRow(row, summaries.get(playerId)) : null,
    }
  })
  if (slots.every((s) => s.card === null)) notFound()

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483647,
        background: 'var(--color-background)',
      }}
    >
      <div
        id="discord-pregame"
        style={{
          display: 'inline-grid',
          gridTemplateColumns: `repeat(${String(pregameColumns(slots.length))}, ${String(CARD_W)}px)`,
          gap: 12,
          padding: 12,
        }}
      >
        {slots.map((slot) => (
          <div key={slot.playerId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {slot.card ? (
              <PlayerCardCompact card={slot.card.front} size="medium" />
            ) : (
              <div
                style={{
                  width: CARD_W,
                  height: CARD_H,
                  border: '1px dashed var(--color-border)',
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-fg-4, #7a7778)',
                  letterSpacing: '0.15em',
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                IN
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Compact "medium" card size (player-card-compact.css), the same as the post-game lineup. */
const CARD_W = 176
const CARD_H = 252
