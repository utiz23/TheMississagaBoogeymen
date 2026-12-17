import { internalRouteRefusal } from '@/lib/internal-access'
import { authOf } from '@/lib/front-office/http'
import { handleFairDeal } from '@/lib/front-office/fair-deal'
import { loadFairDeal } from '@/lib/front-office/load'

export const dynamic = 'force-dynamic'

/**
 * The frozen fair deal of one member (front office design 5.1): the `Snapshot` the service stores
 * when talks open. Internal: 404 without the service token, for an AI player, a non-member and a
 * player with no approved deal; 503 when a read fails. PRIVATE: never public, never in a prompt.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ playerId: string }> },
): Promise<Response> {
  const refused = internalRouteRefusal(request)
  if (refused) return refused
  const { playerId } = await params
  return handleFairDeal(authOf(request), playerId, { load: loadFairDeal, now: () => new Date() })
}
