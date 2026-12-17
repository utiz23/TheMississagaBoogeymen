import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from '@/lib/discord/internal-token'
import { internalRouteRefusal } from '@/lib/internal-access'
import { parsePregameQuery, pregameLineupJson } from '@/lib/discord/pregame'
import { loadPregameLineup, pregameDisplayName } from '../load'

export const dynamic = 'force-dynamic'

/**
 * Who starts where tonight: the same placement as the pregame card (`../page.tsx`), as JSON for
 * the post text. `?title=<game title id>&players=<id,id,...>`. Internal: 404 without the token.
 * Read-only.
 */
export async function GET(req: Request): Promise<Response> {
  const notFound = () => new Response('Not found', { status: 404 })
  const refused = internalRouteRefusal(req)
  if (refused) return refused
  if (
    !isInternalTokenValid(
      req.headers.get(INTERNAL_TOKEN_HEADER),
      process.env['DISCORD_INTERNAL_TOKEN'],
    )
  ) {
    return notFound()
  }
  const params = new URL(req.url).searchParams
  const query = parsePregameQuery(
    params.get('title') ?? undefined,
    params.get('players') ?? undefined,
  )
  if (query === null) return notFound()
  const loaded = await loadPregameLineup(query)
  if (loaded === null) return notFound()
  return Response.json(pregameLineupJson(loaded.lineup, pregameDisplayName), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
