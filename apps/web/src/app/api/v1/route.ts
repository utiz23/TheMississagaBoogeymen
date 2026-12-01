import { countMatches, listAllGameTitles } from '@eanhl/db/queries'
import { FEED_VERSION, FIELD_NOTES } from '@/lib/game-data'
import { switcherTitles } from '@/lib/title-resolver'
import { feedError, feedJson } from './feed'

export const dynamic = 'force-dynamic'

/**
 * Index of the public data feed: the editions with game counts, the
 * endpoints, and a field dictionary.
 */
export async function GET(): Promise<Response> {
  try {
    const all = await listAllGameTitles()
    const live = switcherTitles(all).filter((t) => t.isLive)
    const titles = await Promise.all(
      live.map(async (t) => ({
        slug: t.slug,
        name: t.name,
        games: await countMatches({ gameTitleId: t.id }),
        games_6s: await countMatches({ gameTitleId: t.id, gameMode: '6s' }),
        games_3s: await countMatches({ gameTitleId: t.id, gameMode: '3s' }),
      })),
    )
    return feedJson({
      feed_version: FEED_VERSION,
      about:
        'Read-only team stats for The Boogeymen (EASHL club). The same numbers as the game pages. Please wait about 1 second between requests.',
      titles,
      endpoints: {
        list: '/api/v1/games?title=<slug>&mode=<6s|3s>&page=<n>&per_page=<1-100>',
        game: '/api/v1/games/<game_id>',
        in_page: 'Each /games/<game_id> page also embeds the game JSON in <script id="game-data">.',
      },
      fields: FIELD_NOTES,
    })
  } catch {
    return feedError(503, 'Unable to load data right now.')
  }
}
