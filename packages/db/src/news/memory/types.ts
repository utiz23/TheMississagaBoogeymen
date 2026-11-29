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
] as const
export type MemorySource = (typeof MEMORY_SOURCES)[number]

export const MEMORY_TRUST = ['fact', 'claim', 'contradicted', 'confirmed', 'rejected'] as const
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
