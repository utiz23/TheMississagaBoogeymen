// A tiny in-memory stand-in for the database seam (FoDb), for the front office query tests. It
// answers the statements of front-office*.ts by their text and honours the WHERE guards of the
// writes (the state and the status checks), so the TS logic runs as it would on a real database.
// It is NOT a SQL engine: a statement it does not know throws, so a changed query fails a test.
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import type { FoDb } from '../front-office.js'

const dialect = new PgDialect()
export const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
export const render = (q: SQL) => {
  const r = dialect.sqlToQuery(q)
  return { text: flat(r.sql), params: r.params }
}

type Row = Record<string, unknown>

export interface World {
  talk: Row | null
  contracts: Row[]
  cal: Row[]
  discord: string | null
  due: boolean
  audits: Row[]
  /** every statement, in order, with the transaction it ran in (0 = outside) */
  log: { text: string; params: unknown[]; tx: number }[]
  txs: { id: number; outcome: 'commit' | 'rollback' }[]
  nextContractId: number
}

export const NOW = new Date('2026-12-20T18:00:00Z')

export function talkRow(over: Row = {}): Row {
  return {
    id: 1,
    player_id: 1,
    club_season_id: 2,
    origin: 'talks',
    state: 'accepted',
    mode: 'self',
    base_contract_id: 10,
    snapshot: {
      fair: { contractType: 'two-way', capHit: 2_000_000, seasons: 2, value: 0.1 },
      ruleVersion: 'v1',
      inputs: {},
      at: NOW.toISOString(),
    },
    patience: 3,
    rounds_used: 1,
    thread_id: 'T1',
    opened_at: NOW.toISOString(),
    last_player_at: null,
    sheet_version: 1,
    sheet_json: null,
    sheet_hash: null,
    accepted_at: NOW.toISOString(),
    accepted_by: 'player',
    executed_contract_id: null,
    executed_at: null,
    announced_at: null,
    ended_reason: null,
    ...over,
  }
}

export function deal(id: number, over: Row = {}): Row {
  return {
    id,
    player_id: id,
    ai_name: null,
    is_ai: false,
    contract_type: 'two-way',
    cap_hit: 2_000_000,
    length_years: 2,
    signed_season_id: 1,
    status: 'approved',
    ...over,
  }
}

export const CAL: Row[] = [
  {
    id: 1,
    game_title_id: 1,
    title_name: 'NHL 27',
    number: 1,
    starts_at: '2026-10-01T00:00:00Z',
    ends_at: '2026-12-10T00:00:00Z',
  },
  {
    id: 2,
    game_title_id: 1,
    title_name: 'NHL 27',
    number: 2,
    starts_at: '2026-12-10T00:00:00Z',
    ends_at: '2027-01-14T00:00:00Z',
  },
]

export function makeWorld(init: Partial<World> = {}): {
  w: World
  db: FoDb
} {
  const w: World = {
    talk: null,
    contracts: [],
    cal: CAL.map((c) => ({ ...c })),
    discord: null,
    due: false,
    audits: [],
    log: [],
    txs: [],
    nextContractId: 100,
    ...init,
  }
  let txId = 0
  const handle = (q: SQL, tx: number): Row[] => {
    const { text, params } = render(q)
    w.log.push({ text, params, tx })
    const has = (s: string) => text.includes(s)
    if (has('pg_advisory_xact_lock')) return []
    if (has('insert into news_press_box_audit')) {
      w.audits.push({ kind: params[3], target: params[4], summary: params[5] })
      return []
    }
    if (has('from front_office_negotiations n where n.id = $1'))
      return w.talk ? [{ ...w.talk }] : []
    if (has('from club_seasons cs join game_titles gt')) return w.cal
    if (has('select c.id from player_contracts c where c.player_id =')) {
      const p = params[0]
      return w.contracts
        .filter((c) => c.player_id === p && c.status === 'approved')
        .map((c) => ({ id: c.id }))
    }
    if (has('from player_contracts c left join players p on p.id = c.player_id')) {
      return w.contracts.filter((c) => c.status === 'approved')
    }
    if (has('select c.id, c.status from player_contracts c where c.id in')) {
      return w.contracts
        .filter((c) => params.includes(c.id))
        .map((c) => ({ id: c.id, status: c.status }))
    }
    if (has("update player_contracts as c set status = 'replaced'")) {
      const c = w.contracts.find((x) => x.id === params[1] && x.status === 'approved')
      if (!c) return []
      c.status = 'replaced'
      return [{ id: c.id }]
    }
    if (has("update player_contracts as c set status = 'approved'")) {
      const c = w.contracts.find((x) => x.id === params[1] && x.status === 'replaced')
      if (!c) return []
      c.status = 'approved'
      return [{ id: c.id }]
    }
    if (has('insert into player_contracts')) {
      if (w.contracts.some((c) => c.batch === params[6])) throw new Error('unique violation: batch')
      const id = w.nextContractId++
      w.contracts.push(
        deal(id, {
          player_id: params[0],
          contract_type: params[1],
          cap_hit: params[2],
          length_years: params[3],
          signed_season_id: params[5],
          batch: params[6],
        }),
      )
      return [{ id }]
    }
    if (has("set state = 'executed'")) {
      const t = w.talk
      if (!t || t.id !== params[3] || t.state !== 'accepted' || t.executed_contract_id !== null)
        return []
      t.state = 'executed'
      t.executed_contract_id = params[0]
      t.executed_at = params[1]
      return [{ id: t.id }]
    }
    if (has('set state = $1, ended_reason = $2, updated_at')) {
      const t = w.talk
      if (!t || t.id !== params[3]) return []
      if (has("n.state = 'accepted'") && t.state !== 'accepted') return []
      t.state = params[0]
      return [{ id: t.id }]
    }
    if (has("set state = 'cancelled', ended_reason = $1, updated_at")) {
      const t = w.talk
      if (
        !t ||
        t.id !== params[2] ||
        t.state !== 'open' ||
        t.thread_id !== null ||
        t.rounds_used !== 0 ||
        t.sheet_version !== 0 ||
        t.accepted_at !== null
      )
        return []
      t.state = 'cancelled'
      t.ended_reason = params[0]
      return [{ id: t.id }]
    }
    if (has("set state = 'cancelled', ended_reason = left(")) {
      const t = w.talk
      if (!t || t.id !== params[3] || !['reversed', 'overridden'].includes(t.state as string))
        return []
      t.state = 'cancelled'
      t.ended_reason =
        ((t.ended_reason as string | null) ?? '').slice(0, params[0] as number) +
        (params[1] as string)
      return [{ id: t.id }]
    }
    if (has('set sheet_version = $1')) {
      const t = w.talk
      if (
        !t ||
        t.id !== params[4] ||
        !['open', 'offered'].includes(t.state as string) ||
        (t.sheet_version as number) >= (params[5] as number)
      )
        return []
      t.sheet_version = params[0]
      t.sheet_json = JSON.parse(params[1] as string)
      t.sheet_hash = params[2]
      t.state = 'offered'
      return [{ id: t.id }]
    }
    if (has("set state = 'reversed'")) {
      const t = w.talk
      if (t?.state !== 'executed') return []
      t.state = 'reversed'
      return [{ id: t.id }]
    }
    if (has("set state = 'accepted'")) {
      const t = w.talk
      if (
        !t ||
        t.id !== params[3] ||
        t.state !== 'offered' ||
        t.accepted_at !== null ||
        t.sheet_version !== params[4] ||
        t.sheet_hash !== params[5]
      )
        return []
      t.state = 'accepted'
      t.accepted_by = params[1]
      t.accepted_at = params[0]
      return [{ id: t.id }]
    }
    if (has('select coalesce(')) return [{ discord_user_id: w.discord }]
    if (has('as due from club_seasons')) return [{ due: w.due }]
    if (has("set state = 'overridden'")) {
      const t = w.talk
      const live = ['open', 'offered', 'accepted', 'parked', 'frozen', 'idle']
      if (!t || t.player_id !== params[2] || !live.includes(t.state as string)) return []
      t.state = 'overridden'
      return [{ id: t.id }]
    }
    throw new Error(`fake: unknown statement ${text.slice(0, 120)}`)
  }
  const db = {
    execute: <T extends Record<string, unknown>>(q: SQL) =>
      Promise.resolve(handle(q, 0) as unknown as readonly T[]),
    transaction: async <R>(
      fn: (tx: {
        execute: <T extends Record<string, unknown>>(q: SQL) => Promise<readonly T[]>
      }) => Promise<R>,
    ): Promise<R> => {
      const id = ++txId
      // a rollback restores the world as it was
      const snapshot = structuredClone({ talk: w.talk, contracts: w.contracts, audits: w.audits })
      try {
        const out = await fn({
          execute: <T extends Record<string, unknown>>(q: SQL) =>
            Promise.resolve(handle(q, id) as unknown as readonly T[]),
        })
        w.txs.push({ id, outcome: 'commit' })
        return out
      } catch (e) {
        w.talk = snapshot.talk
        w.contracts = snapshot.contracts
        w.audits = snapshot.audits
        w.txs.push({ id, outcome: 'rollback' })
        throw e
      }
    },
  }
  return { w, db }
}
