import { NextResponse } from 'next/server'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { internalRouteRefusal } from '@/lib/internal-access'
import { loadDiscordUnlock } from '@/lib/discord/load-unlock'

export const dynamic = 'force-dynamic'

const notFound = () => new NextResponse('Not Found', { status: 404 })

/**
 * Discord message data for one unlock. 404 without the service token; when
 * the unlock doesn't count any more, 200 { skip } — explicit, so the poster
 * never mistakes a 404 (old image, bad token) for a skip.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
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
  const { eventId } = await params
  const id = Number.parseInt(eventId, 10)
  if (!Number.isSafeInteger(id) || id <= 0) return notFound()
  const loaded = await loadDiscordUnlock(id)
  if (!loaded) {
    return NextResponse.json(
      { skip: 'nothing to show' },
      { headers: { 'cache-control': 'no-store' } },
    )
  }
  return NextResponse.json(loaded.data, { headers: { 'cache-control': 'no-store' } })
}
