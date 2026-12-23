/**
 * Bot memory runner (rollout step 1): reads the detectors' inputs, writes journal events,
 * derives storylines from the stored events and reconciles them. Idempotent: events by
 * `dedupe_key`, storylines by `dedupe_key`; the backfill is this same code (design D5).
 *
 * Step 2 adds a claim check before the detectors: open claims are compared with game data and
 * their trust flips between `claim` and `contradicted` (a dry run only plans it).
 *
 * Safety: it never throws into the news loop; one failing source never stops the others; a
 * failed derive context or press-level read skips the whole pass (no partial write); a
 * press-"out" player gets no event and no storyline; a GM-closed storyline is never touched
 * (the store's upsert guards it). It writes only `news_memory_*` tables.
 */
import {
  MEMORY_LIMITS,
  claimDataOf,
  detectAbsences,
  detectClubFinals,
  detectContractYears,
  detectFeuds,
  detectReturns,
  deriveStorylines,
  returnsOfMatches,
  importGmNotes,
  planClaimChecks,
  reconcileStorylines,
} from '@eanhl/db/news'
import type {
  AbsenceInput,
  ClaimData,
  ClaimEvidence,
  ClaimTrustUpdate,
  ContractYearInput,
  DeriveContext,
  FeudInput,
  FinalsAttemptInput,
  GmNoteInput,
  MemoryEvent,
  MemoryEventDraft,
  MemoryStoryline,
  OpenFeud,
  ReconcilePlan,
  StorylineDraft,
} from '@eanhl/db/news'
import { crudeHit } from '../news/crude.ts'
import type { ReturnsOf } from '../return-moment.ts'

type PressLevel = 'full' | 'easy' | 'out'

/** Thin interface over the db functions, so tests use a fake. */
export interface MemoryStore {
  /** Start of the previous club season of the title (Club Finals inputs are read from here). */
  finalsSince(now: Date): Promise<Date>
  loadAbsenceInput(now: Date): Promise<AbsenceInput | null>
  loadClubFinalsInputs(since: Date): Promise<FinalsAttemptInput[]>
  loadContractYearInputs(now: Date): Promise<ContractYearInput[]>
  loadFeudInputs(now: Date): Promise<{ rows: FeudInput[]; openFeuds: OpenFeud[] }>
  loadGmNoteInputs(since: Date): Promise<GmNoteInput[]>
  loadDeriveContext(now: Date): Promise<DeriveContext>
  /** Step 2: claims the check may still change (trust `claim` or `contradicted`, not expired). */
  loadOpenClaims(now: Date): Promise<MemoryEvent[]>
  /** Step 2: game evidence per claim id. */
  loadClaimEvidence(
    claims: ReadonlyArray<{ id: number; playerId: number; claimAt: Date }>,
  ): Promise<Map<number, ClaimEvidence>>
  /** Step 2: writes the trust updates of a check (never touches a GM decision). Returns rows changed. */
  applyClaimChecks(updates: ClaimTrustUpdate[]): Promise<number>
  loadPressLevels(playerIds: number[] | null): Promise<Map<number, PressLevel>>
  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{ inserted: number; existing: number }>
  listMemoryEvents(args: { now: Date; limit: number }): Promise<MemoryEvent[]>
  listMemoryStorylines(args: { now: Date; activeOnly: boolean }): Promise<MemoryStoryline[]>
  applyStorylinePlan(
    plan: ReconcilePlan,
    eventIdsByKey: ReadonlyMap<string, number>,
    now: Date,
  ): Promise<{ upserted: number; resolved: number }>
}

export interface MemoryPassDeps {
  now(): Date
  log(m: string): void
  store: MemoryStore
  /** True: compute and report, write nothing. */
  dryRun: boolean
  /**
   * Optional: the story editor (memory/editor/run.ts), run before the detectors so its new events
   * derive storylines in this same pass. Never in a dry run. A throw is logged (`[story] ...`) and
   * the pass goes on.
   */
  editor?: () => Promise<unknown>
}

export interface MemoryPassReport {
  /** `inserted` in a dry run is "would insert" (drafts not stored yet). */
  events: { found: number; inserted: number }
  /** In a dry run: what the plan holds. */
  storylines: { upserted: number; resolved: number }
  skippedOut: number
  /**
   * Claim check (step 2). `checked`: open claims compared with game data; `contradicted`: claims
   * that turned contradicted this pass; `cleared`: contradicted claims that turned back to
   * `claim`. In a dry run these are what the pass would change.
   */
  claims: { checked: number; contradicted: number; cleared: number }
  /** Journal events found this pass, by kind. */
  byKind: Record<string, number>
  /** Storylines derived this pass, by kind. */
  storylineKinds: Record<string, number>
  /** One line per source that failed (the pass went on without it) or per skipped pass. */
  failures: string[]
  /** What this pass would write or wrote (the CLI prints it). */
  detail: { events: MemoryEventDraft[]; plan: ReconcilePlan }
}

/** Rows read back to derive from. A club has a few hundred events at most. */
const EVENT_LIMIT = 20_000
const DAY_MS = 24 * 60 * 60 * 1000

export function memoryPassEnabled(env: Record<string, string | undefined>): boolean {
  return env['NEWS_MEMORY_PASS'] === '1'
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function emptyReport(): MemoryPassReport {
  return {
    events: { found: 0, inserted: 0 },
    storylines: { upserted: 0, resolved: 0 },
    skippedOut: 0,
    claims: { checked: 0, contradicted: 0, cleared: 0 },
    byKind: {},
    storylineKinds: {},
    failures: [],
    detail: { events: [], plan: { upserts: [], resolve: [] } },
  }
}

function count<T>(items: readonly T[], keyOf: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const i of items) out[keyOf(i)] = (out[keyOf(i)] ?? 0) + 1
  return out
}

export async function runMemoryPass(deps: MemoryPassDeps): Promise<MemoryPassReport> {
  const report = emptyReport()
  try {
    await runPass(deps, report)
  } catch (err: unknown) {
    report.failures.push(`pass failed: ${msg(err)}`)
    deps.log(`memory pass failed: ${msg(err)}`)
  }
  return report
}

/** Open claims and their game evidence, turned into trust updates. Pure apart from the reads. */
async function planClaims(
  store: MemoryStore,
  now: Date,
): Promise<{ checked: number; updates: ClaimTrustUpdate[] }> {
  const open = await store.loadOpenClaims(now)
  const claims: { id: number; trust: 'claim' | 'contradicted'; data: ClaimData }[] = []
  const inputs: { id: number; playerId: number; claimAt: Date }[] = []
  for (const e of open) {
    if (e.trust !== 'claim' && e.trust !== 'contradicted') continue
    const data = claimDataOf(e)
    const playerId = e.subjectPlayerIds[0]
    if (data === null || e.subjectPlayerIds.length !== 1 || playerId === undefined) continue
    claims.push({ id: e.id, trust: e.trust, data })
    inputs.push({ id: e.id, playerId, claimAt: e.occurredAt })
  }
  if (claims.length === 0) return { checked: 0, updates: [] }
  const evidence = await store.loadClaimEvidence(inputs)
  return { checked: claims.length, updates: planClaimChecks(claims, evidence, now) }
}

async function runPass(deps: MemoryPassDeps, report: MemoryPassReport): Promise<void> {
  const { store, log } = deps
  const now = deps.now()

  // 1. Inputs every later step needs. A failure here skips the whole pass (nothing is written):
  // a null pin from a failed read would resolve the mirrored pin; unknown press levels could
  // let an "out" player through.
  let ctx: DeriveContext
  let levels: Map<number, PressLevel>
  try {
    ctx = await store.loadDeriveContext(now)
  } catch (err: unknown) {
    report.failures.push(`derive context failed, pass skipped: ${msg(err)}`)
    log(`memory pass skipped: derive context failed (${msg(err)})`)
    return
  }
  try {
    levels = await store.loadPressLevels(null)
  } catch (err: unknown) {
    report.failures.push(`press levels failed, pass skipped: ${msg(err)}`)
    log(`memory pass skipped: press levels failed (${msg(err)})`)
    return
  }
  const isOut = (ids: readonly number[]): boolean => ids.some((id) => levels.get(id) === 'out')

  // 2a. Claim check (step 2). Runs before the detectors and derive, so this pass derives from
  // the new trust. Its own try: a failure (also a missing 0092 column) is logged and the rest of
  // the pass goes on. A dry run only plans; a real run writes the updates in one transaction.
  let claimUpdates: ClaimTrustUpdate[] = []
  try {
    const plan = await planClaims(store, now)
    if (!deps.dryRun && plan.updates.length > 0) await store.applyClaimChecks(plan.updates)
    claimUpdates = plan.updates
    report.claims = {
      checked: plan.checked,
      contradicted: plan.updates.filter((u) => u.trust === 'contradicted').length,
      cleared: plan.updates.filter((u) => u.trust === 'claim').length,
    }
  } catch (err: unknown) {
    report.failures.push(`claims failed: ${msg(err)}`)
    log(`memory pass: claims failed (${msg(err)})`)
  }

  // 2b. The story editor (#chel). Its own try: it never stops the pass.
  if (deps.editor !== undefined && !deps.dryRun) {
    try {
      await deps.editor()
    } catch (err: unknown) {
      report.failures.push(`story editor failed: ${msg(err)}`)
      log(`[story] editor failed: ${msg(err)}`)
    }
  }

  // 2c. Detectors. Each source is on its own: a failure is logged and the others still run.
  const found: MemoryEventDraft[] = []
  const source = async (name: string, run: () => Promise<MemoryEventDraft[]>): Promise<void> => {
    try {
      found.push(...(await run()))
    } catch (err: unknown) {
      report.failures.push(`${name} failed: ${msg(err)}`)
      log(`memory pass: ${name} failed (${msg(err)})`)
    }
  }
  await source('absence', async () => {
    const input = await store.loadAbsenceInput(now)
    return input === null ? [] : [...detectAbsences(input), ...detectReturns(input)]
  })
  await source('club finals', async () =>
    detectClubFinals(await store.loadClubFinalsInputs(await store.finalsSince(now)), now),
  )
  await source('contract year', async () =>
    detectContractYears(await store.loadContractYearInputs(now), now),
  )
  await source('feud', async () => {
    const { rows, openFeuds } = await store.loadFeudInputs(now)
    return detectFeuds({ rows, openFeuds, now })
  })
  await source('gm notes', async () =>
    importGmNotes(
      await store.loadGmNoteInputs(new Date(now.getTime() - MEMORY_LIMITS.gmNoteDays * DAY_MS)),
      now,
      crudeHit,
    ),
  )

  const drafts = found.filter((d) => {
    if (!isOut(d.subjectPlayerIds)) return true
    report.skippedOut++
    return false
  })
  report.events.found = drafts.length
  report.byKind = count(drafts, (d) => d.kind)
  report.detail.events = drafts

  // 3. Events.
  let stored = await store.listMemoryEvents({ now, limit: EVENT_LIMIT })
  const storedKeys = new Set(stored.map((e) => e.dedupeKey))
  const fresh = drafts.filter((d) => !storedKeys.has(d.dedupeKey))
  if (deps.dryRun) {
    report.events.inserted = fresh.length
    // Synthetic negative ids: the derive step sees what the stored journal would hold.
    stored = [...stored, ...fresh.map((d, i): MemoryEvent => ({ ...d, id: -(i + 1) }))]
    // The planned claim checks too, so the derive step shows the `claim_contradicted`
    // storylines a real run would create.
    const byId = new Map(claimUpdates.map((u) => [u.id, u] as const))
    stored = stored.map((e) => {
      const u = byId.get(e.id)
      return u === undefined ? e : { ...e, trust: u.trust, data: { ...e.data, ...u.patch } }
    })
  } else {
    if (drafts.length > 0) {
      const res = await store.insertMemoryEvents(drafts)
      report.events.inserted = res.inserted
    }
    stored = await store.listMemoryEvents({ now, limit: EVENT_LIMIT })
  }

  // 4. Storylines, derived from the stored events.
  const derived: StorylineDraft[] = deriveStorylines(stored, ctx).filter((d) => {
    if (!isOut(d.subjectPlayerIds)) return true
    report.skippedOut++
    return false
  })
  report.storylineKinds = count(derived, (d) => d.kind)
  const existing = await store.listMemoryStorylines({ now, activeOnly: false })
  const plan = reconcileStorylines(existing, derived, now)
  report.detail.plan = plan
  if (deps.dryRun) {
    report.storylines = { upserted: plan.upserts.length, resolved: plan.resolve.length }
    return
  }
  const idsByKey = new Map(stored.map((e) => [e.dedupeKey, e.id] as const))
  report.storylines = await store.applyStorylinePlan(plan, idsByKey, now)
  if (
    report.events.inserted > 0 ||
    report.storylines.upserted > 0 ||
    report.storylines.resolved > 0
  ) {
    log(
      `memory pass: ${String(report.events.inserted)} event(s), ${String(report.storylines.upserted)} storyline(s) written, ${String(report.storylines.resolved)} resolved`,
    )
  }
}

/** The real store. The db module is imported lazily so a test never opens a pool. */
export async function createDbMemoryStore(): Promise<MemoryStore> {
  const q = await import('@eanhl/db/queries')
  return {
    finalsSince: async (now) => {
      const seasons = await q.listClubSeasons()
      const place = q.currentSeasonPlace(seasons, now)
      const current = place === null ? undefined : seasons[place]
      if (place === null || current === undefined) return new Date(now.getTime() - 70 * DAY_MS)
      // The previous season of the same title too: a run that ended just before a season
      // boundary (the elimination on 2026-11-12, season 2 began 11-19) must still be seen.
      const previous = place > 0 ? seasons[place - 1] : undefined
      return previous !== undefined && previous.gameTitleId === current.gameTitleId
        ? previous.startsAt
        : current.startsAt
    },
    loadAbsenceInput: q.loadAbsenceInput,
    loadClubFinalsInputs: q.loadClubFinalsInputs,
    loadContractYearInputs: q.loadContractYearInputs,
    loadFeudInputs: q.loadFeudInputs,
    loadGmNoteInputs: q.loadGmNoteInputs,
    loadDeriveContext: q.loadDeriveContext,
    loadOpenClaims: q.loadOpenClaims,
    loadClaimEvidence: q.loadClaimEvidence,
    applyClaimChecks: q.applyClaimChecks,
    loadPressLevels: q.loadPressLevels,
    insertMemoryEvents: q.insertMemoryEvents,
    listMemoryEvents: q.listMemoryEvents,
    listMemoryStorylines: q.listMemoryStorylines,
    applyStorylinePlan: q.applyStorylinePlan,
  }
}

/**
 * The news desk's and the press's reader of long-absence returns (operator, 2026-12-06): the memory
 * detector's own input (`loadAbsenceInput`, read-only) and its own scan (`returnsOfMatches`), so the desk
 * and the memory journal never disagree. Wire it as `returnsOf` of the news and press stores. The db module
 * is imported lazily so a test never opens a pool. A game outside the detector's window (the previous club
 * season of the active title on) has no return.
 */
export const returnsFromDb: ReturnsOf = async (matchIds) => {
  if (matchIds.length === 0) return new Map()
  const q = await import('@eanhl/db/queries')
  const input = await q.loadAbsenceInput(new Date())
  return input === null ? new Map() : returnsOfMatches(input, matchIds)
}
