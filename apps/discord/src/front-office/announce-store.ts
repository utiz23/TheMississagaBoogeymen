import type { AnnounceRow, FoPressLevel, FoStore } from '@eanhl/db/front-office'
import type { FoServiceStore, SqlRunner } from './store.ts'

/**
 * The database side of the announcement pass (plan task F12).
 *
 * `claimAnnouncements` (F5) claims `executed` talks. An Undo or a GM override is a different
 * event: the talk is `reversed` (the deal was announced before, so `announced_at` is set and F5's
 * Undo keeps it) or `overridden` (an open talk the operator closed by setting a deal). Neither is
 * claimed by F5, so this file claims them, in the same style: one `UPDATE ... RETURNING` per kind,
 * rows another claimer holds are skipped, so nothing is announced twice.
 *
 * Claim markers: an `overridden` talk is claimed by setting `announced_at` (it was null: a talk that
 * was never executed). A `reversed` talk already has `announced_at` (the signing was announced), so
 * its claim sets `undo_announced_at` (migration 0093). `ended_reason` is never changed here. An Undo
 * of a deal that was never announced (`announced_at` null) is not announced at all.
 */

type SpendAndUsageArg = Parameters<NonNullable<FoServiceStore['recordSpendAndUsage']>>[0]

export interface ChangeRow {
  id: number
  playerId: number
  kind: 'reversed' | 'overridden'
  threadId: string | null
  gamertag: string
  /** The site display name: the name every line and post uses. */
  name: string
  pressLevel: FoPressLevel
  /** `overridden`: the player's approved deal now (the one the operator set); `reversed`: null (the line names no terms). */
  deal: { contractType: string; capHit: number; lengthYears: number } | null
}

export interface AnnounceStore extends Pick<
  FoStore,
  | 'claimAnnouncements'
  | 'recordSpend'
  | 'recordNewsUsage'
  | 'getSettings'
  | 'spentOnRef'
  | 'spentSince'
  | 'newsMonthSpend'
> {
  /** Both rows of one model call in one transaction (the F5 `recordSpendAndUsage`); `foRecorder` uses it when present. */
  recordSpendAndUsage?: NonNullable<FoServiceStore['recordSpendAndUsage']>
  /** Claim talks the operator reversed or overrode and nobody has announced yet. */
  claimChanges(limit: number): Promise<ChangeRow[]>
  /** An audit line (`news_press_box_audit`, kind `fo_*`). The summary never holds a name or a private value. */
  audit(entry: { kind: string; target: string; summary: string }): Promise<void>
}

const pressOf = (v: unknown): FoPressLevel =>
  v === 'full' || v === 'easy' || v === 'out' ? v : 'out'

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** The site display name; a missing or blank one reads as the gamertag. */
const siteName = (name: string | null, gamertag: string): string => {
  const n = name === null ? '' : name.trim()
  return n === '' ? gamertag : n
}

function changeRow(r: Record<string, unknown>, kind: ChangeRow['kind']): ChangeRow {
  const hasDeal = r['contract_type'] !== null && r['contract_type'] !== undefined
  return {
    id: Number(r['id']),
    playerId: Number(r['player_id']),
    kind,
    threadId: str(r['thread_id']),
    gamertag: String(r['gamertag']),
    name: siteName(str(r['name']), String(r['gamertag'])),
    pressLevel: pressOf(r['press_level']),
    deal:
      kind === 'overridden' && hasDeal
        ? {
            contractType: String(r['contract_type']),
            capHit: Number(r['cap_hit']),
            lengthYears: Number(r['length_years']),
          }
        : null,
  }
}

/** The store over injected SQL and the two F5 functions (so the SQL text is tested with no database). */
export function createAnnounceStore(deps: {
  sql: SqlRunner
  base: Pick<
    FoStore,
    | 'claimAnnouncements'
    | 'recordSpend'
    | 'recordNewsUsage'
    | 'getSettings'
    | 'spentOnRef'
    | 'spentSince'
    | 'newsMonthSpend'
  > & { recordSpendAndUsage?: NonNullable<FoServiceStore['recordSpendAndUsage']> }
  audit: (entry: { kind: string; target: string; summary: string }) => Promise<void>
}): AnnounceStore {
  const { sql } = deps
  const both = deps.base.recordSpendAndUsage
  return {
    claimAnnouncements: (limit) => deps.base.claimAnnouncements(limit),
    recordSpend: (row) => deps.base.recordSpend(row),
    recordNewsUsage: (row) => deps.base.recordNewsUsage(row),
    ...(both === undefined ? {} : { recordSpendAndUsage: (a: SpendAndUsageArg) => both(a) }),
    getSettings: () => deps.base.getSettings(),
    spentOnRef: (kind, refId) => deps.base.spentOnRef(kind, refId),
    spentSince: (sinceIso) => deps.base.spentSince(sinceIso),
    newsMonthSpend: () => deps.base.newsMonthSpend(),
    audit: (entry) => deps.audit(entry),

    async claimChanges(limit) {
      if (!Number.isInteger(limit) || limit <= 0) return []
      const reversed = await sql`
        with claimed as (
          update front_office_negotiations as n
          set undo_announced_at = now(), updated_at = now()
          where n.id in (
            select q.id from front_office_negotiations q
            where q.state = 'reversed' and q.announced_at is not null
              and q.undo_announced_at is null
            order by q.id
            limit ${limit}
            for update skip locked)
          returning n.id, n.player_id, n.thread_id, n.base_contract_id
        )
        select x.id, x.player_id, x.thread_id, p.gamertag,
          coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name,
          coalesce(pp.press_level, 'full') as press_level,
          null::text as contract_type, null::int as cap_hit, null::int as length_years
        from claimed x
        join players p on p.id = x.player_id
        left join player_profiles pp on pp.player_id = p.id
        where x.base_contract_id is not null
        order by x.id`
      const overridden = await sql`
        with claimed as (
          update front_office_negotiations as n
          set announced_at = now(), updated_at = now()
          where n.id in (
            select q.id from front_office_negotiations q
            where q.state = 'overridden' and q.announced_at is null
            order by q.id
            limit ${limit}
            for update skip locked)
          returning n.id, n.player_id, n.thread_id
        )
        select x.id, x.player_id, x.thread_id, p.gamertag,
          coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name,
          coalesce(pp.press_level, 'full') as press_level,
          c.contract_type, c.cap_hit, c.length_years
        from claimed x
        join players p on p.id = x.player_id
        left join player_profiles pp on pp.player_id = p.id
        left join player_contracts c on c.player_id = x.player_id and c.status = 'approved'
        order by x.id`
      return [
        ...reversed.map((r) => changeRow(r, 'reversed')),
        ...overridden.map((r) => changeRow(r, 'overridden')),
      ]
    },
  }
}

/**
 * The real store: the service store (switches, spend) plus F5's `claimAnnouncements` and `auditFo`,
 * and this file's claims. The import of `@eanhl/db` opens the pool, so the entry point calls this
 * only after the config check, like `loadFoDbStore`.
 */
export async function loadAnnounceStore(store: FoServiceStore): Promise<AnnounceStore> {
  const { sql } = await import('@eanhl/db')
  const queries = await import('@eanhl/db/queries')
  const both = store.recordSpendAndUsage?.bind(store)
  return createAnnounceStore({
    sql: sql as unknown as SqlRunner,
    base: {
      claimAnnouncements: (limit): Promise<AnnounceRow[]> => queries.claimAnnouncements(limit),
      recordSpend: (row) => store.recordSpend(row),
      recordNewsUsage: (row) => store.recordNewsUsage(row),
      ...(both === undefined ? {} : { recordSpendAndUsage: (a: SpendAndUsageArg) => both(a) }),
      getSettings: () => store.getSettings(),
      spentOnRef: (kind, refId) => store.spentOnRef(kind, refId),
      spentSince: (sinceIso) => store.spentSince(sinceIso),
      newsMonthSpend: () => store.newsMonthSpend(),
    },
    audit: (entry) => queries.auditFo(entry),
  })
}
