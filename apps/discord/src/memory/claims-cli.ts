/**
 * Claims backfill and catch-up CLI (memory step 2, plan C13, decision E8).
 *
 * Two steps. The operator reads the result of the first before the second writes anything.
 *
 *   1. DRY RUN (default). Reads the stored press answers that have no final run marker, makes ONE
 *      model call per usable answer, and writes a drafts FILE. It writes nothing to the database
 *      and records no spend row. It prints the estimated and the actual model spend and stops at
 *      a spend cap (`--max-usd`, default 1.00).
 *        DATABASE_URL=... ANTHROPIC_API_KEY=... \
 *          pnpm --filter @eanhl/discord claims -- [--since YYYY-MM-DD] [--limit N] \
 *            [--max-usd N] [--out claims-drafts.json] [--force]
 *
 *   2. APPLY. Writes EXACTLY the rows in the reviewed file, the run markers of its answers, and
 *      one `news_ai_usage` row with the file's totals. It calls no model and needs no API key.
 *        DATABASE_URL=... pnpm --filter @eanhl/discord claims -- --apply --from claims-drafts.json
 *
 * Catch-up of failed inline calls is the same command: a `failed` marker keeps the answer in the
 * list until it has failed `claimRunMaxAttempts` times. Neither step reads `.env`. A live
 * `--apply` and the real dry run need the operator's OK. The API key is read into the process
 * only and is never printed.
 */
import { existsSync, writeFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {
  MEMORY_LIMITS,
  claimDataOf,
  claimDedupeKey,
  planClaimChecks,
  type ClaimData,
  type ClaimEvidence,
  type ClaimSourceKind,
  type MemoryEventDraft,
} from '@eanhl/db/news'
import type {
  ClaimAnswerRow,
  ClaimEvidenceInput,
  ClaimStatementRow,
  PressRosterEntry,
} from '@eanhl/db/queries'
import { costUsd, type Usage } from '../news/cost.ts'
import { blockedRosterNames } from '../press/background-ask.ts'
import { extrasBudgetLeft } from '../press/rules.ts'
import type { ModelCall } from '../news/writer.ts'
import {
  dropDuplicateClaims,
  hasClaim,
  knownClaimsOf,
  rememberClaim,
  type KnownClaims,
} from './claims-dedupe.ts'
import { LEADING_SAYS, extractClaims } from './claims-extract.ts'
import { claimDrafts, claimGate, type ClaimAnswer } from './claims-flow.ts'

// ── Constants ────────────────────────────────────────────────────────────────

export const DRAFTS_FILE_VERSION = 1
export const DEFAULT_OUT = 'claims-drafts.json'
export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 500
export const DEFAULT_MAX_USD = 1
export const HARD_MAX_USD = 5
/** A drafts file older than this is refused by `--apply` (the data it was checked against moved on). */
export const MAX_FILE_AGE_MS = 24 * 60 * 60 * 1000
const CLOCK_SKEW_MS = 5 * 60 * 1000
const DAY_MS = 86_400_000
/** Input and output tokens of one extraction call, for the estimate printed before the run. */
export const ESTIMATE_TOKENS_PER_CALL = { input_tokens: 1800, output_tokens: 300 } as const
const PENDING_LIST_LIMIT = 5000

// ── The drafts file ──────────────────────────────────────────────────────────

export interface UsageTotals {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

export interface DraftsAnswer {
  source: 'scrum' | 'interview'
  answerId: number
  playerId: number
  /** `done`: mined (maybe 0 claims). `skipped`: a permanent reason, never mined. */
  status: 'done' | 'skipped'
  claims: MemoryEventDraft[]
}

export interface DraftsFile {
  version: typeof DRAFTS_FILE_VERSION
  generatedAt: string
  model: string
  /** Sum of the usage of every model call of the dry run. */
  usage: UsageTotals
  calls: number
  /** What the model calls cost (summed per call, so a mixed-model run is priced right). */
  costUsd: number
  answers: DraftsAnswer[]
}

const zeroUsage = (): UsageTotals => ({
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
})

export function addUsage(total: UsageTotals, u: Usage): void {
  total.input_tokens += u.input_tokens
  total.output_tokens += u.output_tokens
  total.cache_read_input_tokens += u.cache_read_input_tokens ?? 0
  total.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0
}

/** Pure: the file of a dry run. The totals are the sums of the calls. */
export function buildDraftsFile(args: {
  now: Date
  model: string
  calls: ReadonlyArray<{ model: string; usage: Usage }>
  answers: DraftsAnswer[]
}): DraftsFile {
  const usage = zeroUsage()
  let cost = 0
  for (const c of args.calls) {
    addUsage(usage, c.usage)
    cost += costUsd(c.model, c.usage)
  }
  return {
    version: DRAFTS_FILE_VERSION,
    generatedAt: args.now.toISOString(),
    model: args.model,
    usage,
    calls: args.calls.length,
    costUsd: Math.round(cost * 1e6) / 1e6,
    answers: args.answers,
  }
}

// ── Validation (the gate of --apply) ─────────────────────────────────────────

export type ValidatedDrafts = { ok: true; file: DraftsFile } | { ok: false; errors: string[] }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const isCount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1e12

function parseDate(v: unknown): Date | null {
  if (typeof v !== 'string') return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

const QUOTE_MARKS = /["“”„«»]/
const STARTS_THIRD_PERSON = /^(he|his) /i
const NIGHT = /^\d{4}-\d{2}-\d{2}$/

function validateClaim(
  raw: unknown,
  a: { source: 'scrum' | 'interview'; answerId: number; playerId: number },
  index: number,
  now: Date,
  where: string,
  errors: string[],
): MemoryEventDraft | null {
  const bad = (m: string): null => {
    errors.push(`${where}: ${m}`)
    return null
  }
  if (!isRecord(raw)) return bad('is not an object')
  const key = claimDedupeKey(a.source, a.answerId, index)
  if (raw['dedupeKey'] !== key) return bad(`dedupeKey is not ${key}`)
  if (raw['kind'] !== 'claim') return bad('kind is not "claim"')
  if (raw['source'] !== 'press_answer') return bad('source is not "press_answer"')
  const trust = raw['trust']
  if (trust !== 'claim' && trust !== 'contradicted') {
    return bad('trust is not "claim" or "contradicted"')
  }
  const occurredAt = parseDate(raw['occurredAt'])
  if (occurredAt === null) return bad('occurredAt is not a date')
  if (occurredAt.getTime() > now.getTime() + CLOCK_SKEW_MS)
    return bad('occurredAt is in the future')
  const expiresAt = parseDate(raw['expiresAt'])
  if (expiresAt === null) return bad('expiresAt is not a date')
  if (expiresAt.getTime() !== occurredAt.getTime() + MEMORY_LIMITS.claimDays * DAY_MS) {
    return bad(`expiresAt is not occurredAt + ${String(MEMORY_LIMITS.claimDays)} days`)
  }
  if (expiresAt.getTime() <= now.getTime()) return bad('the claim has already expired')
  const night = raw['night']
  if (typeof night !== 'string' || !NIGHT.test(night)) return bad('night is not YYYY-MM-DD')
  if (raw['matchId'] !== null || raw['gameTitleId'] !== null) return bad('has a match or title')
  if (raw['subjectClub'] !== false || raw['subjectReporter'] !== null) {
    return bad('subject is not the speaker alone')
  }
  const subjects = raw['subjectPlayerIds']
  if (!Array.isArray(subjects) || subjects.length !== 1 || subjects[0] !== a.playerId) {
    return bad(`subject is not player ${String(a.playerId)} alone`)
  }

  const rawData = raw['data']
  if (!isRecord(rawData)) return bad('data is not an object')
  if ('decision' in rawData) return bad('data holds a GM decision')
  const data: ClaimData | null = claimDataOf({ kind: 'claim', data: rawData })
  if (data === null) return bad('data is not a valid claim')
  if (data.sourceKind !== a.source || data.answerId !== a.answerId || data.index !== index) {
    return bad('data does not name this answer and index')
  }
  const statement = data.statement
  const chars = Array.from(statement).length
  if (chars < 1 || chars > MEMORY_LIMITS.claimStatementChars) {
    return bad(`statement is not 1 to ${String(MEMORY_LIMITS.claimStatementChars)} characters`)
  }
  if (!STARTS_THIRD_PERSON.test(statement)) return bad('statement does not start with he or his')
  if (LEADING_SAYS.test(statement)) return bad('statement starts with "he says"')
  if (QUOTE_MARKS.test(statement)) return bad('statement has quotation marks')
  const contradicted = trust === 'contradicted'
  if (contradicted !== (data.result === 'contradicted')) return bad('trust and result disagree')
  if (contradicted !== (data.contradictedAt !== null)) {
    return bad('contradictedAt does not match trust')
  }
  const summary = raw['summary']
  if (typeof summary !== 'string') return bad('summary is not text')
  const summaryChars = Array.from(summary).length
  if (summaryChars < 1 || summaryChars > 240) return bad('summary is not 1 to 240 characters')
  if (summaryChars < 240 && !summary.endsWith(` says ${statement}`)) {
    return bad('summary does not end with "says <statement>"')
  }
  const importance = data.check.kind !== 'none' ? 3 : 2
  if (raw['importance'] !== importance) return bad(`importance is not ${String(importance)}`)

  return {
    dedupeKey: key,
    kind: 'claim',
    source: 'press_answer',
    trust,
    occurredAt,
    night,
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [a.playerId],
    subjectClub: false,
    subjectReporter: null,
    summary,
    data: data as unknown as Record<string, unknown>,
    importance,
    expiresAt,
  }
}

/**
 * Pure: is this parsed JSON a drafts file `--apply` may use? Every problem is listed; one problem
 * refuses the whole file. The result holds NEW objects built field by field (dates revived), so a
 * stray field in the file is never written.
 */
export function validateDraftsFile(file: unknown, now: Date): ValidatedDrafts {
  const errors: string[] = []
  if (!isRecord(file)) return { ok: false, errors: ['the file is not a JSON object'] }
  if (file['version'] !== DRAFTS_FILE_VERSION) {
    errors.push(`unknown version (expected ${String(DRAFTS_FILE_VERSION)})`)
  }
  const generatedAt = parseDate(file['generatedAt'])
  if (generatedAt === null) errors.push('generatedAt is not a date')
  else {
    const age = now.getTime() - generatedAt.getTime()
    if (age > MAX_FILE_AGE_MS) {
      errors.push('the file is older than 24 hours: run the dry run again')
    }
    if (age < -CLOCK_SKEW_MS) errors.push('generatedAt is in the future')
  }
  const model = file['model']
  if (typeof model !== 'string' || model.trim() === '') errors.push('model is missing')

  const usage = file['usage']
  let totals: UsageTotals | null = null
  if (
    isRecord(usage) &&
    isCount(usage['input_tokens']) &&
    isCount(usage['output_tokens']) &&
    isCount(usage['cache_read_input_tokens']) &&
    isCount(usage['cache_creation_input_tokens'])
  ) {
    totals = {
      input_tokens: usage['input_tokens'],
      output_tokens: usage['output_tokens'],
      cache_read_input_tokens: usage['cache_read_input_tokens'],
      cache_creation_input_tokens: usage['cache_creation_input_tokens'],
    }
  } else errors.push('usage totals are missing or not whole numbers')
  const calls = file['calls']
  if (!isCount(calls)) errors.push('calls is not a whole number')
  const cost = file['costUsd']
  if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0 || cost > HARD_MAX_USD) {
    errors.push(`costUsd is not a number from 0 to ${String(HARD_MAX_USD)}`)
  }

  const rawAnswers = file['answers']
  const answers: DraftsAnswer[] = []
  if (!Array.isArray(rawAnswers)) errors.push('answers is not a list')
  else if (rawAnswers.length === 0) errors.push('the file holds no answers')
  else if (rawAnswers.length > MAX_LIMIT) {
    errors.push(`the file holds more than ${String(MAX_LIMIT)} answers`)
  } else {
    const seen = new Set<string>()
    rawAnswers.forEach((ra: unknown, i) => {
      const where = `answer #${String(i + 1)}`
      if (!isRecord(ra)) {
        errors.push(`${where}: is not an object`)
        return
      }
      const source = ra['source']
      const answerId = ra['answerId']
      const playerId = ra['playerId']
      if (source !== 'scrum' && source !== 'interview') {
        errors.push(`${where}: source is not "scrum" or "interview"`)
        return
      }
      if (
        typeof answerId !== 'number' ||
        !Number.isInteger(answerId) ||
        answerId <= 0 ||
        typeof playerId !== 'number' ||
        !Number.isInteger(playerId) ||
        playerId <= 0
      ) {
        errors.push(`${where}: answerId or playerId is not a positive whole number`)
        return
      }
      const id = `${source}:${String(answerId)}`
      if (seen.has(id)) {
        errors.push(`${where}: ${id} appears twice`)
        return
      }
      seen.add(id)
      const status = ra['status']
      if (status !== 'done' && status !== 'skipped') {
        errors.push(`${where}: status is not "done" or "skipped"`)
        return
      }
      const rawClaims = ra['claims']
      if (!Array.isArray(rawClaims)) {
        errors.push(`${where}: claims is not a list`)
        return
      }
      if (rawClaims.length > MEMORY_LIMITS.claimsPerAnswer) {
        errors.push(`${where}: more than ${String(MEMORY_LIMITS.claimsPerAnswer)} claims`)
        return
      }
      if (status === 'skipped' && rawClaims.length > 0) {
        errors.push(`${where}: a skipped answer holds claims`)
        return
      }
      const a = { source: source as 'scrum' | 'interview', answerId, playerId }
      const claims: MemoryEventDraft[] = []
      rawClaims.forEach((rc: unknown, k) => {
        const d = validateClaim(rc, a, k, now, `${where} (${id}) claim ${String(k)}`, errors)
        if (d !== null) claims.push(d)
      })
      answers.push({ ...a, status, claims })
    })
  }

  if (errors.length > 0 || generatedAt === null || totals === null) return { ok: false, errors }
  return {
    ok: true,
    file: {
      version: DRAFTS_FILE_VERSION,
      generatedAt: generatedAt.toISOString(),
      model: model as string,
      usage: totals,
      calls: calls as number,
      costUsd: cost as number,
      answers,
    },
  }
}

/** Text of a file to a validated file; unreadable JSON is a refusal, not a throw. */
export function parseDraftsFileText(text: string, now: Date): ValidatedDrafts {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['the file is not valid JSON'] }
  }
  return validateDraftsFile(raw, now)
}

// ── Dry run ──────────────────────────────────────────────────────────────────

/** The reads of a dry run. There is no write method here on purpose. */
export interface DryRunStore {
  listAnswersToMine(a: { since: Date | null; limit: number }): Promise<ClaimAnswerRow[]>
  listPressRoster(): Promise<PressRosterEntry[]>
  monthNewsSpendUsd(now: Date): Promise<number>
  loadClaimEvidence(claims: ClaimEvidenceInput[]): Promise<Map<number, ClaimEvidence>>
}

export interface DryRunDeps {
  call: ModelCall
  now(): Date
  log(m: string): void
  store: DryRunStore
  model: string
  monthlyLimitUsd: number
  maxUsd: number
}

export interface DryRunReport {
  file: DraftsFile
  estimatedUsd: number
  actualUsd: number
  considered: number
  skipped: number
  ineligible: number
  failed: number[]
  /** Claims dropped because an earlier answer of the run gave the same text for the same player. */
  duplicates: number
  /** Answers not sent to the model because the spend cap or the month budget was reached. */
  notRun: number
  stoppedBy: 'cap' | 'budget' | null
  /** One printable line per claim: answer id next to the claim. */
  lines: string[]
}

export function estimateCallUsd(model: string): number {
  return costUsd(model, ESTIMATE_TOKENS_PER_CALL)
}

const toAnswer = (r: ClaimAnswerRow): ClaimAnswer => ({
  source: r.source,
  answerId: r.answerId,
  playerId: r.playerId,
  night: r.night,
  at: r.at,
  reporter: r.reporter,
  question: r.question,
  answer: r.answer,
  usability: 'usable',
  isTest: false,
  refused: false,
  forbiddenNames: [],
})

/**
 * One dry run. Reads only. The same gates as `finishClaimsForAnswer`, one model call per usable
 * answer, the first check of every claim, and the drafts file (not yet written to disk).
 */
export async function runDryRun(
  deps: DryRunDeps,
  opts: { since: Date | null; limit: number },
): Promise<DryRunReport> {
  const now = deps.now()
  const rows = await deps.store.listAnswersToMine({ since: opts.since, limit: opts.limit })
  const roster = await deps.store.listPressRoster()
  const monthSpend = await deps.store.monthNewsSpendUsd(now)
  const perCall = estimateCallUsd(deps.model)

  const planned = rows.map((r) => {
    const a = toAnswer(r)
    const owner = roster.find((p) => p.playerId === a.playerId)
    return { a, owner, gate: claimGate(a, owner) }
  })
  const estimatedUsd = planned.filter((p) => p.gate === 'ok').length * perCall
  deps.log(
    `claims: ${String(rows.length)} answers to look at, ${String(planned.filter((p) => p.gate === 'ok').length)} to send to the model; estimated spend $${estimatedUsd.toFixed(3)} (cap $${deps.maxUsd.toFixed(2)})`,
  )

  const calls: { model: string; usage: Usage }[] = []
  let spent = 0
  const record = (_purpose: 'write' | 'review', model: string, usage: Usage): Promise<void> => {
    calls.push({ model, usage })
    spent += costUsd(model, usage)
    return Promise.resolve()
  }

  const answers: DraftsAnswer[] = []
  const failed: number[] = []
  /** Claim texts kept so far in this run, per player: a later copy of the same text is dropped. */
  const seen: KnownClaims = new Map()
  let duplicates = 0
  let skipped = 0
  let ineligible = 0
  let notRun = 0
  let stoppedBy: 'cap' | 'budget' | null = null

  for (const p of planned) {
    const { a, owner, gate } = p
    if (gate === 'ineligible' || a.playerId === null) {
      ineligible++
      continue
    }
    if (gate === 'skip' || owner === undefined) {
      skipped++
      answers.push({
        source: a.source as 'scrum' | 'interview',
        answerId: a.answerId,
        playerId: a.playerId,
        status: 'skipped',
        claims: [],
      })
      continue
    }
    if (stoppedBy === null) {
      if (spent + perCall > deps.maxUsd) stoppedBy = 'cap'
      else if (!extrasBudgetLeft(monthSpend + spent, deps.monthlyLimitUsd)) stoppedBy = 'budget'
    }
    if (stoppedBy !== null) {
      notRun++
      continue
    }
    const res = await extractClaims(
      deps.call,
      {
        ownerName: owner.name,
        blockedNames: [...a.forbiddenNames, ...blockedRosterNames(roster, [owner.playerId], true)],
        question: a.question,
        answer: a.answer,
      },
      record,
    )
    if (!res.ok) {
      failed.push(a.answerId)
      continue
    }
    // Dropped BEFORE the drafts are built: the file needs the claims of an answer to be indexed 0, 1, ...
    const fresh = res.claims.filter((c) => {
      if (hasClaim(seen, owner.playerId, c.statement)) {
        duplicates++
        deps.log(
          `claims: ${a.source} answer ${String(a.answerId)}: dropped a claim the player already has: ${c.statement}`,
        )
        return false
      }
      rememberClaim(seen, owner.playerId, c.statement)
      return true
    })
    answers.push({
      source: a.source as 'scrum' | 'interview',
      answerId: a.answerId,
      playerId: owner.playerId,
      status: 'done',
      claims: claimDrafts(a, { playerId: owner.playerId, name: owner.name }, fresh),
    })
  }

  await firstChecks(deps, answers, now)

  const file = buildDraftsFile({ now, model: deps.model, calls, answers })
  const lines: string[] = []
  for (const a of answers) {
    for (const c of a.claims) {
      const d = c.data as unknown as ClaimData
      lines.push(
        `${a.source} answer ${String(a.answerId)} [player ${String(a.playerId)}] ${c.trust}/${d.result} ${JSON.stringify(d.check)}: ${c.summary}`,
      )
    }
  }
  return {
    file,
    estimatedUsd,
    actualUsd: file.costUsd,
    considered: rows.length,
    skipped,
    ineligible,
    failed,
    duplicates,
    notRun,
    stoppedBy,
    lines,
  }
}

/** The first check of every draft: a claim the data already contradicts is written `contradicted`. */
async function firstChecks(deps: DryRunDeps, answers: DraftsAnswer[], now: Date): Promise<void> {
  const drafts = answers.flatMap((a) => a.claims)
  if (drafts.length === 0) return
  const inputs: ClaimEvidenceInput[] = drafts.map((d, i) => ({
    id: i + 1,
    playerId: d.subjectPlayerIds[0] as number,
    claimAt: d.occurredAt,
  }))
  let evidence: Map<number, ClaimEvidence>
  try {
    evidence = await deps.store.loadClaimEvidence(inputs)
  } catch (err: unknown) {
    deps.log(
      `claims: first check not done, claims stay unchecked (${err instanceof Error ? err.message : String(err)}); the memory pass checks them later`,
    )
    return
  }
  const updates = planClaimChecks(
    drafts.map((d, i) => ({
      id: i + 1,
      trust: 'claim' as const,
      data: d.data as unknown as ClaimData,
    })),
    evidence,
    now,
  )
  for (const u of updates) {
    const d = drafts[u.id - 1]
    if (d === undefined) continue
    d.trust = u.trust
    d.data = { ...d.data, ...u.patch }
  }
}

// ── Apply ────────────────────────────────────────────────────────────────────

/** The reads and writes of `--apply`. No model, no switch read. */
export interface ApplyStore {
  listAnswersToMine(a: { since: Date | null; limit: number }): Promise<ClaimAnswerRow[]>
  listPressRoster(): Promise<PressRosterEntry[]>
  /** The claim texts these players already have (read only). */
  listClaimStatements(playerIds: number[], now: Date): Promise<ClaimStatementRow[]>
  insertClaimEvents(drafts: MemoryEventDraft[]): Promise<{ inserted: number; existing: number }>
  markClaimRun(a: {
    source: ClaimSourceKind
    answerId: number
    status: 'done' | 'skipped'
    claims: number
  }): Promise<void>
  recordNewsUsage(row: {
    jobId: null
    purpose: 'write'
    model: string
    inputTokens: number
    outputTokens: number
    cacheReadTokens: number
    cacheWriteTokens: number
    costUsd: number
  }): Promise<void>
}

export interface ApplyAnswerPlan {
  answer: DraftsAnswer
  action: 'apply' | 'skip'
  reason: string | null
}

/**
 * Pure: which answers of a VALIDATED file may be written now. `pending` = the answers that still
 * have no final run marker (from `listAnswersToMine`); an answer that is not there has a marker
 * (or is no longer a usable, non-test answer) and is skipped. A speaker who is now "out", is not
 * on the roster, or is not the player the file names is skipped too.
 */
export function planApply(
  file: DraftsFile,
  pending: ReadonlyArray<{ source: string; answerId: number; playerId: number }>,
  roster: ReadonlyArray<Pick<PressRosterEntry, 'playerId' | 'pressLevel'>>,
): ApplyAnswerPlan[] {
  return file.answers.map((answer) => {
    const row = pending.find((p) => p.source === answer.source && p.answerId === answer.answerId)
    if (row === undefined) {
      return {
        answer,
        action: 'skip',
        reason: 'already has a run marker (or is no longer a usable answer)',
      }
    }
    if (row.playerId !== answer.playerId) {
      return { answer, action: 'skip', reason: 'the stored answer belongs to another player' }
    }
    const owner = roster.find((r) => r.playerId === answer.playerId)
    if (owner === undefined)
      return { answer, action: 'skip', reason: 'speaker is not on the roster' }
    if (owner.pressLevel === 'out')
      return { answer, action: 'skip', reason: 'speaker is now "Leave me out"' }
    return { answer, action: 'apply', reason: null }
  })
}

export interface ApplyReport {
  plan: ApplyAnswerPlan[]
  applied: number
  claimsInserted: number
  claimsExisting: number
  /** Drafts not written: the player already has a claim with the same text. */
  claimsDuplicate: number
  markers: number
  failures: string[]
  usageRecorded: boolean
  /** True when nothing could be applied: the file was refused as a whole. */
  refused: boolean
}

/**
 * Writes the rows of a validated file for the answers that pass `planApply`, and nothing else.
 * Refuses (writes nothing) when no answer passes. The usage row is written last, once, and only
 * when every answer went through without a failure.
 */
export async function runApply(
  deps: { store: ApplyStore; log(m: string): void; now(): Date },
  file: DraftsFile,
): Promise<ApplyReport> {
  const pending = await deps.store.listAnswersToMine({ since: null, limit: PENDING_LIST_LIMIT })
  const roster = await deps.store.listPressRoster()
  const plan = planApply(file, pending, roster)
  const report: ApplyReport = {
    plan,
    applied: 0,
    claimsInserted: 0,
    claimsExisting: 0,
    claimsDuplicate: 0,
    markers: 0,
    failures: [],
    usageRecorded: false,
    refused: false,
  }
  const todo = plan.filter((p) => p.action === 'apply')
  if (todo.length === 0) {
    report.refused = true
    return report
  }
  // What the speakers already have, read once. A failed read stops the apply before any write.
  const playerIds = [
    ...new Set(todo.filter((p) => p.answer.claims.length > 0).map((p) => p.answer.playerId)),
  ]
  let known: KnownClaims
  try {
    known = knownClaimsOf(
      playerIds.length === 0 ? [] : await deps.store.listClaimStatements(playerIds, deps.now()),
    )
  } catch (err: unknown) {
    report.failures.push(
      `could not read the claims already stored, nothing written: ${err instanceof Error ? err.message : String(err)}`,
    )
    report.refused = true
    return report
  }
  for (const p of todo) {
    const a = p.answer
    const id = `${a.source} answer ${String(a.answerId)}`
    try {
      let count = 0
      if (a.claims.length > 0) {
        const { keep, dropped } = dropDuplicateClaims(a.claims, known)
        report.claimsDuplicate += dropped.length
        for (const d of dropped) {
          deps.log(`claims: ${id}: skipped, the player already has this claim: ${d.summary}`)
        }
        if (keep.length > 0) {
          const r = await deps.store.insertClaimEvents(keep)
          report.claimsInserted += r.inserted
          report.claimsExisting += r.existing
          count = r.inserted + r.existing
        }
      }
      await deps.store.markClaimRun({
        source: a.source,
        answerId: a.answerId,
        status: a.status,
        claims: count,
      })
      report.markers++
      report.applied++
    } catch (err: unknown) {
      report.failures.push(`${id}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (report.failures.length === 0) {
    try {
      await deps.store.recordNewsUsage({
        jobId: null,
        purpose: 'write',
        model: file.model,
        inputTokens: file.usage.input_tokens,
        outputTokens: file.usage.output_tokens,
        cacheReadTokens: file.usage.cache_read_input_tokens,
        cacheWriteTokens: file.usage.cache_creation_input_tokens,
        costUsd: file.costUsd,
      })
      report.usageRecorded = true
    } catch (err: unknown) {
      report.failures.push(
        `spend row not written: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
  return report
}

// ── Arguments ────────────────────────────────────────────────────────────────

export type CliArgs =
  | {
      mode: 'dry'
      since: Date | null
      limit: number
      maxUsd: number
      out: string
      force: boolean
    }
  | { mode: 'apply'; from: string }

export type ParsedArgs = { ok: true; args: CliArgs } | { ok: false; error: string }

/** Strict: an unknown flag, a missing value or a flag of the other mode is an error. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string | true>()
  const valued = new Set(['--since', '--limit', '--max-usd', '--out', '--from'])
  const bare = new Set(['--apply', '--force'])
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === '--') continue
    if (valued.has(arg)) {
      const v = argv[i + 1]
      if (v === undefined || v.startsWith('--')) return { ok: false, error: `${arg} needs a value` }
      if (flags.has(arg)) return { ok: false, error: `${arg} given twice` }
      flags.set(arg, v)
      i++
    } else if (bare.has(arg)) flags.set(arg, true)
    else return { ok: false, error: `unknown argument ${arg}` }
  }
  if (flags.has('--apply')) {
    const extra = ['--since', '--limit', '--max-usd', '--out', '--force'].filter((f) =>
      flags.has(f),
    )
    if (extra.length > 0) {
      return { ok: false, error: `${extra.join(', ')} is for the dry run, not for --apply` }
    }
    const from = flags.get('--from')
    if (typeof from !== 'string') return { ok: false, error: '--apply needs --from <file>' }
    return { ok: true, args: { mode: 'apply', from } }
  }
  if (flags.has('--from')) return { ok: false, error: '--from is only for --apply' }

  let since: Date | null = null
  const rawSince = flags.get('--since')
  if (typeof rawSince === 'string') {
    since = /^\d{4}-\d{2}-\d{2}$/.test(rawSince) ? new Date(`${rawSince}T00:00:00Z`) : null
    if (since === null || Number.isNaN(since.getTime())) {
      return { ok: false, error: '--since must be a date like 2026-11-01 (UTC midnight)' }
    }
  }
  let limit = DEFAULT_LIMIT
  const rawLimit = flags.get('--limit')
  if (typeof rawLimit === 'string') {
    limit = /^\d+$/.test(rawLimit) ? Number(rawLimit) : Number.NaN
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
      return { ok: false, error: `--limit must be a whole number from 1 to ${String(MAX_LIMIT)}` }
    }
  }
  let maxUsd = DEFAULT_MAX_USD
  const rawMax = flags.get('--max-usd')
  if (typeof rawMax === 'string') {
    maxUsd = /^\d+(\.\d+)?$/.test(rawMax) ? Number(rawMax) : Number.NaN
    if (!Number.isFinite(maxUsd) || maxUsd <= 0 || maxUsd > HARD_MAX_USD) {
      return { ok: false, error: `--max-usd must be above 0 and at most ${String(HARD_MAX_USD)}` }
    }
  }
  const out = flags.get('--out')
  return {
    ok: true,
    args: {
      mode: 'dry',
      since,
      limit,
      maxUsd,
      out: typeof out === 'string' ? out : DEFAULT_OUT,
      force: flags.has('--force'),
    },
  }
}

// ── Main (not run when imported by a test) ───────────────────────────────────

function dbTarget(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname}:${u.port === '' ? '5432' : u.port}${u.pathname}`
  } catch {
    return '(unreadable DATABASE_URL)'
  }
}

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed.ok) {
    console.error(`claims: ${parsed.error}`)
    return 2
  }
  const args = parsed.args
  const url = process.env['DATABASE_URL'] ?? ''
  if (url === '') {
    console.error(
      'claims: DATABASE_URL is not set. Set it in the environment first (never read from .env here).',
    )
    return 2
  }
  console.error(`claims: ${args.mode === 'apply' ? 'APPLY' : 'dry run'} on ${dbTarget(url)}`)
  const q = await import('@eanhl/db/queries')

  if (args.mode === 'apply') {
    let text: string
    try {
      text = readFileSync(args.from, 'utf8')
    } catch {
      console.error(`claims: cannot read ${args.from}. Nothing was written.`)
      return 2
    }
    const v = parseDraftsFileText(text, new Date())
    if (!v.ok) {
      console.error(`claims: REFUSED. ${args.from} cannot be applied. Nothing was written.`)
      for (const e of v.errors) console.error(`  - ${e}`)
      return 2
    }
    const rep = await runApply(
      {
        log: (m) => console.error(m),
        now: () => new Date(),
        store: {
          listAnswersToMine: q.listAnswersToMine,
          listPressRoster: q.listPressRoster,
          listClaimStatements: q.listClaimStatements,
          insertClaimEvents: q.insertMemoryEvents,
          markClaimRun: q.markClaimRun,
          recordNewsUsage: q.recordNewsUsage,
        },
      },
      v.file,
    )
    for (const p of rep.plan) {
      console.log(
        `  ${p.answer.source} answer ${String(p.answer.answerId)}: ${p.action === 'apply' ? `applied (${String(p.answer.claims.length)} claims, marker ${p.answer.status})` : `SKIPPED, ${p.reason ?? ''}`}`,
      )
    }
    if (rep.refused) {
      for (const f of rep.failures) console.error(`  - ${f}`)
      console.error('claims: REFUSED. No answer in the file can be applied. Nothing was written.')
      return 2
    }
    console.log(
      `wrote: ${String(rep.claimsInserted)} new claim rows, ${String(rep.claimsExisting)} already stored, ${String(rep.claimsDuplicate)} skipped (the player already has that claim), ${String(rep.markers)} markers, spend row ${rep.usageRecorded ? `$${v.file.costUsd.toFixed(4)}` : 'NOT written'}`,
    )
    for (const f of rep.failures) console.log(`  FAILED: ${f}`)
    return rep.failures.length > 0 ? 1 : 0
  }

  // Dry run.
  const apiKey = process.env['ANTHROPIC_API_KEY'] ?? ''
  if (apiKey === '') {
    console.error('claims: ANTHROPIC_API_KEY is not set. Set it in the environment first.')
    return 2
  }
  if (existsSync(args.out) && !args.force) {
    console.error(
      `claims: ${args.out} already exists. Use --out <other file> or --force. Nothing was spent.`,
    )
    return 2
  }
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { anthropicModelCall } = await import('../news/writer.ts')
  const model = process.env['NEWS_MODEL']?.trim() || 'claude-opus-5-5'
  const limitRaw = Number(process.env['NEWS_MONTHLY_LIMIT_USD'] ?? '')
  const monthlyLimitUsd = Number.isFinite(limitRaw) && limitRaw > 0 ? limitRaw : 20
  const rep = await runDryRun(
    {
      call: anthropicModelCall(new Anthropic({ apiKey }), model),
      now: () => new Date(),
      log: (m) => console.error(m),
      store: {
        listAnswersToMine: q.listAnswersToMine,
        listPressRoster: q.listPressRoster,
        monthNewsSpendUsd: q.monthNewsSpendUsd,
        loadClaimEvidence: q.loadClaimEvidence,
      },
      model,
      monthlyLimitUsd,
      maxUsd: args.maxUsd,
    },
    { since: args.since, limit: args.limit },
  )
  writeFileSync(args.out, `${JSON.stringify(rep.file, null, 2)}\n`, { mode: 0o600 })
  for (const l of rep.lines) console.log(`  ${l}`)
  console.log(
    `answers: ${String(rep.considered)} read, ${String(rep.ineligible)} not eligible, ${String(rep.skipped)} skipped for good, ${String(rep.failed.length)} failed, ${String(rep.notRun)} not run`,
  )
  if (rep.duplicates > 0) {
    console.log(
      `  ${String(rep.duplicates)} claim(s) dropped: same text as an earlier claim of the same player`,
    )
  }
  console.log(
    `claims: ${String(rep.lines.length)} in ${args.out} (${String(rep.file.calls)} model calls)`,
  )
  console.log(
    `spend: estimated $${rep.estimatedUsd.toFixed(3)}, actual $${rep.actualUsd.toFixed(4)}, cap $${args.maxUsd.toFixed(2)} (nothing recorded in the database)`,
  )
  if (rep.stoppedBy === 'cap') {
    console.log('STOPPED: the spend cap was reached. Raise --max-usd and run again for the rest.')
  } else if (rep.stoppedBy === 'budget') {
    console.log('STOPPED: the monthly extras budget is spent.')
  }
  if (rep.failed.length > 0) {
    console.log(`  FAILED answers (not in the file, no marker): ${rep.failed.join(', ')}`)
  }
  console.log(`Read ${args.out}, then: claims -- --apply --from ${args.out}`)
  return rep.failed.length > 0 || rep.stoppedBy !== null ? 1 : 0
}

const entry = process.argv[1]
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exit(await main())
}
