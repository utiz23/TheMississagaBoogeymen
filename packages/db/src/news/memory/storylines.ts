// Storyline derive and reconcile (deriveStorylines, reconcileStorylines). Pure: the same
// stored events plus context always give the same drafts, so the backfill and a normal pass
// share this code and a re-run is safe. Drafts carry no "now"-dependent numbers (days away
// are rendered at read time), so an unchanged storyline never churns `updated_at`.
import { claimDataOf, claimStorylineKey } from './claim-types.js'
import { dateEndAt, parseFactEnd } from './editor/facts.js'
import { FACT_STATUSES, MEMORY_LIMITS } from './types.js'
import type {
  FactStatus,
  MemoryEvent,
  MemoryStoryline,
  StorylineDraft,
  StorylineKind,
  StorylineStatus,
} from './types.js'
import { nightDaysBetween } from './dates.js'

export interface DeriveContext {
  now: Date
  currentSeasonIndex: number | null
  currentSeasonEndsAt: Date | null
  approvedContractIds: ReadonlySet<number> // deals still approved
  clubGameTimes: Date[] // counted club games of the active title, asc
  gmPin: { id: number; title: string; angle: string; pinnedAt: Date } | null // from news_storylines (0085)
}

export interface ReconcilePlan {
  upserts: StorylineDraft[] // create or refresh (never touches closed_by_gm or gm_priority)
  resolve: { dedupeKey: string; resolvedAt: Date; ageOutAt: Date | null }[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const PEAKING_ABSENCE_NIGHTS = 21
const PEAKING_FINALS_ROUND = 3
const RESOLVED_AGE_OUT_DAYS = 7
/** Story editor (spec 5.4): a lore storyline's default age-out, and the new-member and conflict one. */
const LORE_AGE_OUT_DAYS = 14
const STORY_DATA_AGE_OUT_DAYS = 7
/** Lore importance 4 for these statuses, else 3. */
const LORE_HIGH_STATUSES: readonly FactStatus[] = ['suspended', 'sent_down', 'captain', 'signed']
/** Statuses that keep a player out or cut him: a "Go easy" player never gets these lines. */
const LORE_CRITICAL_STATUSES: readonly FactStatus[] = [
  'suspended',
  'sent_down',
  'injured',
  'released',
]

const cut = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, n))
const addDays = (d: Date, days: number): Date => new Date(d.getTime() + days * DAY_MS)
const byTime = (a: MemoryEvent, b: MemoryEvent): number =>
  a.occurredAt.getTime() - b.occurredAt.getTime() || a.id - b.id

function numData(e: MemoryEvent, key: string): number | null {
  const v = e.data[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function dateData(e: MemoryEvent, key: string): Date | null {
  const v = e.data[key]
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

function groupBy<T>(items: T[], keyOf: (t: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = keyOf(item)
    if (k === null) continue
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}

function deriveAbsenceAndReturn(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  const absences = events.filter((e) => e.kind === 'absence_started')
  const returns = events.filter((e) => e.kind === 'return_game')
  const returnsByPlayer = groupBy(returns, (e) => String(e.subjectPlayerIds[0] ?? ''))
  const absencesByPlayer = groupBy(absences, (e) => String(e.subjectPlayerIds[0] ?? ''))

  for (const [pid, list] of absencesByPlayer) {
    const playerId = Number(pid)
    // Only the latest absence of a player can be open; an earlier one was superseded.
    const absence = [...list].sort(byTime).at(-1)!
    const returned = (returnsByPlayer.get(pid) ?? []).some(
      (r) => r.occurredAt.getTime() > absence.occurredAt.getTime(),
    )
    if (returned) continue // the return arc below carries the story; reconcile resolves the row
    const lastMatchId = numData(absence, 'lastMatchId') ?? absence.matchId ?? 0
    const ageOutAt = ctx.currentSeasonEndsAt
      ? addDays(ctx.currentSeasonEndsAt, MEMORY_LIMITS.absenceAfterSeasonDays)
      : null
    if (ageOutAt && ageOutAt.getTime() <= ctx.now.getTime()) continue
    const nightsAway = nightDaysBetween(absence.occurredAt, ctx.now)
    out.push({
      dedupeKey: `absence:${playerId}:${lastMatchId}`,
      kind: 'absence',
      status: nightsAway >= PEAKING_ABSENCE_NIGHTS ? 'peaking' : 'building',
      title: cut(absence.summary, 80),
      angle: '',
      subjectPlayerIds: [playerId],
      subjectClub: false,
      subjectReporter: null,
      openedAt: absence.occurredAt,
      lastEventAt: absence.occurredAt,
      ageOutAt,
      importance: absence.importance,
      data: { lastMatchId, lastNight: absence.night },
      eventKeys: [absence.dedupeKey],
    })
  }

  for (const r of returns) {
    const playerId = r.subjectPlayerIds[0]
    if (playerId === undefined) continue
    const after = ctx.clubGameTimes.filter((t) => t.getTime() > r.occurredAt.getTime())
    const fifth = after[MEMORY_LIMITS.returnArcGames - 1] ?? null
    if (fifth && fifth.getTime() <= ctx.now.getTime()) continue // arc is over
    const returnMatchId = numData(r, 'returnMatchId') ?? r.matchId ?? 0
    out.push({
      dedupeKey: `return:${playerId}:${returnMatchId}`,
      kind: 'return',
      status: 'peaking',
      title: cut(r.summary, 80),
      angle: '',
      subjectPlayerIds: [playerId],
      subjectClub: false,
      subjectReporter: null,
      openedAt: r.occurredAt,
      lastEventAt: r.occurredAt,
      ageOutAt: fifth,
      importance: r.importance,
      data: {
        returnMatchId,
        gapDays: typeof r.data['gapDays'] === 'number' ? r.data['gapDays'] : null,
      },
      eventKeys: [r.dedupeKey],
    })
  }
  return out
}

function deriveContractYears(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const e of events) {
    if (e.kind !== 'contract_year') continue
    const playerId = e.subjectPlayerIds[0]
    const contractId = numData(e, 'contractId')
    const seasonIndex = numData(e, 'seasonIndex')
    if (playerId === undefined || contractId === null) continue
    if (ctx.currentSeasonIndex === null || seasonIndex !== ctx.currentSeasonIndex) continue
    if (!ctx.approvedContractIds.has(contractId)) continue
    out.push({
      dedupeKey: `contract_year:${playerId}:${contractId}`,
      kind: 'contract_year',
      status: 'building',
      title: cut(e.summary, 80),
      angle: '',
      subjectPlayerIds: [playerId],
      subjectClub: false,
      subjectReporter: null,
      openedAt: e.occurredAt,
      lastEventAt: e.occurredAt,
      ageOutAt: dateData(e, 'seasonEndsAt'),
      importance: e.importance,
      data: { contractId, seasonIndex },
      eventKeys: [e.dedupeKey],
    })
  }
  return out
}

/** Event keys are `finals_<what>:<titleId>:<attempt>[:<round>]`. */
function finalsGroupKey(e: MemoryEvent): string | null {
  if (!e.kind.startsWith('club_finals_')) return null
  const parts = e.dedupeKey.split(':')
  const titleId = parts[1] ?? (e.gameTitleId === null ? null : String(e.gameTitleId))
  const attempt =
    parts[2] ?? (numData(e, 'attempt') === null ? null : String(numData(e, 'attempt')))
  if (!titleId || !attempt) return null
  return `${titleId}:${attempt}`
}

function deriveClubFinals(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const [id, list] of groupBy(events, finalsGroupKey)) {
    const sorted = [...list].sort(byTime)
    const terminal = sorted.find(
      (e) => e.kind === 'club_finals_eliminated' || e.kind === 'club_finals_won',
    )
    const closed = terminal !== undefined && terminal.data['outcome'] === 'closed'
    let reached = 1
    for (const e of sorted) {
      const r = numData(e, 'round')
      if (r === null) continue
      reached = Math.max(reached, e.kind === 'club_finals_round_won' ? r + 1 : r)
    }
    // A closed run stopped where the attempt row says it was, not one round further.
    if (closed) reached = numData(terminal, 'round') ?? reached
    const attempt = id.split(':')[1]!
    const ageOutAt = terminal ? addDays(terminal.occurredAt, MEMORY_LIMITS.finalsRecentDays) : null
    if (ageOutAt && ageOutAt.getTime() <= ctx.now.getTime()) continue // old arc: never created
    const status: StorylineStatus = terminal
      ? 'resolved'
      : reached >= PEAKING_FINALS_ROUND
        ? 'peaking'
        : 'building'
    const title = terminal
      ? terminal.kind === 'club_finals_won'
        ? `Club Finals attempt ${attempt}: title won`
        : closed
          ? `Club Finals attempt ${attempt}: closed with the run in round ${reached}`
          : `Club Finals attempt ${attempt}: eliminated in round ${reached}`
      : `Club Finals attempt ${attempt}: round ${reached}`
    out.push({
      dedupeKey: `club_finals:${id}`,
      kind: 'club_finals',
      status,
      title: cut(title, 80),
      angle: '',
      subjectPlayerIds: [],
      subjectClub: true,
      subjectReporter: null,
      openedAt: sorted[0]!.occurredAt,
      lastEventAt: sorted.at(-1)!.occurredAt,
      ageOutAt,
      importance: Math.max(...sorted.map((e) => e.importance)) as StorylineDraft['importance'],
      data: {
        attempt: Number(attempt),
        round: reached,
        outcome: terminal
          ? terminal.kind === 'club_finals_won'
            ? 'won'
            : closed
              ? 'closed'
              : 'eliminated'
          : null,
      },
      eventKeys: sorted.map((e) => e.dedupeKey),
    })
  }
  return out
}

function deriveFeuds(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  const pairKey = (e: MemoryEvent): string | null =>
    e.subjectPlayerIds[0] !== undefined && e.subjectReporter
      ? `${e.subjectPlayerIds[0]}:${e.subjectReporter}`
      : null
  const feudEvents = events.filter((e) => e.kind === 'feud_started' || e.kind === 'feud_healed')
  for (const [pair, list] of groupBy(feudEvents, pairKey)) {
    const sorted = [...list].sort(byTime)
    const started = sorted.filter((e) => e.kind === 'feud_started').at(-1)
    if (!started) continue
    const healed = sorted.filter((e) => e.kind === 'feud_healed').at(-1)
    const isHealed = !!healed && byTime(healed, started) > 0
    const pid = pair.split(':')[0]
    let ageOutAt: Date | null = null
    if (isHealed) {
      ageOutAt = addDays(healed.occurredAt, RESOLVED_AGE_OUT_DAYS)
      if (ageOutAt.getTime() <= ctx.now.getTime()) continue // old heal: never created
    }
    const last = isHealed ? healed : started
    out.push({
      dedupeKey: `feud:${pair}`,
      kind: 'feud',
      status: isHealed ? 'resolved' : started.importance >= 4 ? 'peaking' : 'building',
      title: cut(isHealed ? last.summary : started.summary, 80),
      angle: '',
      subjectPlayerIds: [Number(pid)],
      subjectClub: false,
      subjectReporter: started.subjectReporter,
      openedAt: started.occurredAt,
      lastEventAt: last.occurredAt,
      ageOutAt,
      importance: started.importance,
      data: { level: started.data['level'] ?? null },
      eventKeys: [started.dedupeKey, ...(isHealed ? [healed.dedupeKey] : [])],
    })
  }
  return out
}

/** One storyline per contradicted claim of one player, for 14 days after the check said so. */
export function deriveClaimContradicted(
  events: MemoryEvent[],
  ctx: DeriveContext,
): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const e of events) {
    if (e.kind !== 'claim' || e.trust !== 'contradicted') continue
    if (e.expiresAt && e.expiresAt.getTime() <= ctx.now.getTime()) continue
    if (e.subjectPlayerIds.length !== 1) continue
    const claim = claimDataOf(e)
    if (!claim) continue
    const parsed = claim.contradictedAt ? new Date(claim.contradictedAt) : null
    const contradictedAt = parsed && !Number.isNaN(parsed.getTime()) ? parsed : e.occurredAt
    const ageOutAt = addDays(contradictedAt, MEMORY_LIMITS.claimContradictedDays)
    if (ageOutAt.getTime() <= ctx.now.getTime()) continue
    out.push({
      dedupeKey: claimStorylineKey(e.dedupeKey),
      kind: 'claim_contradicted',
      status: 'building',
      title: cut(e.summary.trim() || claim.statement, 80),
      angle: '',
      subjectPlayerIds: [e.subjectPlayerIds[0]!],
      subjectClub: false,
      subjectReporter: null,
      openedAt: contradictedAt,
      lastEventAt: contradictedAt,
      ageOutAt,
      importance: 3,
      data: { statement: claim.statement, claimKey: e.dedupeKey, evidence: claim.evidence },
      eventKeys: [e.dedupeKey],
    })
  }
  return out
}

// ---- story editor (0099) ------------------------------------------------------------------

/** A story-editor event still in force: trusted, not ended, not undone. */
function storyEventLive(e: MemoryEvent, now: Date): boolean {
  if (e.trust !== 'fact' && e.trust !== 'confirmed') return false
  return e.expiresAt === null || e.expiresAt.getTime() > now.getTime()
}

function factStatusOf(e: MemoryEvent): FactStatus | null {
  const s = e.data['status']
  return typeof s === 'string' && (FACT_STATUSES as readonly string[]).includes(s)
    ? (s as FactStatus)
    : null
}

/**
 * One `lore` storyline per story fact still in force (spec 5.4). It lasts until the fact's own
 * date end, else 14 days after its newest source; an earlier `expiresAt` (ended, lifted, undone)
 * wins. When the fact ends, the storyline is not derived any more and reconcile resolves it.
 */
export function deriveLore(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const e of events) {
    if (e.kind !== 'story_fact' || !storyEventLive(e, ctx.now)) continue
    const status = factStatusOf(e) ?? 'other'
    const end = parseFactEnd(e.data['end']) ?? { type: 'open' }
    const lastSourceAt = dateData(e, 'lastSourceAt')
    const last =
      lastSourceAt && lastSourceAt.getTime() > e.occurredAt.getTime() ? lastSourceAt : e.occurredAt
    let ageOutAt = end.type === 'date' ? dateEndAt(end.date) : addDays(last, LORE_AGE_OUT_DAYS)
    if (e.expiresAt && e.expiresAt.getTime() < ageOutAt.getTime()) ageOutAt = e.expiresAt
    if (ageOutAt.getTime() <= ctx.now.getTime()) continue
    out.push({
      dedupeKey: `lore:${e.dedupeKey}`,
      kind: 'lore',
      status: 'building',
      title: cut(e.summary, 80),
      angle: '',
      subjectPlayerIds: [...e.subjectPlayerIds],
      subjectClub: e.subjectClub,
      subjectReporter: e.subjectReporter,
      openedAt: e.occurredAt,
      lastEventAt: last,
      ageOutAt,
      importance: LORE_HIGH_STATUSES.includes(status) ? 4 : 3,
      data: {
        status,
        end,
        summary: e.summary,
        critical: LORE_CRITICAL_STATUSES.includes(status),
        link: typeof e.data['link'] === 'string' ? e.data['link'] : null,
      },
      eventKeys: [e.dedupeKey],
    })
  }
  return out
}

/** One `new_member` storyline per `member_joined` event, for 7 days. */
export function deriveNewMembers(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const e of events) {
    if (e.kind !== 'member_joined' || !storyEventLive(e, ctx.now)) continue
    const playerId = e.subjectPlayerIds[0]
    if (playerId === undefined) continue
    const ageOutAt = addDays(e.occurredAt, STORY_DATA_AGE_OUT_DAYS)
    if (ageOutAt.getTime() <= ctx.now.getTime()) continue
    const slug = typeof e.data['titleSlug'] === 'string' ? e.data['titleSlug'] : 'title'
    out.push({
      dedupeKey: `new_member:${slug}:${String(playerId)}`,
      kind: 'new_member',
      status: 'building',
      title: cut(e.summary, 80),
      angle: '',
      subjectPlayerIds: [playerId],
      subjectClub: false,
      subjectReporter: null,
      openedAt: e.occurredAt,
      lastEventAt: e.occurredAt,
      ageOutAt,
      importance: 4,
      data: {
        titleSlug: slug,
        name: typeof e.data['name'] === 'string' ? e.data['name'] : null,
        night: e.night,
      },
      eventKeys: [e.dedupeKey],
    })
  }
  return out
}

/** One `fact_conflict` storyline per conflict event ("played while out"), for 7 days. */
export function deriveFactConflicts(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  const out: StorylineDraft[] = []
  for (const e of events) {
    if (e.kind !== 'fact_conflict' || !storyEventLive(e, ctx.now)) continue
    if (e.subjectPlayerIds.length === 0) continue
    const ageOutAt = addDays(e.occurredAt, STORY_DATA_AGE_OUT_DAYS)
    if (ageOutAt.getTime() <= ctx.now.getTime()) continue
    out.push({
      dedupeKey: e.dedupeKey, // fact_conflict:<factEventId>:<night>
      kind: 'fact_conflict',
      status: 'building',
      title: cut(e.summary, 80),
      angle: '',
      subjectPlayerIds: [...e.subjectPlayerIds],
      subjectClub: false,
      subjectReporter: null,
      openedAt: e.occurredAt,
      lastEventAt: e.occurredAt,
      ageOutAt,
      importance: 4,
      data: {
        status: factStatusOf(e),
        night: typeof e.data['night'] === 'string' ? e.data['night'] : e.night,
        factEventId: numData(e, 'factEventId'),
        critical: true,
      },
      eventKeys: [e.dedupeKey],
    })
  }
  return out
}

function deriveGm(ctx: DeriveContext): StorylineDraft[] {
  const pin = ctx.gmPin
  if (!pin) return []
  return [
    {
      dedupeKey: `gm:pin:${pin.id}`,
      kind: 'gm',
      status: 'building',
      title: cut(pin.title, 80),
      angle: cut(pin.angle, 300),
      subjectPlayerIds: [],
      subjectClub: true,
      subjectReporter: null,
      openedAt: pin.pinnedAt,
      lastEventAt: pin.pinnedAt,
      ageOutAt: null,
      importance: 5,
      data: { pinId: pin.id },
      eventKeys: [],
    },
  ]
}

/** Pure function of the stored events plus a small context. Order is stable (by key). */
export function deriveStorylines(events: MemoryEvent[], ctx: DeriveContext): StorylineDraft[] {
  return [
    ...deriveAbsenceAndReturn(events, ctx),
    ...deriveContractYears(events, ctx),
    ...deriveClubFinals(events, ctx),
    ...deriveFeuds(events, ctx),
    ...deriveClaimContradicted(events, ctx),
    ...deriveLore(events, ctx),
    ...deriveNewMembers(events, ctx),
    ...deriveFactConflicts(events, ctx),
    ...deriveGm(ctx),
  ].sort((a, b) => (a.dedupeKey < b.dedupeKey ? -1 : a.dedupeKey > b.dedupeKey ? 1 : 0))
}

// ---- reconcile ----------------------------------------------------------------------------

const RESOLVABLE_KINDS: ReadonlySet<StorylineKind> = new Set<StorylineKind>([
  'absence',
  'return',
  'contract_year',
  'club_finals',
  'feud',
  'claim_contradicted',
  'gm',
  'lore',
  'new_member',
  'fact_conflict',
])

function stable(v: unknown): string {
  if (v instanceof Date) return JSON.stringify(v.toISOString())
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

const timeOf = (d: Date | null): number | null => (d ? d.getTime() : null)

function sameStory(existing: MemoryStoryline, draft: StorylineDraft): boolean {
  const reopened = draft.status !== 'resolved' && existing.resolvedAt !== null
  return (
    !reopened &&
    existing.kind === draft.kind &&
    existing.status === draft.status &&
    existing.title === draft.title &&
    existing.angle === draft.angle &&
    existing.importance === draft.importance &&
    existing.subjectClub === draft.subjectClub &&
    existing.subjectReporter === draft.subjectReporter &&
    stable(existing.subjectPlayerIds) === stable(draft.subjectPlayerIds) &&
    timeOf(existing.openedAt) === timeOf(draft.openedAt) &&
    timeOf(existing.lastEventAt) === timeOf(draft.lastEventAt) &&
    timeOf(existing.ageOutAt) === timeOf(draft.ageOutAt) &&
    stable(existing.data) === stable(draft.data)
  )
}

const isOpen = (s: MemoryStoryline): boolean => s.resolvedAt === null && s.status !== 'resolved'

/**
 * Turn derived drafts into writes. Never touches a `closedByGm` row or `gm_priority`; an
 * unchanged draft is left out, so a second reconcile of the same drafts is an empty plan.
 */
export function reconcileStorylines(
  existing: MemoryStoryline[],
  drafts: StorylineDraft[],
  now: Date,
): ReconcilePlan {
  const byKey = new Map(existing.map((s) => [s.dedupeKey, s]))
  const draftKeys = new Set(drafts.map((d) => d.dedupeKey))
  const plan: ReconcilePlan = { upserts: [], resolve: [] }

  for (const draft of drafts) {
    const row = byKey.get(draft.dedupeKey)
    if (!row) {
      plan.upserts.push(draft)
      continue
    }
    if (row.closedByGm) continue
    if (sameStory(row, draft)) continue
    if (draft.status === 'resolved' && isOpen(row)) {
      // A finished arc: close the open row; it stays "recent" until the draft's age-out.
      plan.resolve.push({ dedupeKey: draft.dedupeKey, resolvedAt: now, ageOutAt: draft.ageOutAt })
      continue
    }
    plan.upserts.push(draft)
  }

  for (const row of existing) {
    if (draftKeys.has(row.dedupeKey) || row.closedByGm) continue
    if (!isOpen(row) || !RESOLVABLE_KINDS.has(row.kind)) continue
    const days = row.kind === 'club_finals' ? MEMORY_LIMITS.finalsRecentDays : RESOLVED_AGE_OUT_DAYS
    const candidate = addDays(now, days)
    // Never push an existing end date further out.
    const ageOutAt =
      row.ageOutAt && row.ageOutAt.getTime() < candidate.getTime() ? row.ageOutAt : candidate
    plan.resolve.push({ dedupeKey: row.dedupeKey, resolvedAt: now, ageOutAt })
  }
  return plan
}
