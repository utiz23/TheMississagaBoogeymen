import { countMatches, getClubFinalsBadges, getRecentMatches } from '@eanhl/db/queries'
import type { GameMode } from '@eanhl/db'
import { buildGameSummary } from '@/lib/game-data'
import { resolveTitleFromSlug } from '@/lib/title-resolver'
import { feedError, feedJson } from '../feed'

export const dynamic = 'force-dynamic'

const DEFAULT_PER_PAGE = 50
const MAX_PER_PAGE = 100

function positiveInt(raw: string | null, fallback: number): number | null {
  if (raw === null || raw === '') return fallback
  if (!/^\d+$/.test(raw)) return null
  const n = parseInt(raw, 10)
  return n >= 1 ? n : null
}

/**
 * One page of games for an edition, newest first — the same set the Scores
 * page lists. `next` is the path of the following page, or null on the last.
 *
 *   GET /api/v1/games?title=nhl27&mode=6s&page=1&per_page=50
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const titleParam = params.get('title') ?? undefined
  const modeParam = params.get('mode')
  const page = positiveInt(params.get('page'), 1)
  const perPage = positiveInt(params.get('per_page'), DEFAULT_PER_PAGE)

  if (modeParam !== null && modeParam !== '6s' && modeParam !== '3s') {
    return feedError(400, 'mode must be 6s or 3s (or left out for both).')
  }
  if (page === null) return feedError(400, 'page must be a whole number, 1 or more.')
  if (perPage === null || perPage > MAX_PER_PAGE) {
    return feedError(400, `per_page must be a whole number from 1 to ${MAX_PER_PAGE.toString()}.`)
  }
  const mode: GameMode | null = modeParam

  try {
    const resolved = await resolveTitleFromSlug(titleParam, { liveOnly: true })
    if (resolved.kind === 'invalid') {
      const valid = resolved.allTitles.filter((t) => t.isLive).map((t) => t.slug)
      return feedError(400, 'Unknown title.', { valid_titles: valid })
    }
    if (resolved.kind === 'empty') return feedError(404, 'No game titles are configured.')
    const title = resolved.resolved.gameTitle

    const [total, rows] = await Promise.all([
      countMatches({ gameTitleId: title.id, gameMode: mode }),
      getRecentMatches({
        gameTitleId: title.id,
        gameMode: mode,
        limit: perPage,
        offset: (page - 1) * perPage,
      }),
    ])
    const finals = await getClubFinalsBadges(rows.map((m) => m.id))
    const totalPages = Math.max(1, Math.ceil(total / perPage))

    const pagePath = (p: number) => {
      const q = new URLSearchParams({ title: title.slug })
      if (mode !== null) q.set('mode', mode)
      q.set('page', p.toString())
      q.set('per_page', perPage.toString())
      return `/api/v1/games?${q.toString()}`
    }

    return feedJson({
      title: title.slug,
      mode,
      page,
      per_page: perPage,
      total,
      total_pages: totalPages,
      next: page < totalPages ? pagePath(page + 1) : null,
      games: rows.map((m) => buildGameSummary(m, title.slug, finals.has(m.id))),
    })
  } catch {
    return feedError(503, 'Unable to load data right now.')
  }
}
