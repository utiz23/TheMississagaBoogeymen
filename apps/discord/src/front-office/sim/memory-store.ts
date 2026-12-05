/* eslint-disable @typescript-eslint/require-await -- the fakes implement async store and Discord interfaces with plain code */
import {
  clubNormsOf,
  positionSplitOf,
  teamRecordSplitOf,
  type RecordTotals,
  FO_LIMITS,
  capCheck,
  validateSheet,
  type AcceptedBy,
  type AnnounceRow,
  type CountedGame,
  type DeadlineCandidate,
  type ExecResult,
  type FoClubSeason,
  type FoContract,
  type FoPlayer,
  type FoSettings,
  type GoalRow,
  type NegotiationRow,
  type NegotiationState,
  type OpenGoalRow,
  type Snapshot,
} from '@eanhl/db/front-office'
import { seasonsLeftOf } from '@eanhl/db/news'
import type { AnnounceStore, ChangeRow } from '../announce-store.ts'
import { fakeStore, type FakeStoreState } from '../flow-testkit.ts'
import type { GoalsStore } from '../goals-flow.ts'
import type { FoDeadlineStore } from '../deadline.ts'
import type { FoTalkStore } from '../store.ts'
import type { CapSheetView, FoWebClient } from '../web.ts'
import type { SimClock } from './clock.ts'

/**
 * The simulator's in-memory store (plan task F15). It implements the same store interfaces the
 * service uses: the talk store (`FoTalkStore`), the goal store (`GoalsStore`) and the announcement
 * store (`AnnounceStore`), over ONE state, so a deal executed by a talk changes the cap sheet the
 * next talk reads.
 *
 * It is built on the F9 test kit store (`flow-testkit.ts`: one talk per player per season, the
 * guarded update, a sheet needs a real hash and a legal sheet, Accept is idempotent) and adds what
 * the kit left out: many players with their own deals, the execution transaction with the REAL
 * rules (the sheet validator and the cap check run again at execution, a changed base deal is
 * stale, a second call is `already_done`), goals with evidence, the announcement claims, and the
 * operator's moves (freeze, resume, abort, undo, override, do-not-sign). The operator's moves are
 * simulator code, not the admin page: they exist so the real talk code can be tested against their
 * effects.
 *
 * It has no database and imports no database client. The shared contract tests are in
 * `memory-store.test.ts`.
 */

export interface MemContract {
  id: number
  ownerKey: string
  playerId: number | null
  name: string
  isAi: boolean
  contractType: 'one-way' | 'two-way'
  capHit: number
  lengthYears: number
  signedIndex: number
  status: 'approved' | 'superseded' | 'reversed'
  proposedBy: 'site' | 'gm' | 'office'
  batch: string | null
}

export interface MemExtras {
  contracts: MemContract[]
  fair: Map<number, Snapshot>
  coach: Map<number, -1 | 0 | 1>
  gamesOf: Map<number, CountedGame[]>
  /** Talk v3: the team record with and without a player (a case sets it). */
  record: Map<number, { with: RecordTotals; without: RecordTotals }>
  noSign: Set<number>
  /** The operator's private notes (never in any post). */
  overrideNotes: Map<number, string>
  frozenFrom: Map<number, NegotiationState>
  /** Talks whose Undo was announced (`undo_announced_at`, migration 0093). */
  undoAnnounced: Set<number>
  cap: number
  /** The settings read fails (the store then answers all OFF, like the real one). */
  settingsFail: boolean
  nextContractId: number
  nextGoalId: number
}

export interface Hooks {
  /** One-shot: after the next successful `acceptSheet`, throw (a crash between Accept and execute). */
  crashAfterAccept: boolean
  /** One-shot: after the next successful execution, throw (a crash between execute and announce). */
  crashAfterExecute: boolean
}

export type SimStore = FoTalkStore & GoalsStore & FoDeadlineStore

export interface AdminOps {
  freeze(talkId: number): boolean
  resume(talkId: number): boolean
  abort(talkId: number): boolean
  /** Undo an executed office deal: the earlier deal is approved again. */
  undo(talkId: number): { ok: true } | { ok: false; code: string }
  /** The operator sets a deal; an open talk of that player closes in the same step. */
  override(
    playerId: number,
    terms: { contractType: 'one-way' | 'two-way'; capHit: number; seasons: number },
    note: string | null,
  ): void
  setNoSign(playerId: number, on: boolean): void
}

export interface MemoryStore {
  store: SimStore
  /** The raw state of the test kit store (talks, turns, spend, usage, audits, deals written). */
  st: FakeStoreState
  mem: MemExtras
  hooks: Hooks
  admin: AdminOps
  announce: AnnounceStore
  /** The web reads, computed from the live deals (a deal executed now is on the next cap sheet). */
  web: FoWebClient & { down: { fair: boolean; cap: boolean }; calls: string[] }
  capSheet(): CapSheetView
}

export interface MemoryStoreInit {
  clock: SimClock
  season: FoClubSeason
  settings: FoSettings
  players: FoPlayer[]
  contracts: Omit<MemContract, 'id' | 'status' | 'batch'>[]
  fair: Map<number, Snapshot>
  cap: number
  newsSpendUsd?: number
  limitUsd?: number
  /** A seeded random in [0, 1): the interleaving of concurrent calls. */
  rng: () => number
  /** Await a few ticks before every store call, so two calls at once interleave. */
  jitter?: boolean
}

const LIVE: readonly NegotiationState[] = [
  'open',
  'offered',
  'accepted',
  'parked',
  'frozen',
  'idle',
]

const yearsLeftOf = (c: MemContract, idx: number): number =>
  Math.max(0, c.lengthYears - (idx - c.signedIndex))

const UNDO_REASON = 'undone by the operator'

export const labelOf = (index: number): string => `Season ${String(index - 3)}, NHL 27`

export function createMemoryStore(init: MemoryStoreInit): MemoryStore {
  const { clock } = init
  const now = (): Date => clock.now()
  const kit = fakeStore(
    {
      settings: init.settings,
      season: init.season,
      players: new Map(init.players.map((p) => [p.id, p])),
      discord: new Map(
        init.players.flatMap((p): [string, number][] =>
          p.discordId === null ? [] : [[p.discordId, p.id]],
        ),
      ),
      newsSpendUsd: init.newsSpendUsd ?? 1,
      limitUsd: init.limitUsd ?? 100,
    },
    now,
  )
  const { st } = kit
  const mem: MemExtras = {
    contracts: [],
    fair: init.fair,
    coach: new Map(),
    gamesOf: new Map(),
    record: new Map(),
    noSign: new Set(),
    overrideNotes: new Map(),
    frozenFrom: new Map(),
    undoAnnounced: new Set(),
    cap: init.cap,
    settingsFail: false,
    nextContractId: 100,
    nextGoalId: 1,
  }
  for (const c of init.contracts) {
    mem.contracts.push({ ...c, id: mem.nextContractId++, status: 'approved', batch: null })
  }
  const hooks: Hooks = { crashAfterAccept: false, crashAfterExecute: false }

  // ── contracts and the cap sheet ─────────────────────────────────────────

  const approved = (): MemContract[] => mem.contracts.filter((c) => c.status === 'approved')
  const approvedOf = (playerId: number): MemContract | null =>
    approved().find((c) => c.playerId === playerId) ?? null
  const toFo = (c: MemContract): FoContract => ({
    id: c.id,
    playerId: c.playerId ?? 0,
    contractType: c.contractType,
    capHit: c.capHit,
    lengthYears: c.lengthYears,
    signedIndex: c.signedIndex,
  })

  function capSheet(): CapSheetView {
    const idx = st.season.index
    const deals = approved().map((c) => ({
      ownerKey: c.ownerKey,
      playerId: c.playerId,
      name: c.name,
      isAi: c.isAi,
      contractType: c.contractType,
      capHit: c.capHit,
      lengthYears: c.lengthYears,
      signedIndex: c.signedIndex,
      yearsLeft: seasonsLeftOf(c.lengthYears, c.signedIndex, idx),
    }))
    const payrollBySeason = Array.from({ length: 8 }, (_, k) => {
      const payroll = deals.reduce((a, d) => a + (d.yearsLeft > k ? d.capHit : 0), 0)
      return { k, label: labelOf(idx + k), payroll, space: mem.cap - payroll }
    })
    const payroll = payrollBySeason[0]?.payroll ?? 0
    return {
      currentIndex: idx,
      currentLabel: labelOf(idx),
      cap: mem.cap,
      payroll,
      capSpace: mem.cap - payroll,
      payrollBySeason,
      deals,
    }
  }

  const web: MemoryStore['web'] = {
    down: { fair: false, cap: false },
    calls: [],
    fairDeal: async (id) => {
      web.calls.push(`fair:${String(id)}`)
      if (web.down.fair) return { status: 'unavailable' }
      const snapshot = mem.fair.get(id)
      return snapshot === undefined ? { status: 'none' } : { status: 'ok', snapshot }
    },
    capSheet: async () => {
      web.calls.push('cap')
      return web.down.cap ? { status: 'unavailable' } : { status: 'ok', sheet: capSheet() }
    },
  }

  // ── talk store: what the kit lacks ──────────────────────────────────────

  const row = (id: number): NegotiationRow => {
    const t = st.talks.get(id)
    if (t === undefined) throw new Error(`no talk ${String(id)}`)
    return t
  }
  const put = (t: NegotiationRow): NegotiationRow => (st.talks.set(t.id, t), t)

  async function executeAgreedDeal(id: number, by: AcceptedBy): Promise<ExecResult> {
    st.execCalls++
    const cur = row(id)
    if (cur.state === 'executed')
      return { status: 'already_done', contractId: cur.executedContractId }
    if (cur.state !== 'accepted' || cur.acceptedBy !== by || cur.sheet === null)
      return { status: 'not_accepted' }
    const base = approvedOf(cur.playerId)
    if ((base?.id ?? null) !== cur.baseContractId) {
      put({ ...cur, state: 'blocked_stale' })
      return { status: 'blocked_stale' }
    }
    const terms = cur.sheet.terms
    const v = validateSheet(terms, cur.snapshot)
    if (!v.ok) {
      put({ ...cur, state: 'blocked' })
      return { status: 'blocked_range', code: v.code }
    }
    const sheet = capSheet()
    const own = sheet.deals.find((d) => d.playerId === cur.playerId)
    const cc = capCheck({
      deals: sheet.deals.map((d) => ({
        ownerKey: d.ownerKey,
        capHit: d.capHit,
        lengthYears: d.lengthYears,
        signedIndex: d.signedIndex,
      })),
      replaceOwner: own?.ownerKey ?? `p${String(cur.playerId)}`,
      next: terms,
      currentIndex: sheet.currentIndex,
      cap: mem.cap,
    })
    if (!cc.ok) {
      put({ ...cur, state: 'blocked' })
      return { status: 'blocked_cap', season: cc.season, payroll: cc.payroll, over: cc.over }
    }
    // The write: the old deal is superseded, the new one is approved (one atomic block).
    if (base !== null) base.status = 'superseded'
    const player = st.players.get(cur.playerId)
    const fresh: MemContract = {
      id: mem.nextContractId++,
      ownerKey: base?.ownerKey ?? `p${String(cur.playerId)}`,
      playerId: cur.playerId,
      name: base?.name ?? player?.name ?? 'Player',
      isAi: false,
      contractType: terms.contractType,
      capHit: terms.capHit,
      lengthYears: terms.seasons,
      signedIndex: st.season.index,
      status: 'approved',
      proposedBy: 'office',
      batch: `fo:${String(id)}`,
    }
    mem.contracts.push(fresh)
    st.dealsWritten.push({ talkId: id, terms, contractId: fresh.id })
    put({
      ...cur,
      state: 'executed',
      executedContractId: fresh.id,
      executedAt: now().toISOString(),
    })
    return { status: 'executed', contractId: fresh.id }
  }

  const kitStore = kit.store
  const goalOpen = (g: GoalRow): boolean => g.status === 'proposed' || g.status === 'active'

  const store: SimStore = {
    ...kitStore,
    getSettings: async () => {
      if (mem.settingsFail) {
        return { ...st.settings, talksOn: false, goalsOn: false, deadlineOn: false }
      }
      return st.settings
    },
    getApprovedContract: async (id) => {
      const c = approvedOf(id)
      return c === null ? null : toFo(c)
    },
    getCoachWord: async (id) => mem.coach.get(id) ?? 0,
    acceptSheet: async (a) => {
      const r = await kitStore.acceptSheet(a)
      if (r.ok && !r.already && hooks.crashAfterAccept) {
        hooks.crashAfterAccept = false
        throw new Error('simulated crash after Accept')
      }
      return r
    },
    executeAgreedDeal: async (id, by) => {
      const r = await executeAgreedDeal(id, by)
      if (r.status === 'executed' && hooks.crashAfterExecute) {
        hooks.crashAfterExecute = false
        throw new Error('simulated crash after execution')
      }
      return r
    },
    // the deadline default (the rules of the F5 candidate query and `acceptDefault`)
    listNoSignPlayerIds: async () => [...mem.noSign],
    listDeadlineCandidates: async (): Promise<DeadlineCandidate[]> => {
      const idx = st.season.index
      const out: DeadlineCandidate[] = []
      for (const c of approved()) {
        const p = c.playerId === null ? undefined : st.players.get(c.playerId)
        if (p === undefined || c.isAi || !p.isMember) continue
        if (mem.noSign.has(p.id)) continue
        if (yearsLeftOf(c, idx) !== 1) continue
        const mine = [...st.talks.values()]
          .filter((t) => t.playerId === p.id && t.clubSeasonId === st.season.id)
          .sort((a, b) => b.id - a.id)
        if (mine.some((t) => t.state === 'executed')) continue
        const talk =
          mine.find(
            (t) =>
              t.origin === 'talks' && !['cancelled', 'overridden', 'reversed'].includes(t.state),
          ) ?? null
        let lastOffer = null
        if (talk !== null) {
          const turns = st.turns.filter((t) => t.negotiationId === talk.id)
          for (let i = turns.length - 1; i >= 0 && lastOffer === null; i--) {
            lastOffer = turns[i]?.decision.offer ?? null
          }
          lastOffer ??= talk.sheet?.terms ?? null
        }
        out.push({
          player: p,
          contract: toFo(c),
          talk,
          lastOffer,
          states: mine.map((t) => t.state),
          signedThisSeason: c.signedIndex === idx && c.proposedBy !== 'site',
        })
      }
      return out
    },
    acceptDefault: async (talkId) => {
      const cur = st.talks.get(talkId)
      if (cur === undefined) return { ok: false, code: 'not_found' }
      if (cur.origin !== 'default') return { ok: false, code: 'wrong_origin' }
      if (
        (cur.state === 'accepted' || cur.state === 'executed') &&
        cur.acceptedBy === 'sully_default'
      )
        return { ok: true, already: true }
      if (cur.state !== 'offered') return { ok: false, code: 'wrong_state' }
      if (cur.sheetHash === null || cur.sheetVersion < 1) return { ok: false, code: 'stale_sheet' }
      const end = st.season.endsAt
      if (
        end === null ||
        now().getTime() < Date.parse(end) - FO_LIMITS.deadlineLeadHours * 3_600_000
      )
        return { ok: false, code: 'before_deadline' }
      put({
        ...cur,
        state: 'accepted',
        acceptedAt: now().toISOString(),
        acceptedBy: 'sully_default',
      })
      return { ok: true, already: false }
    },
    // goals
    getClubSeason: async () => st.season,
    listApprovedContracts: async () =>
      approved()
        .filter((c) => c.playerId !== null)
        .map(toFo),
    insertGoal: async (g) => {
      const r: GoalRow = {
        id: mem.nextGoalId++,
        ...g,
        status: 'proposed',
        fromAt: null,
        result: null,
        proposedAt: now().toISOString(),
        decidedAt: null,
        checkedAt: null,
      }
      st.goals.push(r)
      return { ...r }
    },
    updateGoal: async (id, patch) => {
      const g = st.goals.find((x) => x.id === id)
      if (g === undefined) throw new Error(`no goal ${String(id)}`)
      if (goalOpen(g)) Object.assign(g, patch)
      return { ...g }
    },
    listOpenGoals: async () => st.goals.filter(goalOpen).map((g) => ({ ...g })),
    listGoalsFor: async (playerId, seasonId) =>
      st.goals
        .filter((g) => g.playerId === playerId && g.clubSeasonId === seasonId)
        .map((g) => ({ ...g })),
    listCountedGames: async (playerId, fromIso) =>
      (mem.gamesOf.get(playerId) ?? []).filter((g) => g.playedAt >= fromIso),
    // Talk v3: the dossier's extra reads, from the same in-memory games.
    getPositionSplit: async (playerId: number) => positionSplitOf(mem.gamesOf.get(playerId) ?? []),
    listClubGroupNorms: async (excludePlayerId: number) =>
      clubNormsOf(
        (['F', 'D', 'G'] as const).map((group) => {
          const rows = [...mem.gamesOf.entries()]
            .filter(([id]) => id !== excludePlayerId)
            .map(([, games]) => games.filter((g) => g.position === group))
            .filter((games) => games.length > 0)
          const all = rows.flat()
          const sum = (f: (g: CountedGame) => number): number => all.reduce((n, g) => n + f(g), 0)
          return {
            group,
            games: all.length,
            players: rows.length,
            goals: sum((g) => g.goals),
            assists: sum((g) => g.assists),
            saves: sum((g) => g.saves),
            shotsAgainst: sum((g) => g.shotsAgainst),
          }
        }),
      ),
    getTeamRecordSplit: async (playerId: number) =>
      teamRecordSplitOf(
        mem.record.get(playerId) ?? {
          with: { wins: 0, losses: 0, otl: 0 },
          without: { wins: 0, losses: 0, otl: 0 },
        },
      ),
    listOpenGoalsForCheck: async (): Promise<OpenGoalRow[]> =>
      st.goals.filter(goalOpen).map((g) => ({
        ...g,
        pressLevel: st.players.get(g.playerId)?.pressLevel ?? 'full',
      })),
    loadGoalEvidence: async (goals) => {
      const m = new Map<number, { fromAt: string; games: CountedGame[] }>()
      for (const g of goals) {
        m.set(g.id, {
          fromAt: g.fromAt,
          games: (mem.gamesOf.get(g.playerId) ?? []).filter((x) => x.playedAt >= g.fromAt),
        })
      }
      return m
    },
    applyGoalChecks: async (updates) => {
      const changed: number[] = []
      for (const u of updates) {
        const g = st.goals.find((x) => x.id === u.id)
        if (g === undefined || !goalOpen(g)) continue
        g.status = u.status
        g.result = u.result
        g.checkedAt = u.checkedAt
        changed.push(u.id)
      }
      return changed
    },
  }

  // ── the announcement store ──────────────────────────────────────────────

  const announce: AnnounceStore = {
    getSettings: store.getSettings,
    recordSpend: store.recordSpend,
    recordNewsUsage: store.recordNewsUsage,
    spentOnRef: store.spentOnRef,
    spentSince: store.spentSince,
    newsMonthSpend: store.newsMonthSpend,
    claimAnnouncements: async (limit): Promise<AnnounceRow[]> => {
      const out: AnnounceRow[] = []
      const due = [...st.talks.values()]
        .filter((t) => t.state === 'executed' && t.announcedAt === null)
        .sort((a, b) => a.id - b.id)
        .slice(0, limit)
      for (const t of due) {
        const at = now().toISOString()
        put({ ...t, announcedAt: at })
        const deal = mem.contracts.find((c) => c.id === t.executedContractId)
        const p = st.players.get(t.playerId)
        if (deal === undefined || p === undefined || t.executedAt === null) continue
        out.push({
          id: t.id,
          playerId: t.playerId,
          clubSeasonId: t.clubSeasonId,
          origin: t.origin,
          mode: t.mode,
          executedContractId: deal.id,
          executedAt: t.executedAt,
          acceptedBy: t.acceptedBy,
          threadId: t.threadId,
          announcedAt: at,
          deal: {
            contractType: deal.contractType,
            capHit: deal.capHit,
            lengthYears: deal.lengthYears,
            signedSeasonId: t.clubSeasonId,
          },
          gamertag: p.gamertag,
          name: p.name,
          pressLevel: p.pressLevel,
        })
      }
      return out
    },
    claimChanges: async (limit): Promise<ChangeRow[]> => {
      const out: ChangeRow[] = []
      const talks = [...st.talks.values()].sort((a, b) => a.id - b.id)
      for (const t of talks) {
        if (out.length >= limit) break
        const p = st.players.get(t.playerId)
        if (p === undefined) continue
        if (t.state === 'reversed' && t.announcedAt !== null && !mem.undoAnnounced.has(t.id)) {
          mem.undoAnnounced.add(t.id)
          if (t.baseContractId !== null) {
            out.push({
              id: t.id,
              playerId: t.playerId,
              kind: 'reversed',
              threadId: t.threadId,
              gamertag: p.gamertag,
              name: p.name,
              pressLevel: p.pressLevel,
              deal: null,
            })
          }
        } else if (t.state === 'overridden' && t.announcedAt === null) {
          put({ ...t, announcedAt: now().toISOString() })
          const c = approvedOf(t.playerId)
          out.push({
            id: t.id,
            playerId: t.playerId,
            kind: 'overridden',
            threadId: t.threadId,
            gamertag: p.gamertag,
            name: p.name,
            pressLevel: p.pressLevel,
            deal:
              c === null
                ? null
                : { contractType: c.contractType, capHit: c.capHit, lengthYears: c.lengthYears },
          })
        }
      }
      return out
    },
    audit: async (e) => void st.audits.push({ kind: e.kind, target: e.target, summary: e.summary }),
  }

  // ── the operator's moves (simulator code, not the admin page) ───────────

  const admin: AdminOps = {
    freeze(talkId) {
      const t = row(talkId)
      if (!LIVE.includes(t.state) || t.state === 'frozen') return false
      mem.frozenFrom.set(talkId, t.state)
      put({ ...t, state: 'frozen' })
      return true
    },
    resume(talkId) {
      const t = row(talkId)
      const was = mem.frozenFrom.get(talkId)
      if (t.state !== 'frozen' || was === undefined) return false
      mem.frozenFrom.delete(talkId)
      put({ ...t, state: was })
      return true
    },
    abort(talkId) {
      const t = row(talkId)
      if (!LIVE.includes(t.state)) return false
      put({ ...t, state: 'cancelled', endedReason: 'stopped by the operator' })
      return true
    },
    undo(talkId) {
      const t = row(talkId)
      if (t.state === 'reversed') return { ok: true }
      if (t.state !== 'executed') return { ok: false, code: 'not_executed' }
      const deal = mem.contracts.find((c) => c.id === t.executedContractId)
      if (deal?.status !== 'approved') return { ok: false, code: 'not_current' }
      const base = mem.contracts.find((c) => c.id === t.baseContractId)
      deal.status = 'reversed'
      if (base !== undefined) base.status = 'approved'
      put({ ...t, state: 'reversed', endedReason: UNDO_REASON })
      return { ok: true }
    },
    override(playerId, terms, note) {
      const base = approvedOf(playerId)
      if (base !== null) base.status = 'superseded'
      mem.contracts.push({
        id: mem.nextContractId++,
        ownerKey: base?.ownerKey ?? `p${String(playerId)}`,
        playerId,
        name: base?.name ?? st.players.get(playerId)?.name ?? 'Player',
        isAi: false,
        contractType: terms.contractType,
        capHit: terms.capHit,
        lengthYears: terms.seasons,
        signedIndex: st.season.index,
        status: 'approved',
        proposedBy: 'gm',
        batch: null,
      })
      if (note !== null) mem.overrideNotes.set(playerId, note)
      // An open talk of this player closes in the same step.
      for (const t of st.talks.values()) {
        if (t.playerId === playerId && LIVE.includes(t.state)) {
          put({ ...t, state: 'overridden', endedReason: 'overridden by the operator' })
        }
      }
    },
    setNoSign(playerId, on) {
      if (on) mem.noSign.add(playerId)
      else mem.noSign.delete(playerId)
    },
  }

  // ── interleaving ────────────────────────────────────────────────────────

  if (init.jitter === true) {
    const rec = store as unknown as Record<string, unknown>
    for (const key of Object.keys(rec)) {
      const fn = rec[key]
      if (typeof fn !== 'function') continue
      rec[key] = async (...args: unknown[]) => {
        const n = Math.floor(init.rng() * 4)
        for (let i = 0; i < n; i++) await Promise.resolve()
        return (fn as (...a: unknown[]) => unknown)(...args)
      }
    }
  }

  return { store, st, mem, hooks, admin, announce, web, capSheet }
}
