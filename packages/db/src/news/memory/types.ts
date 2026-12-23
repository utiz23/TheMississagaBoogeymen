// Memory vocabulary: kinds, sources, trust, statuses, writers, draft and row
// interfaces, limits. No ORM import, so the web client can use these types.
import type { ReporterId } from '../reporters.js'

export const MEMORY_EVENT_KINDS = [
  // built in step 1
  'absence_started',
  'return_game',
  'club_finals_run_started',
  'club_finals_round_won',
  'club_finals_eliminated',
  'club_finals_won',
  'contract_year',
  'feud_started',
  'feud_healed',
  'gm_note',
  // reserved for steps 2 and 3 (in the CHECK now, so no later constraint change)
  'claim',
  'claim_contradicted',
  'position_played',
  'streak_context',
  'record_chase',
  'slump',
  'contract_signed',
  'contract_expired',
  'gm_admin_event',
  // story editor (migration 0099): items read from the #chel chat, and two data rules
  'story_fact',
  'chat_banter',
  'member_joined',
  'fact_conflict',
] as const
export type MemoryEventKind = (typeof MEMORY_EVENT_KINDS)[number]

export const MEMORY_SOURCES = [
  'game_data',
  'contract',
  'relationship',
  'club_finals',
  'press_answer',
  'gm_note',
  'gm_admin',
  'news_item',
  'chel_chat', // story editor (0099)
] as const
export type MemorySource = (typeof MEMORY_SOURCES)[number]

// `banter` (0099): chat mood, never a fact. Discord writers only.
export const MEMORY_TRUST = [
  'fact',
  'claim',
  'contradicted',
  'confirmed',
  'rejected',
  'banter',
] as const
export type MemoryTrust = (typeof MEMORY_TRUST)[number]

export const STORYLINE_KINDS = [
  'absence',
  'return',
  'position_change',
  'contract_year',
  'club_finals',
  'streak_context',
  'feud',
  'record_chase',
  'slump',
  'claim_contradicted',
  'gm',
  // story editor (0099)
  'lore',
  'new_member',
  'fact_conflict',
] as const
export type StorylineKind = (typeof STORYLINE_KINDS)[number]

export const STORYLINE_STATUSES = ['building', 'peaking', 'resolved'] as const
export type StorylineStatus = (typeof STORYLINE_STATUSES)[number]

export const MEMORY_WRITERS = [
  'game_post',
  'game_article',
  'night',
  'week',
  'scrum',
  'interview',
  'reply',
] as const
export type MemoryWriter = (typeof MEMORY_WRITERS)[number]

// ── Story editor (migration 0099) ────────────────────────────────────────────

/** A story fact's state change. `other` = a fact that changes no availability or role. */
export const FACT_STATUSES = [
  'suspended',
  'sent_down',
  'injured',
  'captain',
  'signed',
  'released',
  'reinstated',
  'other',
] as const
export type FactStatus = (typeof FACT_STATUSES)[number]

/** Where a draft came from: the editor by itself, a tap draft (waits for Post), `/gm cook`. */
export const DRAFT_ORIGINS = ['auto', 'tap', 'cook'] as const
export type DraftOrigin = (typeof DRAFT_ORIGINS)[number]

export const DRAFT_STATUSES = [
  'queued',
  'waiting',
  'approved',
  'posted',
  'skipped',
  'expired',
  'logged',
  'failed',
] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

/** The front-office characters that can post a draft. */
export const FO_AUTHOR_IDS = ['ray', 'bunk', 'hal', 'dot', 'sully'] as const
export type FoAuthorId = (typeof FO_AUTHOR_IDS)[number]

export type DraftAuthor = { kind: 'reporter'; id: ReporterId } | { kind: 'fo'; id: FoAuthorId }

/** A proposed Discord link for a new EA member; the GM confirms it on the Press Box. */
export interface LinkProposal {
  playerId: number
  discordUserId: string
  discordName: string
  at: string // ISO time the proposal was made
}

export interface MemoryEventDraft {
  dedupeKey: string // idempotency key, unique
  kind: MemoryEventKind
  source: MemorySource
  trust: MemoryTrust
  occurredAt: Date
  night: string | null // YYYY-MM-DD
  matchId: number | null
  gameTitleId: number | null
  subjectPlayerIds: number[]
  subjectClub: boolean
  subjectReporter: ReporterId | null
  summary: string // 1..240 chars, admin-facing
  data: Record<string, unknown>
  importance: 1 | 2 | 3 | 4 | 5
  expiresAt: Date | null
}
export interface MemoryEvent extends MemoryEventDraft {
  id: number
}

/** One editor post (made or wanted) and its post log row (`news_story_drafts`). */
export interface StoryDraft {
  id: number
  night: string
  origin: DraftOrigin
  status: DraftStatus
  author: DraftAuthor
  body: string
  replyToMessageId: string | null
  groupKey: string | null
  factToSave: MemoryEventDraft | null
  why: string
  dmMessageId: string | null
  postedMessageId: string | null
  createdAt: Date
}

export type NewStoryDraft = Omit<StoryDraft, 'id' | 'createdAt' | 'dmMessageId' | 'postedMessageId'>

export interface StorylineDraft {
  dedupeKey: string
  kind: StorylineKind
  status: StorylineStatus
  title: string // 1..80 chars
  angle: string // 0..300 chars
  subjectPlayerIds: number[]
  subjectClub: boolean
  subjectReporter: ReporterId | null
  openedAt: Date
  lastEventAt: Date
  ageOutAt: Date | null // null = no end set
  importance: 1 | 2 | 3 | 4 | 5
  data: Record<string, unknown>
  eventKeys: string[] // dedupeKeys of the linked events
}
export interface MemoryStoryline extends Omit<StorylineDraft, 'eventKeys'> {
  id: number
  eventIds: number[]
  resolvedAt: Date | null
  closedByGm: boolean
  gmPriority: number // 0 default; the mirrored pin gets 2
}

export const MEMORY_LIMITS = {
  cardChars: 600,
  storylineChars: 200,
  blockChars: { game: 1800, article: 3500, ask: 1500, reply: 900 },
  absenceMinDays: 10,
  returnArcGames: 5,
  finalsRecentDays: 14,
  absenceAfterSeasonDays: 30,
  gmNoteDays: 30,
  offersWindowDays: 7,
  gamePlayers: 4,
  gameStorylines: 2,
  nightStorylines: 5,
  askStorylines: 2,
  replyStorylines: 1, // story editor (spec 5.4): was 0
  banterLines: 2, // story editor: chat mood lines per Discord writer
  banterNights: 2, // story editor: banter of tonight and last night only
  // step 2 (claims)
  claimDays: 30,
  claimContradictedDays: 14,
  claimsPerAnswer: 3,
  claimStatementChars: 160,
  claimPositionMinGames: 2,
  claimPositionWindowGames: 3,
  claimAvailabilityDays: 7,
  claimStatMarginAbs: 3,
  claimStatMarginPct: 0.1,
  claimRunMaxAttempts: 3,
} as const
