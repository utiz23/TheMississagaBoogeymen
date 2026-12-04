import {
  FO_LIMITS,
  sheetHash,
  validateSheet,
  type AcceptedBy,
  type DeadlineCandidate,
  type DealTerms,
  type ExecResult,
  type FoClubSeason,
  type FoContract,
  type FoPlayer,
  type FoPressLevel,
  type FoSettings,
  type GoalRow,
  type NegotiationRow,
  type NegotiationState,
  type Snapshot,
} from '@eanhl/db/front-office'
import { testConfig, fakeOps, fakeWeb, capSheet, SNAPSHOT } from './flow-testkit.ts'
import type { DeadlineDeps, FoDeadlineStore } from './deadline.ts'
import type { CapSheetView } from './web.ts'

/**
 * Fakes for the deadline run (F11): an in-memory store that keeps the rules of the F5 queries the
 * run leans on (the hard filters of `listDeadlineCandidates`, one `default` row per player per
 * season, a sheet needs a real hash and a legal sheet, Sully's accept only for a `default` row and
 * only at or after the deadline, once-only execution). No database, no Discord, no model, no
 * network. Names are placeholders.
 *
 * Dates: `ends_at` is 2027-01-14 00:00 UTC (2027-01-13 17:00 in Edmonton); the deadline is 24
 * hours before it, 2027-01-12 17:00 in Edmonton.
 */

export const ENDS_AT = '2027-01-14T00:00:00.000Z'
export const DEADLINE = new Date('2027-01-13T00:00:00.000Z')
export const AFTER_DEADLINE = '2027-01-13T00:05:00.000Z'
export const BEFORE_DEADLINE = '2027-01-12T20:00:00.000Z'
export const DL_SEASON_ID = 27

export const SEASON: FoClubSeason = {
  id: DL_SEASON_ID,
  label: 'Season 2, NHL 27',
  index: 5,
  startsAt: '2026-11-19T07:00:00.000Z',
  endsAt: ENDS_AT,
}

export const SETTINGS_DEADLINE_ON: FoSettings = {
  talksOn: false,
  goalsOn: false,
  deadlineOn: true,
  talkCapUsd: FO_LIMITS.talkCapUsd,
  monthCapUsd: FO_LIMITS.monthCapUsd,
  roundCap: FO_LIMITS.roundCap,
}

export const termsOf = (capHit: number, seasons = 3): DealTerms => ({
  contractType: 'one-way',
  capHit,
  seasons,
})

/** The standing offer of `SNAPSHOT` at good will 0 and coach 0 (F = 4,000,000, term 3). */
export const STANDING_4M = termsOf(4_000_000, 3)

export const snapshotOf = (capHit: number, seasons = 3): Snapshot => ({
  ...SNAPSHOT,
  fair: { contractType: 'one-way', capHit, seasons, value: 0.4 },
})

export interface CandidateOpts {
  pressLevel?: FoPressLevel
  discordId?: string | null
  capHit?: number
  signedThisSeason?: boolean
  /** Ray's last offer on the table (needs `talkState`). */
  lastOffer?: DealTerms | null
  /** The state of his `talks` row; none when omitted. */
  talkState?: NegotiationState
  /** The snapshot frozen into his talk. */
  talkSnapshot?: Snapshot
}

export interface BaseCandidate {
  player: FoPlayer
  contract: FoContract
  signedThisSeason: boolean
  lastOffer: DealTerms | null
  talkId: number | null
}

/** A one-season-left deal: signed in index 5, length 1, the current index is 5. */
export const contractOf = (playerId: number, capHit = 3_000_000): FoContract => ({
  id: 100 + playerId,
  playerId,
  contractType: 'one-way',
  capHit,
  lengthYears: 1,
  signedIndex: 5,
})

export const playerOf = (id: number, pressLevel: FoPressLevel = 'full'): FoPlayer => ({
  id,
  gamertag: `gt_player_${String.fromCharCode(64 + id)}`,
  name: `Player ${String.fromCharCode(64 + id)}`,
  discordId: `7000000000000000${String(id).padStart(2, '0')}`,
  pressLevel,
  isMember: true,
})

export interface FakeDeadlineState {
  settings: FoSettings
  season: FoClubSeason | null
  base: Map<number, BaseCandidate>
  talks: Map<number, NegotiationRow>
  noSign: Set<number>
  goals: Map<number, GoalRow[]>
  coach: Map<number, -1 | 0 | 1>
  audits: { kind: string; target: string; summary: string }[]
  dealsWritten: { talkId: number; playerId: number; terms: DealTerms; contractId: number }[]
  execForce: Map<number, ExecResult>
  execCalls: number
  acceptCalls: number
  nextId: number
}

const LIVE = new Set<NegotiationState>(['open', 'offered', 'accepted', 'parked', 'frozen', 'idle'])
const NOT_A_TALK = new Set<NegotiationState>(['cancelled', 'overridden', 'reversed'])
const FORBIDDEN_TARGET = new Set<NegotiationState>([
  'executed',
  'accepted',
  'reversed',
  'overridden',
  'cancelled',
])

const blankTalk = (
  id: number,
  p: {
    playerId: number
    clubSeasonId: number
    origin: 'talks' | 'default'
    state: NegotiationState
    base: number | null
    snapshot: Snapshot
    at: string
  },
): NegotiationRow => ({
  id,
  playerId: p.playerId,
  clubSeasonId: p.clubSeasonId,
  origin: p.origin,
  state: p.state,
  mode: 'self',
  baseContractId: p.base,
  snapshot: p.snapshot,
  patience: FO_LIMITS.patienceStart,
  roundsUsed: 0,
  threadId: null,
  openedAt: p.at,
  lastPlayerAt: null,
  sheetVersion: 0,
  sheet: null,
  sheetHash: null,
  acceptedAt: null,
  acceptedBy: null,
  executedContractId: null,
  executedAt: null,
  announcedAt: null,
  endedReason: null,
})

export function fakeDeadlineStore(
  now: () => Date,
  over: Partial<FakeDeadlineState> = {},
): {
  store: FoDeadlineStore
  st: FakeDeadlineState
  addCandidate: (id: number, o?: CandidateOpts) => void
} {
  const st: FakeDeadlineState = {
    settings: SETTINGS_DEADLINE_ON,
    season: SEASON,
    base: new Map(),
    talks: new Map(),
    noSign: new Set(),
    goals: new Map(),
    coach: new Map(),
    audits: [],
    dealsWritten: [],
    execForce: new Map(),
    execCalls: 0,
    acceptCalls: 0,
    nextId: 1,
    ...over,
  }

  const addCandidate = (id: number, o: CandidateOpts = {}): void => {
    let talkId: number | null = null
    if (o.talkState !== undefined) {
      talkId = st.nextId++
      const t = blankTalk(talkId, {
        playerId: id,
        clubSeasonId: DL_SEASON_ID,
        origin: 'talks',
        state: o.talkState,
        base: 100 + id,
        snapshot: o.talkSnapshot ?? SNAPSHOT,
        at: '2026-12-10T18:00:00.000Z',
      })
      st.talks.set(talkId, t)
    }
    st.base.set(id, {
      player: {
        ...playerOf(id, o.pressLevel ?? 'full'),
        discordId: o.discordId === undefined ? playerOf(id).discordId : o.discordId,
      },
      contract: contractOf(id, o.capHit),
      signedThisSeason: o.signedThisSeason ?? false,
      lastOffer: o.lastOffer ?? null,
      talkId,
    })
  }

  const row = (id: number): NegotiationRow => {
    const t = st.talks.get(id)
    if (t === undefined) throw new Error(`no talk ${String(id)}`)
    return t
  }
  const put = (t: NegotiationRow): NegotiationRow => (st.talks.set(t.id, t), t)

  const store: FoDeadlineStore = {
    getSettings: async () => st.settings,
    getClubSeason: async () => st.season,
    getPlayer: async (id) => st.base.get(id)?.player ?? null,
    listGoalsFor: async (playerId) => st.goals.get(playerId) ?? [],
    getCoachWord: async (playerId) => st.coach.get(playerId) ?? 0,
    listNoSignPlayerIds: async () => [...st.noSign],

    // The hard filters of the real query: no executed negotiation this season, no flag.
    listDeadlineCandidates: async (): Promise<DeadlineCandidate[]> => {
      const out: DeadlineCandidate[] = []
      for (const b of st.base.values()) {
        if (st.noSign.has(b.player.id)) continue
        const mine = [...st.talks.values()].filter(
          (t) => t.playerId === b.player.id && t.clubSeasonId === DL_SEASON_ID,
        )
        if (mine.some((t) => t.state === 'executed')) continue
        const talk =
          [...mine].reverse().find((t) => t.origin === 'talks' && !NOT_A_TALK.has(t.state)) ?? null
        out.push({
          player: b.player,
          contract: b.contract,
          talk,
          lastOffer: talk === null ? null : (b.lastOffer ?? talk.sheet?.terms ?? null),
          states: mine.map((t) => t.state),
          signedThisSeason: b.signedThisSeason,
        })
      }
      return out
    },

    findLiveNegotiation: async (playerId, seasonId, origin) =>
      [...st.talks.values()]
        .filter(
          (t) =>
            t.playerId === playerId &&
            t.clubSeasonId === seasonId &&
            t.origin === origin &&
            LIVE.has(t.state),
        )
        .at(-1) ?? null,

    openNegotiation: async (n) => {
      const clash = [...st.talks.values()].some(
        (t) =>
          t.playerId === n.playerId &&
          t.clubSeasonId === n.clubSeasonId &&
          t.origin === n.origin &&
          t.state !== 'cancelled',
      )
      if (clash) return { ok: false, code: 'exists' }
      const t = blankTalk(st.nextId++, {
        playerId: n.playerId,
        clubSeasonId: n.clubSeasonId,
        origin: n.origin,
        state: 'open',
        base: n.baseContractId,
        snapshot: n.snapshot,
        at: now().toISOString(),
      })
      return {
        ok: true,
        row: put({ ...t, mode: n.mode, threadId: n.threadId, patience: n.patience }),
      }
    },

    updateNegotiation: async (id, patch) => {
      const cur = row(id)
      if (
        cur.state === 'executed' ||
        cur.state === 'reversed' ||
        cur.state === 'overridden' ||
        cur.state === 'cancelled'
      )
        return cur
      if (patch.state !== undefined && FORBIDDEN_TARGET.has(patch.state))
        throw new RangeError(`updateNegotiation may not set state ${patch.state}`)
      return put({ ...cur, ...patch })
    },

    setSheet: async ({ talkId, version, sheet, hash }) => {
      const cur = st.talks.get(talkId)
      if (cur === undefined) return { ok: false, code: 'not_found' }
      if (cur.state !== 'open' && cur.state !== 'offered') return { ok: false, code: 'not_open' }
      if (version <= cur.sheetVersion) return { ok: false, code: 'stale_version' }
      if (sheet.talkId !== talkId || sheet.version !== version)
        return { ok: false, code: 'bad_sheet' }
      if (sheetHash(talkId, version, sheet.terms, cur.clubSeasonId) !== hash)
        return { ok: false, code: 'bad_hash' }
      if (!validateSheet(sheet.terms, cur.snapshot).ok) return { ok: false, code: 'bad_sheet' }
      put({ ...cur, sheet, sheetHash: hash, sheetVersion: version, state: 'offered' })
      return { ok: true }
    },

    // B2: only a `default` row, only `offered`, only at or after season end minus 24 h.
    acceptDefault: async (talkId) => {
      st.acceptCalls++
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
      const end = st.season?.endsAt
      if (
        end == null ||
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

    executeAgreedDeal: async (id, acceptedBy: AcceptedBy): Promise<ExecResult> => {
      st.execCalls++
      const cur = row(id)
      if (cur.state === 'executed')
        return { status: 'already_done', contractId: cur.executedContractId }
      if (cur.state !== 'accepted' || cur.acceptedBy !== acceptedBy)
        return { status: 'not_accepted' }
      const forced = st.execForce.get(cur.playerId)
      if (forced !== undefined) {
        put({ ...cur, state: forced.status === 'blocked_stale' ? 'blocked_stale' : 'blocked' })
        return forced
      }
      const contractId = 500 + st.dealsWritten.length
      st.dealsWritten.push({
        talkId: id,
        playerId: cur.playerId,
        terms: cur.sheet?.terms ?? termsOf(0),
        contractId,
      })
      put({
        ...cur,
        state: 'executed',
        executedContractId: contractId,
        executedAt: now().toISOString(),
      })
      return { status: 'executed', contractId }
    },

    audit: async (kind, detail) => {
      const d = detail as { target: string; summary: string }
      st.audits.push({ kind, target: d.target, summary: d.summary })
    },
  }
  return { store, st, addCandidate }
}

/** A cap sheet whose deals are the given expiring players plus a filler, with a chosen cap. */
export function capSheetOf(
  playerIds: readonly number[],
  o: { cap?: number; filler?: number; capHits?: Record<number, number> } = {},
): CapSheetView {
  const base = capSheet()
  const deals: CapSheetView['deals'] = [
    ...playerIds.map((id) => ({
      ownerKey: `p${String(id)}`,
      playerId: id,
      name: playerOf(id).gamertag,
      isAi: false,
      contractType: 'one-way',
      capHit: o.capHits?.[id] ?? 3_000_000,
      lengthYears: 1,
      signedIndex: 5,
      yearsLeft: 1,
    })),
    {
      ownerKey: 'ai:filler',
      playerId: null,
      name: 'Filler',
      isAi: true,
      contractType: 'two-way',
      capHit: o.filler ?? 60_000_000,
      lengthYears: 4,
      signedIndex: 5,
      yearsLeft: 4,
    },
  ]
  return {
    ...base,
    cap: o.cap ?? 104_000_000,
    payroll: deals.reduce((a, d) => a + d.capHit, 0),
    deals,
  }
}

export interface DeadlineRig {
  deps: DeadlineDeps
  store: FoDeadlineStore
  st: FakeDeadlineState
  ops: ReturnType<typeof fakeOps>
  web: ReturnType<typeof fakeWeb>
  logs: string[]
  clock: { now: Date }
  scored: { calls: number; closed: number }
  addCandidate: (id: number, o?: CandidateOpts) => void
}

/** A rig with the clock just after the deadline, `deadline_on` ON, live mode, `n` plain candidates. */
export function makeDeadlineRig(
  opts: {
    now?: string
    mode?: 'trial' | 'live'
    candidates?: Record<number, CandidateOpts>
    store?: Partial<FakeDeadlineState>
    cap?: Parameters<typeof capSheetOf>[1]
    fair?: Snapshot
  } = {},
): DeadlineRig {
  const clock = { now: new Date(opts.now ?? AFTER_DEADLINE) }
  const { store, st, addCandidate } = fakeDeadlineStore(() => clock.now, opts.store)
  const candidates: Record<number, CandidateOpts> = opts.candidates ?? {
    1: {},
    2: {},
    3: {},
    4: {},
  }
  const ids = Object.keys(candidates).map(Number)
  for (const id of ids) addCandidate(id, candidates[id])
  const web = fakeWeb({
    fair: { status: 'ok', snapshot: opts.fair ?? SNAPSHOT },
    cap: { status: 'ok', sheet: capSheetOf(ids, opts.cap) },
  })
  const ops = fakeOps()
  const logs: string[] = []
  const scored = { calls: 0, closed: 0 }
  const deps: DeadlineDeps = {
    store,
    ops,
    web,
    config: testConfig(opts.mode ?? 'live'),
    log: (m) => logs.push(m),
    now: () => clock.now,
    scoreGoals: async () => {
      scored.calls++
      return scored.closed
    },
    sleep: async () => undefined,
  }
  return { deps, store, st, ops, web, logs, clock, scored, addCandidate }
}
