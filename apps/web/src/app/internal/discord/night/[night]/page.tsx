import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { NightCardView } from '@/components/discord/night/night-card'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { isInternalRequestRefused } from '@/lib/internal-access'
import { loadDiscordNightCard } from '@/lib/discord/load-night-card'
import { parseNightParam } from '@/lib/discord/night-card'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

/**
 * The night card for one night (`YYYY-MM-DD`, America/Edmonton evening): the record, the results, the
 * top scorers and the milestones on one picture, for the discord service to screenshot (#discord-night
 * only). `?soFar=1` marks a night that is not over. A full-viewport backdrop covers the site chrome.
 * Internal: 404 without the token, and for a night with no counted game.
 */
export default async function DiscordNightPage({
  params,
  searchParams,
}: {
  params: Promise<{ night: string }>
  searchParams: Promise<{ soFar?: string | string[] }>
}) {
  const h = await headers()
  if (
    isInternalRequestRefused(h) ||
    !isInternalTokenValid(h.get(INTERNAL_TOKEN_HEADER), process.env['DISCORD_INTERNAL_TOKEN'])
  ) {
    notFound()
  }
  const night = parseNightParam((await params).night)
  if (night === null) notFound()
  const soFar = (await searchParams).soFar === '1'
  const card = await loadDiscordNightCard(night, { soFar })
  if (card === null) notFound()

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2147483647,
        background: 'var(--color-background)',
      }}
    >
      <NightCardView card={card} />
    </div>
  )
}
