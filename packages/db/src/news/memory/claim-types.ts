// Claim vocabulary for memory step 2 ("he says" claims). No ORM import, so the
// web client can use these types. `claimDataOf` is a defensive parser for the
// `data` of a `claim` event: unknown fields are ignored, a bad shape gives null.
import { REPORTER_IDS, type ReporterId } from '../reporters.js'

export const CLAIM_SOURCE_KINDS = ['scrum', 'interview', 'reply'] as const
export type ClaimSourceKind = (typeof CLAIM_SOURCE_KINDS)[number]
/**
 * Where a stored claim came from: a press answer, or a member's line in the #chel chat (story
 * editor, source `chel_chat`). Not a claim-run source: CLAIM_SOURCE_KINDS (a CHECK list) stays.
 */
export type ClaimDataSourceKind = ClaimSourceKind | 'chat'

export const CLAIM_RUN_STATUSES = ['done', 'skipped', 'failed'] as const
export type ClaimRunStatus = (typeof CLAIM_RUN_STATUSES)[number]

export const CLAIM_STATS = ['goals', 'assists', 'points'] as const
export type ClaimStat = (typeof CLAIM_STATS)[number]

export type ClaimGroup = 'F' | 'D' | 'G'

export type ClaimCheckSpec =
  | { kind: 'none' }
  | { kind: 'position'; group: ClaimGroup }
  | { kind: 'availability' }
  | { kind: 'stat'; stat: ClaimStat; value: number }

export type ClaimResult = 'unchecked' | 'agrees' | 'contradicted'

export type ClaimEvidenceSummary =
  | { kind: 'position'; claimed: ClaimGroup; played: ClaimGroup[] } // games after the claim, oldest first, at most 3
  | { kind: 'availability'; playedBefore: number } // counted games in the 7 days before the claim
  | { kind: 'stat'; stat: ClaimStat; claimed: number; actual: number }

export interface ClaimData {
  statement: string
  check: ClaimCheckSpec
  sourceKind: ClaimDataSourceKind
  answerId: number | null // null only for a chat claim (no press answer)
  index: number | null // 0..2; null only for a chat claim
  reporter: ReporterId | null
  result: ClaimResult
  checkedAt: string | null // ISO
  contradictedAt: string | null // ISO, set when trust became 'contradicted'
  evidence: ClaimEvidenceSummary | null
  decision?: { by: string; at: string; action: 'confirm' | 'reject' }
}

export interface ClaimTrustUpdate {
  id: number
  trust: 'claim' | 'contradicted'
  patch: Partial<ClaimData>
}

export const claimDedupeKey = (source: ClaimSourceKind, answerId: number, index: number): string =>
  `claim:${source}:${answerId}:${index}`

export const claimStorylineKey = (eventDedupeKey: string): string =>
  `claim_contradicted:${eventDedupeKey}`

const GROUPS: readonly string[] = ['F', 'D', 'G']
const RESULTS: readonly string[] = ['unchecked', 'agrees', 'contradicted']

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v)
}

function isoOrNull(v: unknown): string | null | undefined {
  if (v === null) return null
  if (typeof v === 'string') return v
  return undefined
}

function parseCheck(v: unknown): ClaimCheckSpec | null {
  if (!isRecord(v)) return null
  switch (v.kind) {
    case 'none':
      return { kind: 'none' }
    case 'availability':
      return { kind: 'availability' }
    case 'position':
      return typeof v.group === 'string' && GROUPS.includes(v.group)
        ? { kind: 'position', group: v.group as ClaimGroup }
        : null
    case 'stat':
      return oneOf(CLAIM_STATS, v.stat) && Number.isInteger(v.value)
        ? { kind: 'stat', stat: v.stat, value: v.value as number }
        : null
    default:
      return null
  }
}

function parseEvidence(v: unknown): ClaimEvidenceSummary | null | undefined {
  if (v === null) return null
  if (!isRecord(v)) return undefined
  switch (v.kind) {
    case 'position': {
      if (typeof v.claimed !== 'string' || !GROUPS.includes(v.claimed)) return undefined
      if (!Array.isArray(v.played)) return undefined
      if (!v.played.every((g) => typeof g === 'string' && GROUPS.includes(g))) return undefined
      return {
        kind: 'position',
        claimed: v.claimed as ClaimGroup,
        played: v.played as ClaimGroup[],
      }
    }
    case 'availability':
      return typeof v.playedBefore === 'number'
        ? { kind: 'availability', playedBefore: v.playedBefore }
        : undefined
    case 'stat':
      return oneOf(CLAIM_STATS, v.stat) &&
        typeof v.claimed === 'number' &&
        typeof v.actual === 'number'
        ? { kind: 'stat', stat: v.stat, claimed: v.claimed, actual: v.actual }
        : undefined
    default:
      return undefined
  }
}

function parseDecision(v: unknown): ClaimData['decision'] | null {
  if (!isRecord(v)) return null
  if (typeof v.by !== 'string' || typeof v.at !== 'string') return null
  if (v.action !== 'confirm' && v.action !== 'reject') return null
  return { by: v.by, at: v.at, action: v.action }
}

export function claimDataOf(e: { kind: string; data: Record<string, unknown> }): ClaimData | null {
  if (e.kind !== 'claim') return null
  const d = e.data
  if (!isRecord(d)) return null
  if (typeof d.statement !== 'string') return null
  const check = parseCheck(d.check)
  if (!check) return null
  const chat = d.sourceKind === 'chat'
  let answerId: number | null = null
  let index: number | null = null
  if (chat) {
    // a chat claim has no press answer: no answer id or index
    if (d.answerId !== undefined && d.answerId !== null) return null
    if (d.index !== undefined && d.index !== null) return null
  } else {
    if (!oneOf(CLAIM_SOURCE_KINDS, d.sourceKind)) return null
    if (typeof d.answerId !== 'number' || !Number.isInteger(d.answerId)) return null
    if (typeof d.index !== 'number' || !Number.isInteger(d.index) || d.index < 0 || d.index > 2) {
      return null
    }
    answerId = d.answerId
    index = d.index
  }
  const reporter: ReporterId | null =
    typeof d.reporter === 'string' && (REPORTER_IDS as readonly string[]).includes(d.reporter)
      ? (d.reporter as ReporterId)
      : null
  // a chat claim is saved before any check: no result yet means unchecked
  const rawResult = chat && d.result === undefined ? 'unchecked' : d.result
  const result = typeof rawResult === 'string' && RESULTS.includes(rawResult) ? rawResult : null
  if (result === null) return null
  const checkedAt = isoOrNull(d.checkedAt === undefined ? null : d.checkedAt)
  const contradictedAt = isoOrNull(d.contradictedAt === undefined ? null : d.contradictedAt)
  if (checkedAt === undefined || contradictedAt === undefined) return null
  const evidence = parseEvidence(d.evidence === undefined ? null : d.evidence)
  if (evidence === undefined) return null
  const out: ClaimData = {
    statement: d.statement,
    check,
    sourceKind: chat ? 'chat' : (d.sourceKind as ClaimSourceKind),
    answerId,
    index,
    reporter,
    result: result as ClaimResult,
    checkedAt,
    contradictedAt,
    evidence,
  }
  if (d.decision !== undefined) {
    const decision = parseDecision(d.decision)
    if (decision) out.decision = decision
  }
  return out
}
