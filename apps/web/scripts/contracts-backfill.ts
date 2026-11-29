// Contracts v2 backfill (task contracts-v2): builds the chain of pretend deals for the 27 roster
// entries (backdated to each player's first season, sized on his whole known stat history) and
// prints the table. READ-ONLY BY DEFAULT: nothing is written unless you pass --write.
//
//   node apps/web/scripts/contracts-backfill.ts --print-sql > query.sql
//       prints ONE read-only SQL statement that returns the inputs as a JSON document. Run it
//       through psql (inside `begin read only; ... rollback;`) and save the output, then:
//   node apps/web/scripts/contracts-backfill.ts --from-json inputs.json [--now 2026-11-29T12:00:00Z]
//       prints the table from the JSON file (no database at all).
//   DATABASE_URL=... node apps/web/scripts/contracts-backfill.ts [--now ...]
//       reads the inputs from a database and prints the table. The calendar is read from
//       `club_seasons` (migration 0089 applied) or built from the game titles (before 0089).
//   ... add --explain to print each player's in-depth explanation of the running (last) deal.
//   DATABASE_URL=... node apps/web/scripts/contracts-backfill.ts --write
//       writes the deals (each with its in-depth `explanation`, needs migration 0090): history as `replaced`, the last deal of each player as `proposed`
//       (nothing becomes public; the GM clicks "Approve all"). Needs 0089 on that database. Only
//       with the Lead's and the operator's OK. A second run refuses (same batch).
//
// The database URL comes from the environment only; this script never prints it.
import { readFileSync } from 'node:fs'
import {
  BACKFILL_BATCH,
  formatPlan,
  planBackfill,
  toBackfillDeals,
} from '../src/lib/contracts/backfill.ts'
import { inputsFromJson, type InputsJson } from '../src/lib/contracts/backfill-input.ts'
import { CONTRACT_ROSTER } from '../src/lib/contracts/roster.ts'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i < 0 ? undefined : process.argv[i + 1]
}
const has = (name: string) => process.argv.includes(name)

async function loadFromDatabase(): Promise<InputsJson> {
  const db = await import('@eanhl/db/queries')
  const [history, titles, seasons] = await Promise.all([
    db.listContractHistory(),
    db.listAllGameTitles(),
    db.listClubSeasons().catch(() => []),
  ])
  const ids = CONTRACT_ROSTER.flatMap((e) => (e.playerId === null ? [] : [e.playerId]))
  const jerseys = await db.listPlayerJerseys(ids)
  const positions = await db.listPlayerPreferredPositions()
  return {
    history: history.map((h) => ({
      player_id: h.playerId,
      title_order: h.titleOrder,
      source: h.source,
      sk_gp: h.skaterGp,
      points: h.points,
      gl_gp: h.goalieGp,
      gl_wins: h.goalieWins,
      sv_pct: h.savePct,
      pos: h.position,
    })),
    positions: [...positions].map(([player_id, preferred_position]) => ({
      player_id,
      preferred_position,
    })),
    jerseys: [...jerseys].map(([player_id, jersey_number]) => ({ player_id, jersey_number })),
    titles: titles.map((t) => ({
      id: t.id,
      name: t.name,
      release_order: t.releaseOrder,
      launched_at: t.launchedAt,
    })),
    seasons: seasons.map((s) => ({
      id: s.id,
      game_title_id: s.gameTitleId,
      title_name: s.titleName,
      title_order: s.titleOrder,
      number: s.number,
      starts_at: s.startsAt.toISOString(),
      ends_at: s.endsAt === null ? null : s.endsAt.toISOString(),
      estimated: s.estimated,
    })),
  }
}

async function printSql(): Promise<void> {
  // The db client wants a URL at import time; nothing connects here.
  process.env.DATABASE_URL ??= 'postgresql://unused:unused@127.0.0.1:1/unused'
  const db = await import('@eanhl/db/queries')
  const history = db.contractHistorySqlText()
  console.log(`select json_build_object(
  'history', (select coalesce(json_agg(h), '[]'::json) from (${history}) h),
  'positions', (select coalesce(json_agg(q), '[]'::json) from (select player_id, preferred_position from player_profiles where preferred_position is not null) q),
  'jerseys', (select coalesce(json_agg(j), '[]'::json) from (select player_id, jersey_number from player_profiles where jersey_number is not null) j),
  'titles', (select coalesce(json_agg(t), '[]'::json) from (select id, name, release_order, launched_at from game_titles order by release_order) t)
);`)
}

async function main() {
  if (has('--print-sql')) return printSql()
  const file = arg('--from-json')
  const json: InputsJson =
    file !== undefined
      ? (JSON.parse(readFileSync(file, 'utf8')) as InputsJson)
      : await loadFromDatabase()
  const { calendar, histories, memberJerseys, preferredPositions } = inputsFromJson(json)
  const now = new Date(arg('--now') ?? new Date().toISOString())
  const plan = planBackfill({ calendar, now, histories, memberJerseys, preferredPositions })
  console.log(formatPlan(plan, calendar, { explain: has('--explain') }))
  if (plan.problems.length > 0) process.exitCode = 1
  if (!has('--write')) return
  if (file !== undefined)
    throw new Error('--write needs a database (DATABASE_URL), not --from-json')
  if (plan.problems.length > 0) throw new Error('not writing: the plan has problems')
  const db = await import('@eanhl/db/queries')
  const { written } = await db.writeContractBackfill({
    batch: BACKFILL_BATCH,
    deals: toBackfillDeals(plan, calendar),
    now: new Date(),
  })
  console.log(
    `wrote ${String(written)} deal rows (batch ${BACKFILL_BATCH}): none is public until the GM approves`,
  )
  process.exit(0)
}

await main()
