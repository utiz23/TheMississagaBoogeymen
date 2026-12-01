import {
  getClubFinalsBadges,
  getMatchById,
  getOpponentPlayerMatchStats,
  getPlayerMatchStats,
  listAllGameTitles,
} from '@eanhl/db/queries'
import { buildGameDetail } from '@/lib/game-data'
import { feedError, feedJson } from '../../feed'

export const dynamic = 'force-dynamic'

/**
 * Full team stats for one game, both sides, as one flat JSON object.
 * The same object is embedded in the game page (`<script id="game-data">`).
 *
 *   GET /api/v1/games/3208
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id: idStr } = await params
  if (!/^\d+$/.test(idStr)) return feedError(400, 'Game id must be a whole number.')
  const id = parseInt(idStr, 10)

  try {
    const match = await getMatchById(id)
    if (!match) return feedError(404, 'No game with this id.')
    const [titles, bgmRows, oppRows, finals] = await Promise.all([
      listAllGameTitles(),
      getPlayerMatchStats(match.id),
      getOpponentPlayerMatchStats(match.id),
      getClubFinalsBadges([match.id]),
    ])
    const slug = titles.find((t) => t.id === match.gameTitleId)?.slug ?? ''
    return feedJson(buildGameDetail(match, slug, finals.has(match.id), bgmRows, oppRows))
  } catch {
    return feedError(503, 'Unable to load data right now.')
  }
}
