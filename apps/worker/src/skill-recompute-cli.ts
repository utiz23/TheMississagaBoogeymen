/**
 * pnpm --filter @eanhl/worker skill-recompute --title <slug> [--new-version] [--dry-run]
 *
 * The skill scores of one title (task skill-store; plan Task 5). Prints the connected database first
 * (as `card-recompute` does): check it before trusting a write.
 *
 *   --new-version   builds the comparison group from the saved games (stops when a position has fewer
 *                   than 100 opponent lines), makes a new version, stores every game and the Overalls
 *                   under it, and only then makes it active; last, stores any game that came in meanwhile.
 *   (without it)    calculates the active version (or the earlier title's) again. With none, it stops.
 *   --dry-run       calculates in memory, prints the ranking with parts, games and shared ranks, and
 *                   per ranked player the points behind each part and the Overall (the profile of
 *                   the player page), and writes nothing. With --new-version it reads no skill table,
 *                   so it also works before migrations 0097 and 0098 exist.
 *
 * After the Overalls are saved, a write also replaces the title's profiles (`skill_profiles`, migration
 * 0098; task skill-profiles) and prints `profiles: N`.
 *
 * Unknown arguments stop the tool. Needs migrations 0097 and 0098 for a write (and 0097 for a dry run
 * without --new-version).
 */
import { sql as dbSql } from '@eanhl/db'
import { getGameTitleBySlug } from '@eanhl/db/queries'
import { currentDatabase } from './card-progression.js'
import {
  parseSkillRecomputeArgs,
  profileLines,
  recomputeTitle,
  type RankedPlayer,
} from './skill.js'

const fmt = (n: number | null): string => (n === null ? '   - ' : n.toFixed(2).padStart(5))

function printRanking(ranking: readonly RankedPlayer[]): void {
  console.log('  rank  player              games  overall  off    def    poss   positions')
  for (const r of ranking) {
    const positions = r.positions.map((p) => `${p.position} ${String(p.games)}`).join(', ')
    const rank = r.rank === null ? ' -' : String(r.rank).padStart(2)
    console.log(
      `  ${rank}    ${r.gamertag.padEnd(18)} ${String(r.games).padStart(5)}  ${fmt(r.overall)}   ${fmt(r.offence)}  ${fmt(r.defence)}  ${fmt(r.possession)}  ${positions}`,
    )
  }
}

async function main(): Promise<void> {
  const args = parseSkillRecomputeArgs(process.argv.slice(2))
  const database = await currentDatabase()
  console.log(
    `[skill-recompute] database=${database} title=${args.titleSlug} mode=${args.dryRun ? 'dry-run (no writes)' : 'write'}${args.newVersion ? ' new-version' : ''}`,
  )
  const title = await getGameTitleBySlug(args.titleSlug)
  if (title === null) throw new Error(`unknown title: ${args.titleSlug}`)

  const r = await recomputeTitle({
    titleId: title.id,
    newVersion: args.newVersion,
    dryRun: args.dryRun,
  })
  printRanking(r.ranking)
  if (args.dryRun) {
    console.log('  points behind each number (shown, shown - 70 = rows; one decimal):')
    const names = new Map(r.ranking.map((p) => [p.playerId, p.gamertag]))
    for (const l of profileLines(r.profileList, names)) console.log(l)
  }
  console.log(
    `profiles: ${String(r.profiles)}${args.dryRun ? ' (built in memory, not written)' : ''}`,
  )
  console.log(
    `[skill-recompute] ${args.titleSlug}: recipe=${r.recipeKey} version=${r.versionId === null ? 'none (dry run)' : String(r.versionId)} games=${String(r.games)} scoreRows=${String(r.scoreRows)} overallGamesSaved=${String(r.overallsSaved)} lateGames=${String(r.lateGames)}${args.dryRun ? ' (nothing written)' : ''}`,
  )
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err)
    process.stderr.write(`skill-recompute: ${msg}\n`)
    process.exit(1)
  })
  .finally(() => {
    void dbSql.end()
  })
