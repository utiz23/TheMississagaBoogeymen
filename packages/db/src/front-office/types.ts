// Front office vocabulary (step 1): the words every later task shares. Types and small constant
// lists only. Its one import is a type from ./constants.js: no ORM, no clock, no random. The store interface at the bottom is the one
// seam between the service and the database, so the simulator can implement it in memory.
// Dates cross the interface as ISO 8601 strings (UTC), money as whole dollars (integers),
// USD spend as numbers.

import type { NegotiationState } from './constants.js'

export const FO_ORIGINS = ['talks', 'default'] as const
/** `talks` = a player opened talks; `default` = the deadline default run (design 13). */
export type Origin = (typeof FO_ORIGINS)[number]

export const FO_MODES = ['self', 'agent'] as const
/** `self` = the player speaks; `agent` = Sully argues for him (design 7.2). Never read by the rules. */
export type Mode = (typeof FO_MODES)[number]

export const FO_REASON_KEYS = [
  'goal_met',
  'contract_year',
  'term_trade',
  'stat_cited',
  'comparable_asked',
] as const
/** The only reasons that let Ray move up (design 5.4). */
export type ReasonKey = (typeof FO_REASON_KEYS)[number]

export const FO_CONTRACT_TYPES = ['two-way', 'one-way'] as const
export type FoContractType = (typeof FO_CONTRACT_TYPES)[number]

export interface DealTerms {
  contractType: FoContractType
  /** Whole dollars, in $25K steps. */
  capHit: number
  /** Seasons, 1 to 7, this one included (design 5.5). */
  seasons: number
}

/** The fair deal, frozen when talks open (design 5.1). PRIVATE: never in a prompt or a post. */
export interface Snapshot {
  fair: DealTerms & { value: number }
  ruleVersion: string
  inputs: unknown
  /** ISO time the snapshot was frozen. */
  at: string
}

export const FO_INTENT_KINDS = [
  'ask',
  'counter',
  'question',
  'accept_attempt',
  'chat',
  'walk',
  'agent_on',
  'agent_off',
  'abuse',
] as const
export type IntentKind = (typeof FO_INTENT_KINDS)[number]

/** What the player's message means, read by the fast model. It binds nothing (design 4). */
export interface Intent {
  kind: IntentKind
  terms?: Partial<DealTerms>
  reasons: { kind: ReasonKey; cite?: number }[]
  asksAbout?: string
}

export const FO_STANCES = ['hold', 'move', 'final', 'agree', 'close', 'reply_only'] as const
export type Stance = (typeof FO_STANCES)[number]

/** What the code decided this turn. The AI writes words from this and may not add a number. */
export interface Decision {
  stance: Stance
  offer: DealTerms | null
  reasonKeys: ReasonKey[]
  patienceDelta: number
  /** The only numbers a line may carry this turn. */
  allowedNumbers: number[]
  sullyLine: 'none' | 'final_advice' | 'nudge'
  halLine: boolean
}

/**
 * The term sheet: fixed, code-made text (design 6.3). Its hash (see `sheetHash` in F2) binds the
 * Accept button to exactly these terms. `Sheet` is defined here so F2 imports it; do not redefine.
 */
export interface Sheet {
  talkId: number
  version: number
  terms: DealTerms
  /** Label of the first season, e.g. "Season 2". */
  startSeasonLabel: string
  /** Label of the last season of the deal. */
  endSeasonLabel: string
  /** The exact words posted. */
  text: string
}

export const FO_ACCEPTED_BY = ['player', 'sully_default'] as const
export type AcceptedBy = (typeof FO_ACCEPTED_BY)[number]

// --- Goals (design 10.1) ---

export const FO_GOAL_SETTERS = ['ray', 'hal', 'bunk'] as const
export type GoalSetter = (typeof FO_GOAL_SETTERS)[number]

export const FO_GOAL_STATUSES = [
  'proposed',
  'active',
  'met',
  'partly',
  'missed',
  'void',
  'declined',
  'expired',
] as const
export type GoalStatus = (typeof FO_GOAL_STATUSES)[number]

// --- Store rows (what the service sees; the real store maps database rows to these) ---

/** How much the news desk may write about a player (same words as `PRESS_LEVELS`). */
export type FoPressLevel = 'full' | 'easy' | 'out'

export interface FoSettings {
  talksOn: boolean
  goalsOn: boolean
  deadlineOn: boolean
  talkCapUsd: number
  monthCapUsd: number
  roundCap: number
}

export interface FoClubSeason {
  id: number
  label: string
  /** Position of this club season in the cap check's season count (`currentIndex`). */
  index: number
  startsAt: string
  /** The deadline is this minus `deadlineLeadHours`. Read each time, never cached. */
  endsAt: string
}

export interface FoPlayer {
  id: number
  gamertag: string
  /** The Discord user id; null for a player with no login. */
  discordId: string | null
  pressLevel: FoPressLevel
  isMember: boolean
}

/** One approved deal, as the cap check needs it. */
export interface FoContract {
  id: number
  playerId: number
  contractType: FoContractType
  capHit: number
  lengthYears: number
  signedIndex: number
}

export interface NegotiationRow {
  id: number
  playerId: number
  clubSeasonId: number
  origin: Origin
  state: NegotiationState
  mode: Mode
  /** The approved deal when talks opened; execution refuses if it changed (design 8.3). */
  baseContractId: number | null
  /** PRIVATE. */
  snapshot: Snapshot
  patience: number
  roundsUsed: number
  threadId: string | null
  openedAt: string
  lastPlayerAt: string | null
  sheetVersion: number
  sheet: Sheet | null
  sheetHash: string | null
  acceptedAt: string | null
  acceptedBy: AcceptedBy | null
  executedContractId: number | null
  executedAt: string | null
  announcedAt: string | null
  endedReason: string | null
  // `override_note` is private and is NOT on this row: only the admin side reads or writes it.
}

export type NegotiationPatch = Partial<
  Omit<NegotiationRow, 'id' | 'playerId' | 'clubSeasonId' | 'origin' | 'snapshot' | 'openedAt'>
>

export interface NewNegotiation {
  playerId: number
  clubSeasonId: number
  origin: Origin
  mode: Mode
  baseContractId: number | null
  snapshot: Snapshot
  threadId: string | null
  patience: number
}

/** One decision, for audit and replay. The player's text is NOT stored (design 13). */
export interface TurnRow {
  negotiationId: number
  round: number
  intent: IntentKind
  decision: Decision
  createdAt: string
}

export type SpendKind = 'talk' | 'goal' | 'dot' | 'announce'

export interface SpendRow {
  kind: SpendKind
  /** Talk id or goal id; null for the monthly kinds. */
  refId: number | null
  usd: number
  /** ISO time. */
  at: string
}

/**
 * One model call for the normal `news_ai_usage` table (`write` or `review`; no CHECK change). The
 * same call also writes a `front_office_spend` row (`SpendRow`), so the Press Box overview and the
 * global monthly limit keep working (design 9).
 */
export interface FoUsageRow {
  purpose: 'write' | 'review'
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
}

export interface GoalRow {
  id: number
  playerId: number
  clubSeasonId: number
  setter: GoalSetter
  /** One of the F4 goal kinds (kept as text here; F4 narrows it). */
  kind: string
  /** jsonb: target, window and the numbers the target came from. */
  spec: unknown
  status: GoalStatus
  fromAt: string | null
  /** jsonb: the evidence the check used. */
  result: unknown
  threadId: string | null
  proposedAt: string
  decidedAt: string | null
  checkedAt: string | null
}

export type NewGoal = Pick<
  GoalRow,
  'playerId' | 'clubSeasonId' | 'setter' | 'kind' | 'spec' | 'threadId'
>
export type GoalPatch = Partial<
  Pick<GoalRow, 'spec' | 'status' | 'fromAt' | 'result' | 'threadId' | 'decidedAt' | 'checkedAt'>
>

/** One counted game of a player (design 10.1: `m.result <> 'DNF'`, active title). */
export interface CountedGame {
  playedAt: string
  goals: number
  assists: number
  pim: number
  /** The group he played: forward, defence or goalie. */
  position: 'F' | 'D' | 'G'
  saves: number
  shotsAgainst: number
}

export type ExecResult =
  | { status: 'executed'; contractId: number }
  | { status: 'already_done'; contractId: number | null }
  | { status: 'blocked_stale' }
  | { status: 'blocked_cap'; season: number; payroll: number; over: number }
  | { status: 'blocked_range'; code: string }
  | { status: 'not_accepted' }

/**
 * Everything the service needs from the outside, in one interface (design 14). The real store
 * (F5 queries plus the F7 web call) and the simulator's in-memory store both implement it.
 * Later tasks may add a method; they add it here, so the simulator never falls behind.
 * A failed read of settings must come back as all switches OFF.
 */
export interface FoStore {
  // settings and roster
  getSettings(): Promise<FoSettings>
  getClubSeason(): Promise<FoClubSeason | null>
  getPlayer(playerId: number): Promise<FoPlayer | null>
  getPlayerByDiscordId(discordId: string): Promise<FoPlayer | null>
  /** The cap in whole dollars (the contract rules' cap). */
  getCap(): Promise<number>
  /** The player's current approved deal, or null. */
  getApprovedContract(playerId: number): Promise<FoContract | null>
  /** Every approved deal, for the cap check. */
  listApprovedContracts(): Promise<FoContract[]>
  /** The coach's word: -1, 0 or +1 (design 5.4). */
  getCoachWord(playerId: number): Promise<-1 | 0 | 1>
  /** Freeze the fair deal for a player (the real store asks the web internal route). */
  freezeFairDeal(playerId: number): Promise<Snapshot>

  // negotiations and turns
  openNegotiation(n: NewNegotiation): Promise<NegotiationRow>
  getNegotiation(id: number): Promise<NegotiationRow | null>
  getNegotiationByThread(threadId: string): Promise<NegotiationRow | null>
  /** The open (non-final) talk of this origin for the player in the season, or null. */
  findLiveNegotiation(
    playerId: number,
    clubSeasonId: number,
    origin: Origin,
  ): Promise<NegotiationRow | null>
  updateNegotiation(id: number, patch: NegotiationPatch): Promise<NegotiationRow>
  appendTurn(turn: Omit<TurnRow, 'createdAt'>): Promise<void>
  listTurns(negotiationId: number): Promise<TurnRow[]>

  // spend
  recordSpend(row: Omit<SpendRow, 'at'>): Promise<void>
  /** The normal usage row of the same call (`news_ai_usage`), so the global limit sees it. */
  recordNewsUsage(row: FoUsageRow): Promise<void>
  spentOnRef(kind: SpendKind, refId: number): Promise<number>
  /** Spend of the front office since an instant (the caller passes the Edmonton month start). */
  spentSince(sinceIso: string): Promise<number>
  /** The month's news spend (all desks) and the limit, for the 80% and 95% gates. */
  newsMonthSpend(): Promise<{ usd: number; limitUsd: number }>

  // goals
  insertGoal(g: NewGoal): Promise<GoalRow>
  updateGoal(id: number, patch: GoalPatch): Promise<GoalRow>
  listOpenGoals(): Promise<GoalRow[]>
  listGoalsFor(playerId: number, clubSeasonId: number): Promise<GoalRow[]>
  /** Counted games of a player from an instant on, ascending. */
  listCountedGames(playerId: number, fromIso: string): Promise<CountedGame[]>

  // execution and announcements
  /** One idempotent transaction (design 8.3). A second call answers `already_done`. */
  executeAgreedDeal(negotiationId: number, acceptedBy: AcceptedBy): Promise<ExecResult>
  /** Claim `executed` talks with no `announced_at`, one UPDATE ... RETURNING (design 8.3). */
  claimAnnouncements(limit: number): Promise<NegotiationRow[]>
  /** An audit row (`news_press_box_audit`, kinds `fo_*`). */
  audit(kind: string, detail: unknown): Promise<void>
}
