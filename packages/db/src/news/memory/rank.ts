// Storyline scoring and ranking with the freshness penalty (storylineScore, rankStorylines).
import { nightDaysBetween } from './dates.js'
import type { MemoryStoryline } from './types.js'

export const FRESHNESS_PENALTY_PER_COVER = 8
export const FRESHNESS_MAX_COVERS = 4

export interface RankContext {
  now: Date
  subjectsInScope: ReadonlySet<number>
  /** storyline id -> times offered to a writer in the last 7 days (non-test). */
  coveredLast7d: ReadonlyMap<number, number>
}

const RECENCY_MAX = 20
const RECENCY_NIGHTS = 14
const SCOPE_BONUS = 30
const RESOLVED_PENALTY = 10

/** 10*importance + 20*gmPriority + recency + scope - freshness penalty (- 10 when resolved). */
export function storylineScore(s: MemoryStoryline, ctx: RankContext): number {
  const nights = Math.max(0, nightDaysBetween(s.lastEventAt, ctx.now))
  const recency = Math.round(Math.max(0, RECENCY_MAX - (RECENCY_MAX * nights) / RECENCY_NIGHTS))
  const inScope =
    s.subjectPlayerIds.some((id) => ctx.subjectsInScope.has(id)) ||
    (s.subjectClub && ctx.subjectsInScope.size > 0)
  const scope = inScope ? SCOPE_BONUS : 0
  const covers = Math.min(ctx.coveredLast7d.get(s.id) ?? 0, FRESHNESS_MAX_COVERS)
  const penalty = FRESHNESS_PENALTY_PER_COVER * covers
  const resolved = s.status === 'resolved' ? RESOLVED_PENALTY : 0
  return 10 * s.importance + 20 * s.gmPriority + recency + scope - penalty - resolved
}

/** Highest score first; ties go to the lower id. Returns at most `max`. */
export function rankStorylines(
  list: MemoryStoryline[],
  ctx: RankContext,
  max: number,
): MemoryStoryline[] {
  return list
    .map((s) => ({ s, score: storylineScore(s, ctx) }))
    .sort((a, b) => b.score - a.score || a.s.id - b.s.id)
    .slice(0, Math.max(0, max))
    .map((x) => x.s)
}
