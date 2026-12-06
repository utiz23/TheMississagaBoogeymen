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
  /**
   * Set (true) only when the offer's term differs from Ray's previous offer: the writer must not
   * say "the offer stands", because the number changed with the term (FIX-F). Absent otherwise.
   */
  termChanged?: boolean
  /**
   * Talk v2: the two deals Ray puts on the table with this offer, the offer itself first and the same
   * offer at a second term next (`dealOptions`). Set on a hold, a move and a final offer, never on an
   * agreement (that one has a term sheet). Every entry is inside the range and on the step.
   */
  options?: DealTerms[]
  /**
   * Talk v2: why patience fell this turn (a repeated ask with no new reason, or a later ask above
   * the range), so Ray can say so in plain words. Absent when patience did not fall for that reason.
   */
  patienceWhy?: 'repeat' | 'wild'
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
  /**
   * The deadline is this minus `deadlineLeadHours`. Read each time, never cached. Null while the
   * season has no end date yet: then there is no deadline and no talk or default run (design 6.2).
   */
  endsAt: string | null
}

export interface FoPlayer {
  id: number
  gamertag: string
  /**
   * The site display name (the profile's name when set, else the gamertag). Every line, post and
   * thread name uses this, never the gamertag.
   */
  name: string
  /** The Discord user id; null for a player with no login. */
  discordId: string | null
  pressLevel: FoPressLevel
  isMember: boolean
}

/** One approved deal, as the cap check needs it. */
export interface FoContract {
  id: number
  playerId: number
  /** `entry-level` appears here: a stored deal can be one, though a new sheet never is. */
  contractType: FoContractType | 'entry-level'
  capHit: number
  lengthYears: number
  signedIndex: number
}

/** Who made a change, for the audit line (`news_press_box_audit`). */
export interface FoActor {
  playerId: number | null
  name: string
}

/**
 * One approved deal as the cap check reads it. Same shape as `CapDeal` in ./cap-check.ts (that file
 * is not imported here: this file imports only ./constants.js). `ownerKey` is `p:<player id>` or
 * `ai:<name in lower case>`.
 */
export interface FoCapDeal {
  ownerKey: string
  capHit: number
  lengthYears: number
  signedIndex: number
}

export type OpenResult = { ok: true; row: NegotiationRow } | { ok: false; code: 'exists' }

export type SetSheetResult =
  | { ok: true }
  | { ok: false; code: 'not_found' | 'not_open' | 'stale_version' | 'bad_sheet' | 'bad_hash' }

/** B1 (the player's Accept) and B2 (Sully's deadline default). A repeat of the same accept is `already`. */
export type AcceptResult =
  | { ok: true; already: boolean }
  | {
      ok: false
      code:
        | 'not_found'
        | 'wrong_user'
        | 'wrong_state'
        | 'stale_sheet'
        | 'wrong_origin'
        | 'before_deadline'
    }

export type UndoResult =
  | {
      ok: true
      /** True when the talk was already `reversed`: nothing was written. */
      already: boolean
      retiredContractId: number
      /** The deal made `approved` again; null when the player had no deal before the talk. */
      restoredContractId: number | null
    }
  | {
      ok: false
      code: 'not_found' | 'not_executed' | 'not_current' | 'base_unavailable'
    }

export interface NoSignRow {
  playerId: number
  clubSeasonId: number
  /** PRIVATE: the operator's note. Admin use only. */
  note: string | null
  createdAt: string
}

/**
 * A claimed announcement (design 8.3, 8.5): what the writer may know. It has NO snapshot, no
 * patience, no sheet: only the deal row and the player's name and press level.
 */
export interface AnnounceRow {
  id: number
  playerId: number
  clubSeasonId: number
  origin: Origin
  mode: Mode
  executedContractId: number
  executedAt: string
  acceptedBy: AcceptedBy | null
  threadId: string | null
  announcedAt: string
  deal: { contractType: string; capHit: number; lengthYears: number; signedSeasonId: number }
  gamertag: string
  /** The site display name: what every line and post says. */
  name: string
  pressLevel: FoPressLevel
}

/** A player the deadline default may sign (design 7.4). The service applies the rest of the policy. */
export interface DeadlineCandidate {
  player: FoPlayer
  contract: FoContract
  /** The player's `talks` row of this season that is not cancelled, newest first; null if none. */
  talk: NegotiationRow | null
  /** Ray's last offer of that talk (the newest turn with an offer, else the sheet's terms). */
  lastOffer: DealTerms | null
  /** States of every negotiation of the player this club season (both origins). */
  states: NegotiationState[]
  /** The approved deal was signed in this club season (a GM deal made this season). */
  signedThisSeason: boolean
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

/**
 * One decision, for audit and replay. The ladder engine does not store the player's text (design
 * 13). The card engine (talk v3) stores what was said in `decision.journal` (the service adds the
 * field; see `StoredDecision` in apps/discord), so the next AI call can read the talk.
 */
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

/** An open goal with its player's press level (read again at every pass, design 10.4). */
export type OpenGoalRow = GoalRow & { pressLevel: FoPressLevel }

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
  /** A forward game only: left wing, center or right wing. Absent when the game names none of them. */
  slot?: 'LW' | 'C' | 'RW'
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
  /** The approved deals of human players. NOT the payroll (it leaves out AI deals): use `listCapDeals`. */
  listApprovedContracts(): Promise<FoContract[]>
  /** Every approved deal that counts in the payroll (players and AI skaters), for the cap check. */
  listCapDeals(): Promise<FoCapDeal[]>
  /** The coach's word: -1, 0 or +1 (design 5.4). */
  getCoachWord(playerId: number): Promise<-1 | 0 | 1>
  /** Freeze the fair deal for a player (the real store asks the web internal route). */
  freezeFairDeal(playerId: number): Promise<Snapshot>

  // negotiations and turns
  /** One talk and one default per player per club season: a second gives `{ ok: false, code: 'exists' }`. */
  openNegotiation(n: NewNegotiation): Promise<OpenResult>
  getNegotiation(id: number): Promise<NegotiationRow | null>
  getNegotiationByThread(threadId: string): Promise<NegotiationRow | null>
  /** The open (non-final) talk of this origin for the player in the season, or null. */
  findLiveNegotiation(
    playerId: number,
    clubSeasonId: number,
    origin: Origin,
  ): Promise<NegotiationRow | null>
  /**
   * A guarded update: it never writes a sheet, an accept, `executed_*` or `announced_at` (use the
   * methods below), never sets a final or `accepted` state, and never changes a row that is
   * already final (that row comes back unchanged).
   */
  updateNegotiation(id: number, patch: NegotiationPatch): Promise<NegotiationRow>
  /**
   * Cancels a talk whose thread never started: only a new `open` talk with no thread, no round and
   * no sheet. True when it was cancelled (the slot is free again). Audited by the database.
   */
  cancelUnstartedTalk(talkId: number, reason: string): Promise<boolean>
  /**
   * Stores sheet version N (it must be higher than the stored one) and moves the talk to
   * `offered`. Refuses a sheet whose hash is not the hash of its terms or whose terms fail
   * `validateSheet`.
   */
  setSheet(a: {
    talkId: number
    version: number
    sheet: Sheet
    hash: string
  }): Promise<SetSheetResult>
  /** B1: the Accept button. Only the talk's player, the current version and hash, state `offered`. */
  acceptSheet(a: {
    talkId: number
    userId: string
    version: number
    hash: string
  }): Promise<AcceptResult>
  /** B2: Sully accepts a `default` talk's sheet. Refused before the deadline (season end minus 24 h). */
  acceptDefault(talkId: number): Promise<AcceptResult>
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
  /** Open goals (`proposed`, `active`) with each player's press level, read again every pass. */
  listOpenGoalsForCheck(): Promise<OpenGoalRow[]>
  /** Evidence for a batch of goals in one query: counted games from each goal's `fromAt` on. */
  loadGoalEvidence(
    goals: readonly { id: number; playerId: number; fromAt: string }[],
  ): Promise<Map<number, { fromAt: string; games: CountedGame[] }>>
  /**
   * Applies check results: a goal that is not `proposed` or `active` is never changed (I12).
   * Returns the ids it changed.
   */
  applyGoalChecks(
    updates: readonly {
      id: number
      status: GoalStatus
      result: unknown
      checkedAt: string
    }[],
  ): Promise<number[]>

  // the deadline default
  /** Expiring human members with no executed deal this season and no do-not-sign flag (design 7.4). */
  listDeadlineCandidates(now: Date): Promise<DeadlineCandidate[]>
  setNoSign(a: {
    playerId: number
    clubSeasonId: number
    note: string | null
    actor: FoActor
  }): Promise<void>
  clearNoSign(a: { playerId: number; clubSeasonId: number; actor: FoActor }): Promise<boolean>
  /** The flags of a club season, WITH the private note (admin use). */
  listNoSign(clubSeasonId: number): Promise<NoSignRow[]>
  /** The same flags, ids only (service use; no private note). */
  listNoSignPlayerIds(clubSeasonId: number): Promise<number[]>

  // execution and announcements
  /**
   * One idempotent transaction (design 8.3): the talk must be `accepted` by `acceptedBy`
   * (a mismatch answers `not_accepted`). A second call answers `already_done`.
   */
  executeAgreedDeal(negotiationId: number, acceptedBy: AcceptedBy): Promise<ExecResult>
  /** Claim `executed` talks with no `announced_at`, one UPDATE ... RETURNING (design 8.3). No snapshot in the result. */
  claimAnnouncements(limit: number): Promise<AnnounceRow[]>
  /** An audit row (`news_press_box_audit`, kinds `fo_*`). */
  audit(kind: string, detail: unknown): Promise<void>
}
