import { internalRouteRefusal } from '@/lib/internal-access'
import { authOf } from '@/lib/front-office/http'
import { handleCapSheet } from '@/lib/front-office/cap-sheet'
import { loadCapSheetInput } from '@/lib/front-office/load'

export const dynamic = 'force-dynamic'

/**
 * The cap sheet Dot reads (front office design 8.2): payroll, cap, space, payroll by coming
 * season and the running approved deals. Internal: 404 without the service token, 503 when a read
 * fails or no season is running.
 */
export async function GET(request: Request): Promise<Response> {
  const refused = internalRouteRefusal(request)
  if (refused) return refused
  return handleCapSheet(authOf(request), { load: loadCapSheetInput })
}
