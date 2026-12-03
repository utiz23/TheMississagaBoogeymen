import { FO_LIMITS } from '@eanhl/db/front-office'
import type {
  FoSettings,
  FoStore,
  FoUsageRow,
  NegotiationRow,
  NegotiationState,
  Sheet,
  Snapshot,
  SpendKind,
} from '@eanhl/db/front-office'

/**
 * The service's database side (F7 skeleton). Only what the skeleton needs: the switches, the
 * thread lookup, the spend rows and the sender lookup. The talk, execution and goal methods of
 * `FoStore` come from F5's queries and are wired by the tasks that use them (F9 to F12).
 *
 * The code is plain SQL over an injected tagged-template runner, so the SQL text and the failure
 * behavior are tested with no database. `loadFoDbStore` is the only place that opens the pool; the
 * entry point calls it after the config check, so a misconfigured host never opens one.
 */

/** A tagged-template SQL runner: the postgres client of `@eanhl/db`, or a fake in a test. */
export type SqlRunner = (
  strings: TemplateStringsArray,
  ...values: unknown[]
) => PromiseLike<Record<string, unknown>[]>

export type FoServiceStore = Pick<
  FoStore,
  | 'getSettings'
  | 'getNegotiationByThread'
  | 'recordSpend'
  | 'recordNewsUsage'
  | 'spentOnRef'
  | 'spentSince'
  | 'newsMonthSpend'
> & {
  /** The players.id of the member who owns a Discord user id; null for a guest or a bot. */
  playerIdOfDiscordUser(userId: string): Promise<number | null>
}

/** Every switch OFF: what a missing row, a missing column or a failed read means (design 9). */
export const SETTINGS_ALL_OFF: FoSettings = Object.freeze({
  talksOn: false,
  goalsOn: false,
  deadlineOn: false,
  talkCapUsd: FO_LIMITS.talkCapUsd,
  monthCapUsd: FO_LIMITS.monthCapUsd,
  roundCap: FO_LIMITS.roundCap,
})

/** A number from a numeric column (a string); an unreadable cap is 0, so it stops spending. */
const capOf = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Number.NaN
  return Number.isFinite(n) && n >= 0 ? n : 0
}

/** A settings row to `FoSettings`. No row, or a switch that is not exactly `true`, is OFF. */
export function settingsFromRow(row: Record<string, unknown> | undefined): FoSettings {
  if (row === undefined) return { ...SETTINGS_ALL_OFF }
  const round = Number(row['round_cap'])
  return {
    talksOn: row['talks_on'] === true,
    goalsOn: row['goals_on'] === true,
    deadlineOn: row['deadline_on'] === true,
    talkCapUsd: capOf(row['talk_cap_usd']),
    monthCapUsd: capOf(row['month_cap_usd']),
    roundCap: Number.isInteger(round) && round >= 1 ? round : FO_LIMITS.roundCap,
  }
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null
  return v instanceof Date ? v.toISOString() : new Date(v as string | number).toISOString()
}

const intOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** A `front_office_negotiations` row (snake case, as selected) to `NegotiationRow`. `override_note` is never read. */
export function negotiationFromRow(r: Record<string, unknown>): NegotiationRow {
  return {
    id: Number(r['id']),
    playerId: Number(r['player_id']),
    clubSeasonId: Number(r['club_season_id']),
    origin: r['origin'] as NegotiationRow['origin'],
    state: r['state'] as NegotiationState,
    mode: r['mode'] as NegotiationRow['mode'],
    baseContractId: intOrNull(r['base_contract_id']),
    snapshot: r['snapshot'] as Snapshot,
    patience: Number(r['patience']),
    roundsUsed: Number(r['rounds_used']),
    threadId: (r['thread_id'] as string | null) ?? null,
    openedAt: iso(r['opened_at']) ?? '',
    lastPlayerAt: iso(r['last_player_at']),
    sheetVersion: Number(r['sheet_version']),
    sheet: (r['sheet_json'] as Sheet | null) ?? null,
    sheetHash: (r['sheet_hash'] as string | null) ?? null,
    acceptedAt: iso(r['accepted_at']),
    acceptedBy: (r['accepted_by'] as NegotiationRow['acceptedBy']) ?? null,
    executedContractId: intOrNull(r['executed_contract_id']),
    executedAt: iso(r['executed_at']),
    announcedAt: iso(r['announced_at']),
    endedReason: (r['ended_reason'] as string | null) ?? null,
  }
}

export interface FoServiceStoreDeps {
  sql: SqlRunner
  /** The month's news spend in USD (all desks, UTC month): `monthNewsSpendUsd` of the queries. */
  monthNewsSpendUsd(now: Date): Promise<number>
  /** The normal usage row: `recordNewsUsage` of the queries. */
  recordNewsUsage(row: FoUsageRow & { costUsd: number }): Promise<void>
  /** The sender lookup: `getPlayerForDiscordUser` of the queries. */
  playerForDiscordUser(userId: string): Promise<{ playerId: number } | null>
  /** The shared news limit (`NEWS_MONTHLY_LIMIT_USD`). */
  monthlyLimitUsd: number
  now?: () => Date
  /** A failed settings read: the error name only (the store returns all OFF). */
  onSettingsError?: (errorName: string) => void
}

/** The skeleton's store over injected SQL. Writes only append `front_office_spend` and the usage row. */
export function createFoServiceStore(deps: FoServiceStoreDeps): FoServiceStore {
  const { sql } = deps
  const now = deps.now ?? (() => new Date())
  return {
    async getSettings() {
      try {
        const rows = await sql`
          select talks_on, goals_on, deadline_on, talk_cap_usd, month_cap_usd, round_cap
          from front_office_settings
          where id = 1`
        return settingsFromRow(rows[0])
      } catch (err: unknown) {
        deps.onSettingsError?.(err instanceof Error ? err.name : 'Error')
        return { ...SETTINGS_ALL_OFF }
      }
    },

    async getNegotiationByThread(threadId) {
      const rows = await sql`
        select id, player_id, club_season_id, origin, state, mode, base_contract_id, snapshot,
               patience, rounds_used, thread_id, opened_at, last_player_at, sheet_version,
               sheet_json, sheet_hash, accepted_at, accepted_by, executed_contract_id,
               executed_at, announced_at, ended_reason
        from front_office_negotiations
        where thread_id = ${threadId}
        order by id desc
        limit 1`
      const row = rows[0]
      return row === undefined ? null : negotiationFromRow(row)
    },

    async recordSpend(row) {
      await sql`
        insert into front_office_spend (kind, ref_id, usd)
        values (${row.kind}, ${row.refId}, ${row.usd.toFixed(6)})`
    },

    recordNewsUsage: (row) => deps.recordNewsUsage(row),

    async spentOnRef(kind: SpendKind, refId: number) {
      const rows = await sql`
        select coalesce(sum(usd), 0) as total
        from front_office_spend
        where kind = ${kind} and ref_id = ${refId}`
      return Number(rows[0]?.['total'] ?? 0)
    },

    async spentSince(sinceIso: string) {
      const rows = await sql`
        select coalesce(sum(usd), 0) as total
        from front_office_spend
        where at >= ${sinceIso}::timestamptz`
      return Number(rows[0]?.['total'] ?? 0)
    },

    async newsMonthSpend() {
      return { usd: await deps.monthNewsSpendUsd(now()), limitUsd: deps.monthlyLimitUsd }
    },

    async playerIdOfDiscordUser(userId) {
      const p = await deps.playerForDiscordUser(userId)
      return p === null ? null : p.playerId
    },
  }
}

/**
 * The real store: opens the database pool (the import of `@eanhl/db` needs `DATABASE_URL`). Called
 * by the entry point only after the config check.
 */
export async function loadFoDbStore(args: {
  monthlyLimitUsd: number
  onSettingsError?: (errorName: string) => void
}): Promise<FoServiceStore> {
  const { sql } = await import('@eanhl/db')
  const { monthNewsSpendUsd, recordNewsUsage, getPlayerForDiscordUser } =
    await import('@eanhl/db/queries')
  return createFoServiceStore({
    sql: sql as unknown as SqlRunner,
    monthNewsSpendUsd,
    recordNewsUsage,
    playerForDiscordUser: getPlayerForDiscordUser,
    monthlyLimitUsd: args.monthlyLimitUsd,
    ...(args.onSettingsError === undefined ? {} : { onSettingsError: args.onSettingsError }),
  })
}
