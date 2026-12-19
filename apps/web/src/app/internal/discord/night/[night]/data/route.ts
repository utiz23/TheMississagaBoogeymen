import { NextResponse } from 'next/server'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { internalRouteRefusal } from '@/lib/internal-access'
import { loadDiscordNightCard } from '@/lib/discord/load-night-card'
import { parseNightParam } from '@/lib/discord/night-card'

export const dynamic = 'force-dynamic'

const notFound = () => new NextResponse('Not Found', { status: 404 })

/**
 * The night card's numbers as JSON (`DiscordNightCard`, parsed by the discord service with
 * `parseDiscordNightCard`). 404 without the service token, for a bad night key and for a night with
 * no counted game. `?soFar=1` marks a night that is not over.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ night: string }> },
): Promise<Response> {
  const refused = internalRouteRefusal(request)
  if (refused) return refused
  if (
    !isInternalTokenValid(
      request.headers.get(INTERNAL_TOKEN_HEADER),
      process.env['DISCORD_INTERNAL_TOKEN'],
    )
  ) {
    return notFound()
  }
  const night = parseNightParam((await params).night)
  if (night === null) return notFound()
  const soFar = new URL(request.url).searchParams.get('soFar') === '1'
  const card = await loadDiscordNightCard(night, { soFar })
  if (card === null) return notFound()
  return NextResponse.json(card, { headers: { 'cache-control': 'no-store' } })
}
