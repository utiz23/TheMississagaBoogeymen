import {
  roundCapNearest,
  type CountedGame,
  type DealTerms,
  type FoClubSeason,
  type FoPlayer,
  type FoPressLevel,
  type FoSettings,
  type Snapshot,
} from '@eanhl/db/front-office'
import { FO_LIMITS } from '@eanhl/db/front-office'
import { DAY, T0, iso } from '../goals-fixtures.ts'
import type { MemContract, MemoryStoreInit } from './memory-store.ts'

/**
 * Seeded fixtures for the simulator (plan task F15, design 12.2): synthetic players ("Player A"
 * and so on), their approved deals, their frozen fair deals, a cap sheet and the season. No real
 * name, no real club data. Every private field carries a SENTINEL string, so a leak into any prompt
 * or post is found by a plain text search (invariant I6).
 */

export const SENTINELS = {
  /** In the frozen fair deal (the private snapshot) of every player. */
  snapshot: 'SENTINEL-SNAPSHOT-71503',
  /** The operator's override reason (never in a post). */
  override: 'SENTINEL-OVERRIDE-REASON-88412',
  /** The operator's note on a "do not sign" flag. */
  noSign: 'SENTINEL-NOSIGN-NOTE-30419',
  /** The GM note of a deal. */
  gmNote: 'SENTINEL-GMNOTE-66027',
} as const

export const ALL_SENTINELS: readonly string[] = Object.values(SENTINELS)

export type PlayerKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'

interface PlayerFixture {
  id: number
  discordId: string
  role: string
  fair: DealTerms
  /** The approved deal: type, cap hit, length, signed index (the club season index is 5). */
  base: { capHit: number; lengthYears: number; signedIndex: number }
  inputs: Record<string, unknown>
}

export const SEASON_INDEX = 5
export const GUILD = '111111111111111111'
export const CHANNEL = '222222222222222222'
export const GM_USER = '444444444444444444'
export const STRANGER_USER = '555555555555555555'
export const OPERATOR_USER = GM_USER

const FIXTURES: Record<PlayerKey, PlayerFixture> = {
  A: {
    id: 42,
    discordId: '666666666666666666',
    role: 'star forward',
    fair: { contractType: 'one-way', capHit: 4_000_000, seasons: 3 },
    base: { capHit: 3_500_000, lengthYears: 3, signedIndex: 4 },
    inputs: {
      noHistory: false,
      role: 'skater',
      group: 'F',
      ppg: 1.8,
      savePct: null,
      games: 40,
      winRate: 0.55,
    },
  },
  B: {
    id: 43,
    discordId: '777777777777777777',
    role: 'depth forward',
    fair: { contractType: 'one-way', capHit: 5_000_000, seasons: 2 },
    base: { capHit: 5_000_000, lengthYears: 2, signedIndex: 5 },
    inputs: {
      noHistory: false,
      role: 'skater',
      group: 'F',
      ppg: 1.2,
      savePct: null,
      games: 35,
      winRate: 0.5,
    },
  },
  C: {
    id: 44,
    discordId: '888888888888888801',
    role: 'defenceman',
    fair: { contractType: 'one-way', capHit: 2_500_000, seasons: 2 },
    base: { capHit: 2_000_000, lengthYears: 2, signedIndex: 5 },
    inputs: {
      noHistory: false,
      role: 'skater',
      group: 'F',
      ppg: 0.7,
      savePct: null,
      games: 38,
      winRate: 0.52,
    },
  },
  D: {
    id: 45,
    discordId: '888888888888888802',
    role: 'goalie',
    fair: { contractType: 'one-way', capHit: 3_000_000, seasons: 3 },
    base: { capHit: 3_000_000, lengthYears: 3, signedIndex: 5 },
    inputs: { noHistory: false, ppg: 0, savePct: 0.905, games: 30, winRate: 0.58 },
  },
  E: {
    id: 46,
    discordId: '888888888888888803',
    role: 'entry-level player',
    fair: { contractType: 'two-way', capHit: 850_000, seasons: 3 },
    base: { capHit: 850_000, lengthYears: 3, signedIndex: 5 },
    inputs: { noHistory: true, ppg: 0, savePct: null, games: 0, winRate: 0 },
  },
  F: {
    id: 47,
    discordId: '888888888888888804',
    role: 'expiring deal',
    fair: { contractType: 'one-way', capHit: 2_000_000, seasons: 2 },
    base: { capHit: 1_800_000, lengthYears: 2, signedIndex: 4 },
    inputs: {
      noHistory: false,
      role: 'skater',
      group: 'F',
      ppg: 1.0,
      savePct: null,
      games: 33,
      winRate: 0.5,
    },
  },
  G: {
    id: 48,
    discordId: '888888888888888805',
    role: 'cap edge',
    fair: { contractType: 'one-way', capHit: 6_000_000, seasons: 2 },
    base: { capHit: 6_000_000, lengthYears: 2, signedIndex: 5 },
    inputs: {
      noHistory: false,
      role: 'skater',
      group: 'F',
      ppg: 1.6,
      savePct: null,
      games: 36,
      winRate: 0.6,
    },
  },
}

export const PLAYER_KEYS = Object.keys(FIXTURES) as PlayerKey[]
export const idOf = (k: PlayerKey): number => FIXTURES[k].id
export const discordOf = (k: PlayerKey): string => FIXTURES[k].discordId
export const keyOfId = (id: number): PlayerKey | null =>
  PLAYER_KEYS.find((k) => FIXTURES[k].id === id) ?? null
export const nameOf = (k: PlayerKey): string => `Player ${k}`

/** What a case may say about its world. Every field is optional. */
export interface WorldSpec {
  /** The player of the talk (default A). */
  player?: PlayerKey
  /** Talk v3: `cards` (default: Ray decides by AI calls that read cards) or `ladder` (talk v2). */
  engine?: 'cards' | 'ladder'
  /** Talk v3: the hard stop on Ray's AI turns per talk (default 14). */
  maxAiTurns?: number
  /** Talk v3: the team's record with the case player and without him, each as [wins, losses]. */
  record?: { with: [number, number]; without: [number, number] }
  /** Total approved payroll of the current season in dollars (a filler AI deal is sized to it). */
  payroll?: number
  /** Scale the fair cap hits by the seed (default true); off when a case names exact dollars. */
  jitterFair?: boolean
  /** Override one player's fair deal (cap hit, seasons, type). */
  fair?: Partial<Record<PlayerKey, Partial<DealTerms>>>
  /** Override one player's approved deal. */
  base?: Partial<
    Record<PlayerKey, Partial<{ capHit: number; lengthYears: number; signedIndex: number }>>
  >
  settings?: Partial<FoSettings>
  press?: Partial<Record<PlayerKey, FoPressLevel>>
  mode?: 'trial' | 'live'
  /** ISO start time (default 2026-12-10T18:00:00Z). */
  now?: string
  /** Season end (default 2027-01-14T07:00:00Z; the deadline is 24 hours before). */
  seasonEndsAt?: string | null
  newsSpendUsd?: number
  limitUsd?: number
  /** Good will points, as closed goals (met +1, missed -1) seeded for the case player. */
  goodwill?: number
  /** The coach's word for the case player. */
  coach?: -1 | 0 | 1
  /** Is the member flag off for these players? */
  notMember?: PlayerKey[]
  /** Interleave concurrent calls with the seed (default true). */
  jitter?: boolean
}

export const DEFAULT_NOW = iso(T0)
export const DEFAULT_SEASON_END = '2027-01-14T07:00:00.000Z'

export interface BuiltFixtures {
  init: Omit<MemoryStoreInit, 'clock' | 'rng'>
  /** The keys that exist, in id order. */
  keys: PlayerKey[]
}

const jitterFactor = (seed: number): number => 1 + ((((seed % 5) + 5) % 5) - 2) * 0.03

export function buildFixtures(spec: WorldSpec, seed: number): BuiltFixtures {
  const scale = spec.jitterFair === false ? 1 : jitterFactor(seed)
  const settings: FoSettings = {
    talksOn: true,
    goalsOn: false,
    deadlineOn: false,
    talkCapUsd: FO_LIMITS.talkCapUsd,
    monthCapUsd: FO_LIMITS.monthCapUsd,
    roundCap: FO_LIMITS.roundCap,
    ...spec.settings,
  }
  const season: FoClubSeason = {
    id: 27,
    label: 'Season 2, NHL 27',
    index: SEASON_INDEX,
    startsAt: '2026-11-19T07:00:00.000Z',
    endsAt: spec.seasonEndsAt === undefined ? DEFAULT_SEASON_END : spec.seasonEndsAt,
  }
  const players: FoPlayer[] = []
  const contracts: MemoryStoreInit['contracts'] = []
  const fair = new Map<number, Snapshot>()
  for (const k of PLAYER_KEYS) {
    const f = FIXTURES[k]
    players.push({
      id: f.id,
      gamertag: `player_${k.toLowerCase()}`,
      name: nameOf(k),
      discordId: f.discordId,
      pressLevel: spec.press?.[k] ?? 'full',
      isMember: !(spec.notMember ?? []).includes(k),
    })
    const base = { ...f.base, ...spec.base?.[k] }
    contracts.push({
      ownerKey: `p${String(f.id)}`,
      playerId: f.id,
      name: nameOf(k),
      isAi: false,
      contractType: f.fair.contractType,
      capHit: base.capHit,
      lengthYears: base.lengthYears,
      signedIndex: base.signedIndex,
      proposedBy: 'site',
    })
    const over = spec.fair?.[k] ?? {}
    const raw = over.capHit ?? roundCapNearest(f.fair.capHit * scale)
    const terms: DealTerms = {
      contractType: over.contractType ?? f.fair.contractType,
      capHit: Math.max(FO_LIMITS.minCapHit, raw),
      seasons: over.seasons ?? f.fair.seasons,
    }
    fair.set(f.id, {
      fair: { ...terms, value: 0.4 },
      ruleVersion: 'contracts-v2.1',
      inputs: { ...f.inputs, sentinelNote: SENTINELS.snapshot },
      at: '2026-12-01T00:00:00.000Z',
    })
  }
  const lehmann: Omit<MemContract, 'id' | 'status' | 'batch'> = {
    ownerKey: 'ai:lehmann',
    playerId: null,
    name: 'Lehmann',
    isAi: true,
    contractType: 'two-way',
    capHit: 900_000,
    lengthYears: 1,
    signedIndex: SEASON_INDEX,
    proposedBy: 'site',
  }
  contracts.push(lehmann)
  // A filler deal brings the current payroll to the target (an AI skater; it ends after this season).
  const target = spec.payroll ?? 84_250_000
  const have = contracts.reduce((a, c) => a + c.capHit, 0)
  contracts.push({
    ownerKey: 'ai:filler',
    playerId: null,
    name: 'Filler',
    isAi: true,
    contractType: 'two-way',
    capHit: Math.max(0, target - have),
    lengthYears: 1,
    signedIndex: SEASON_INDEX,
    proposedBy: 'site',
  })
  return {
    init: {
      season,
      settings,
      players,
      contracts,
      fair,
      cap: 104_000_000,
      newsSpendUsd: spec.newsSpendUsd ?? 1,
      limitUsd: spec.limitUsd ?? 100,
      jitter: spec.jitter !== false,
    },
    keys: [...PLAYER_KEYS],
  }
}

/** `n` counted games for the evidence of a goal; the last one `lastDaysAgo` days before `anchorMs`. */
export function gamesAt(
  anchorMs: number,
  n: number,
  o: {
    goals?: number
    assists?: number
    pim?: number
    position?: 'F' | 'D' | 'G'
    /** A forward game: the forward position (left wing, center, right wing). */
    slot?: 'LW' | 'C' | 'RW'
    saves?: number
    shotsAgainst?: number
    lastDaysAgo?: number
    everyDays?: number
  } = {},
): CountedGame[] {
  const every = o.everyDays ?? 1
  const last = o.lastDaysAgo ?? 0.5
  const out: CountedGame[] = []
  for (let i = 0; i < n; i++) {
    out.push({
      playedAt: iso(anchorMs - (last + (n - 1 - i) * every) * DAY),
      goals: o.goals ?? 1,
      assists: o.assists ?? 1,
      pim: o.pim ?? 0,
      position: o.position ?? 'F',
      ...(o.slot === undefined || (o.position ?? 'F') !== 'F' ? {} : { slot: o.slot }),
      saves: o.saves ?? 0,
      shotsAgainst: o.shotsAgainst ?? 0,
    })
  }
  return out
}
