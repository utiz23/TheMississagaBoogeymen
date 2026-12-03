/**
 * Renders every front office query (plan task F5) as PREPARE/EXECUTE text for psql, so the Lead can
 * run the SELECTs read-only on the live database and the write paths inside BEGIN ... ROLLBACK on a
 * scratch database. It connects to nothing (the database client is imported but never queried; any
 * DATABASE_URL value will do).
 *
 *   pnpm --filter @eanhl/db build
 *   DATABASE_URL=postgresql://x:y@127.0.0.1:1/z node packages/db/dist/tools/front-office-render.js > /tmp/fo-queries.sql
 *   # read-only part (live is fine; needs migration 0093 applied for front_office_* tables):
 *   #   sed -n '/^-- === READ/,/^-- === WRITE/p' /tmp/fo-queries.sql | psql ... -v ON_ERROR_STOP=1
 *   # write part: SCRATCH database only (each block is wrapped in BEGIN ... ROLLBACK):
 *   #   sed -n '/^-- === WRITE/,$p' /tmp/fo-queries.sql | psql ...     (NO ON_ERROR_STOP: see below)
 *
 * The sample values are placeholders (ids 1 and 2, a fake Discord id). A write statement that
 * matches no row is a pass, and so is a foreign key, check or unique error on a placeholder id (an
 * empty scratch database has no talk 1): the point is that the server accepts the statement and its
 * types. A syntax error, an unknown column or a type error is a fail. Each block ends with
 * ROLLBACK, so a failed block does not stop the next one.
 */
import { PgDialect } from 'drizzle-orm/pg-core'
import { sql, type SQL } from 'drizzle-orm'
import type { Decision, Sheet, Snapshot } from '../front-office/index.js'

process.env.DATABASE_URL ??= 'postgresql://render:unused@127.0.0.1:1/unused'

const dialect = new PgDialect()
const NOW = new Date('2026-12-20T18:00:00Z')
const ISO = NOW.toISOString()

export interface RenderedStatement {
  name: string
  sql: string
  params: unknown[]
}

const lit = (v: unknown): string => {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  return `'${(typeof v === 'string' ? v : JSON.stringify(v)).replace(/'/g, "''")}'`
}

export async function renderAll(): Promise<{
  read: RenderedStatement[]
  write: RenderedStatement[]
}> {
  const q = await import('../queries/front-office.js')
  const x = await import('../queries/front-office-exec.js')
  const g = await import('../queries/front-office-goals.js')
  const snapshot: Snapshot = {
    fair: { contractType: 'two-way', capHit: 2_000_000, seasons: 2, value: 0.1 },
    ruleVersion: 'render',
    inputs: {},
    at: ISO,
  }
  const sheet: Sheet = {
    talkId: 1,
    version: 1,
    terms: { contractType: 'two-way', capHit: 2_100_000, seasons: 2 },
    startSeasonLabel: 'S',
    endSeasonLabel: 'E',
    text: 'render',
  }
  const decision: Decision = {
    stance: 'hold',
    offer: null,
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [],
    sullyLine: 'none',
    halLine: false,
  }
  const actor = { playerId: null, name: 'render' }
  const goalInputs = [{ id: 1, playerId: 1, fromAt: ISO }]
  const one = (name: string, s: SQL | null): RenderedStatement[] => {
    if (s === null) return []
    const r = dialect.sqlToQuery(s)
    return [{ name, sql: r.sql, params: r.params }]
  }
  const read = [
    ...one('settings', q.settingsSql()),
    ...one('calendar', q.calendarSql()),
    ...one('player_by_id', q.playerSql(sql`p.id = ${1}`)),
    ...one('approved_deals', q.approvedDealsSql(false)),
    ...one('player_deal', q.playerDealSql(1)),
    ...one('negotiation_by_id', q.negotiationByIdSql(1, false)),
    ...one('negotiation_by_thread', q.negotiationByThreadSql('T')),
    ...one('live_negotiation', q.liveNegotiationSql(1, 2, 'talks')),
    ...one('list_turns', q.listTurnsSql(1)),
    ...one('spent_on_ref', q.spentOnRefSql('talk', 1)),
    ...one('spent_since', q.spentSinceSql(ISO)),
    ...one('month_spend', q.monthSpendSql(NOW)),
    ...one('list_no_sign', q.listNoSignSql(2)),
    ...one('list_no_sign_ids', q.listNoSignIdsSql(2)),
    ...one('list_negotiations_admin', q.listNegotiationsAdminSql(20)),
    ...one('list_open_goals', g.listOpenGoalsSql()),
    ...one('goal_by_id', g.goalByIdSql(1)),
    ...one('list_goals_for', g.listGoalsForSql(1, 2)),
    ...one('counted_games', g.countedGamesSql(1, '2026-01-01T00:00:00Z')),
    ...one('goal_evidence', g.goalEvidenceSql(goalInputs)),
    ...one('candidates', g.candidatesSql(2)),
    ...one('candidate_talks', g.candidateTalksSql(2, [1, 2])),
    ...one('last_offers', g.lastOffersSql([1])),
    ...one('deadline_due', x.deadlineDueSql(2, NOW)),
    ...one('player_discord', x.playerDiscordSql(1)),
  ]
  const write = [
    ...one('set_switch', q.setSwitchSql('talks_on', false, NOW)),
    ...one('set_limits', q.limitsSql({ talkCapUsd: 1.25, monthCapUsd: 10, roundCap: 8 }, NOW)),
    ...one(
      'open_talk',
      q.openTalkSql(
        {
          playerId: 1,
          clubSeasonId: 2,
          origin: 'talks',
          mode: 'self',
          baseContractId: null,
          snapshot,
          threadId: 'T',
          patience: 3,
        },
        NOW,
      ),
    ),
    ...one(
      'update_negotiation',
      q.updateNegotiationSql(
        1,
        { patience: 2, roundsUsed: 1, lastPlayerAt: ISO, endedReason: null },
        NOW,
      ),
    ),
    ...one(
      'append_turn',
      q.appendTurnSql({ negotiationId: 1, round: 1, intent: 'ask', decision }, NOW),
    ),
    ...one('set_sheet', q.setSheetSql({ talkId: 1, version: 1, sheet, hash: 'h', now: NOW })),
    ...one('record_spend', q.recordSpendSql({ kind: 'talk', refId: 1, usd: 0.01 }, NOW)),
    ...one(
      'record_news_usage',
      q.recordNewsUsageSql(
        {
          purpose: 'write',
          model: 'm',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costUsd: 0.01,
        },
        NOW,
      ),
    ),
    ...one('set_no_sign', q.setNoSignSql({ playerId: 1, clubSeasonId: 2, note: 'n' }, NOW)),
    ...one('clear_no_sign', q.clearNoSignSql(1, 2)),
    ...one('audit', q.auditSql(actor, { kind: 'fo_render', target: 't', summary: 's' }, NOW)),
    ...one('claim_announcements', q.claimAnnouncementsSql(5, NOW)),
    ...one('exec_lock', x.execLockSql()),
    ...one('player_deal_lock', x.playerApprovedDealLockSql(1)),
    ...one('all_deals_lock', q.approvedDealsSql(true)),
    ...one('deals_by_id_lock', x.dealsByIdSql([1, 2])),
    ...one('accept', x.acceptSql({ talkId: 1, version: 1, hash: 'h', by: 'player', now: NOW })),
    ...one('block', x.blockSql(1, 'blocked', 'render', NOW)),
    ...one('retire_deal', x.retireDealSql(1, NOW)),
    ...one(
      'insert_office_deal',
      x.insertOfficeDealSql({
        talkId: 1,
        playerId: 1,
        clubSeasonId: 2,
        contractType: 'two-way',
        capHit: 2_100_000,
        seasons: 2,
        now: NOW,
      }),
    ),
    ...one('mark_executed', x.markExecutedSql(1, 1, NOW)),
    ...one('restore_deal', x.restoreDealSql(1, NOW)),
    ...one('reverse_talk', x.reverseTalkSql(1, NOW)),
    ...one('override_close', x.overrideCloseSql(1, 'render', NOW)),
    ...one(
      'insert_goal',
      g.insertGoalSql(
        {
          playerId: 1,
          clubSeasonId: 2,
          setter: 'ray',
          kind: 'points_pg',
          spec: { kind: 'points_pg' },
          threadId: null,
        },
        NOW,
      ),
    ),
    ...one('update_goal', g.updateGoalSql(1, { status: 'active', fromAt: ISO })),
    ...one(
      'apply_goal_check',
      g.applyGoalCheckSql({ id: 1, status: 'met', result: { a: 1 }, checkedAt: ISO }),
    ),
  ]
  return { read, write }
}

/** The text of one statement: PREPARE, EXECUTE with the sample values, DEALLOCATE. */
export function formatStatement(s: RenderedStatement): string {
  const name = `fo_${s.name}`
  const args = s.params.length === 0 ? '' : `(${s.params.map(lit).join(', ')})`
  return `-- ${s.name}\nPREPARE ${name} AS\n${s.sql.trim()};\nEXECUTE ${name}${args};\nDEALLOCATE ${name};\n`
}

export function formatAll(r: { read: RenderedStatement[]; write: RenderedStatement[] }): string {
  const read = r.read.map(formatStatement).join('\n')
  const write = r.write.map((s) => `BEGIN;\n${formatStatement(s)}ROLLBACK;\n`).join('\n')
  return [
    '-- Front office queries (task F5), rendered by packages/db/src/tools/front-office-render.ts',
    '-- === READ ONLY: safe on live (needs migration 0093 for the front_office_* tables) ===',
    read,
    '-- === WRITE: SCRATCH database only; every block is BEGIN ... ROLLBACK ===',
    write,
  ].join('\n')
}

if (process.argv[1]?.endsWith('front-office-render.js') === true) {
  process.stdout.write(formatAll(await renderAll()))
  process.exit(0)
}
