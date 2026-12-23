// Story editor, one run (spec 5.5, 5.8): keep the open story facts current, find new club members,
// read #chel after the cursor, ask the model, save the items, then plan and write the drafts.
//
// Order and safety:
// - One run at a time over every service: the store's run lock (a DB try-lock). A second run that
//   finds it taken does nothing ("busy").
// - Facts first: a lifted or ended story fact gets its end (`expires_at`), so its lore storyline
//   resolves. Only facts still open go to the item gate.
// - The cursor is saved only after the batch's items are stored. A failed cursor write stops the
//   run before any draft, so the next run reads the same messages again: the items dedupe by key
//   and the beats are drafted once.
// - Spend: $0.50 a night (the state row, added in SQL) and the monthly cap; checked before every
//   model call. Every call is recorded. No beat text starts within `STORY_WRITE_RESERVE_USD` of the
//   night limit: the rest is kept for reading (the story file matters more than a post).
// - Database rules: an item or draft that breaks a rule of its table (a CHECK, NOT NULL, a foreign
//   key) is dropped and logged by its kind and the rule's name; the others are saved and the
//   cursor moves. Only a database outage stops the run (and then the cursor stays).
// - It never throws: a failure is logged as `[story] ...` (the cause only, never SQL or values)
//   and the run returns `stopped: 'error'`.
// - It posts nothing and DMs nothing: it writes drafts (`logged` in log mode).
import {
  FACT_STATUSES,
  REPORTERS,
  acceptEditorItems,
  applyAddedSource,
  describeError,
  detectFactConflicts,
  detectNewMembers,
  draftExpired,
  factEndsAt,
  factsLiftedBy,
  nightKey,
  planEditorActions,
  proposeDiscordLinks,
  storyDraftRuleProblem,
  welcomeRef,
  type AcceptContext,
  type ChelMessage,
  type DraftOrigin,
  type EditorBeat,
  type FactStatus,
  type FoAuthorId,
  type GameNight,
  type LinkProposal,
  type MemoryEvent,
  type MemoryEventDraft,
  type MemoryForWriter,
  type NewStoryDraft,
  type NewsFactsResponse,
  type PressLevel,
  type ReporterId,
  type StoryDraft,
} from '@eanhl/db/news'
import type { EditorState, EditorStatePatch, ListDraftsArgs, TitleMembers } from '@eanhl/db/queries'
import { costUsd } from '../../news/cost.ts'
import { allowedNumbers } from '../../news/fact-check.ts'
import { reporterVoice } from '../../news/prompts.ts'
import { NewsRetryableError, NewsStopError, type ModelCall } from '../../news/writer.ts'
import type { Recorder } from '../../press/asker.ts'
import { extrasBudgetLeft } from '../../press/rules.ts'
import {
  EXTRACT_BATCH_MAX,
  chelBatches,
  extractStory,
  oneLine,
  outNamesOf,
  type Beat,
  type ExtractContext,
} from './extract.ts'
import { ownTextKey, readChelSince, type ReadDeps } from './read.ts'
import { BEAT_MAX_CHARS, beatSheet, writeBeatText } from './write-beat.ts'

export type EditorMode = 'off' | 'log' | 'on'

/** `STORY_EDITOR`: exactly `log` or `on` (case and spaces ignored); anything else is off. */
export function storyEditorMode(env: Record<string, string | undefined>): EditorMode {
  const v = env['STORY_EDITOR']?.trim().toLowerCase()
  return v === 'on' ? 'on' : v === 'log' ? 'log' : 'off'
}

/** The editor's model spend in one night (spec 5.8). */
export const STORY_NIGHT_LIMIT_USD = 0.5
/**
 * No beat text starts once the night's spend is this close to the limit: beat texts stop at $0.30
 * (the spec's target), the rest is kept for reading.
 */
export const STORY_WRITE_RESERVE_USD = 0.2

/**
 * The editor's models: `STORY_EDITOR_MODEL` for the story request (default: the call's own, the
 * news model), `STORY_EDITOR_WRITE_MODEL` for the beat texts and their review (default:
 * `STORY_EDITOR_MODEL`). Blank = not set.
 */
export function storyEditorModels(env: Record<string, string | undefined>): {
  extract: string | undefined
  write: string | undefined
} {
  const extract = env['STORY_EDITOR_MODEL']?.trim() || undefined
  return { extract, write: env['STORY_EDITOR_WRITE_MODEL']?.trim() || extract }
}
/**
 * The run sits on the news loop's path (the memory pass): no new model call starts after this long,
 * and one call may take at most `STORY_CALL_TIMEOUT_MS`.
 */
export const STORY_TIME_BUDGET_MS = 90_000
export const STORY_CALL_TIMEOUT_MS = 60_000
/** The default `max_tokens` of a model call (`anthropicModelCall`: `MAX_TOKENS` in news/writer.ts). */
export const STORY_CALL_MAX_OUTPUT_TOKENS = 16_000
/**
 * The editor's own `max_tokens` per call kind: about 2x the largest output of the dry runs of
 * 2026-12-22/23 (133 calls: story read 972, beat text 882, review 401), rounded up. An answer cut
 * off here is a bad answer (`json` null), never a crash.
 */
export const STORY_MAX_TOKENS = { extract: 2000, write: 1800, review: 900 } as const
/** A safe high count of a request's input tokens: one for every 2 characters, plus its frame. */
const INPUT_CHARS_PER_TOKEN = 2
const INPUT_FRAME_TOKENS = 1_000

/**
 * The highest possible cost of one model call in USD: its `maxTokens` (else
 * `STORY_CALL_MAX_OUTPUT_TOKENS`, as the call does) at the model's output price, plus a safe high
 * count of its input at the dearer of the input and cache-write prices. No model (the call's own)
 * or an unknown one: the dearest row (`costUsd`).
 */
export function callCeilingUsd(req: Parameters<ModelCall>[0]): number {
  const max = req.maxTokens
  const output =
    max !== undefined && Number.isInteger(max) && max > 0 ? max : STORY_CALL_MAX_OUTPUT_TOKENS
  const chars = req.system.length + req.user.length + JSON.stringify(req.schema).length
  const input = Math.ceil(chars / INPUT_CHARS_PER_TOKEN) + INPUT_FRAME_TOKENS
  const model = req.model?.trim() ?? ''
  const asInput = costUsd(model, { input_tokens: input, output_tokens: 0 })
  const asCacheWrite = costUsd(model, {
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: input,
  })
  return (
    Math.max(asInput, asCacheWrite) + costUsd(model, { input_tokens: 0, output_tokens: output })
  )
}
/** Messages one run reads at most (4 batches); the rest wait for the next run. */
export const STORY_READ_MAX = 4 * EXTRACT_BATCH_MAX
/** The editor's own posts of this many days are read as context only. */
export const STORY_OWN_POST_DAYS = 14
/** Club nights read back at least this far (the recent nights and the sheet fallback). */
const NIGHTS_BACK_DAYS = 14
const DAY_MS = 24 * 60 * 60 * 1000
/** Discord gives at most 1000 guild members a request. */
const GUILD_MEMBERS_LIMIT = 1000

const FO_AUTHORS: readonly FoAuthorId[] = ['ray', 'bunk', 'hal', 'dot', 'sully']

/**
 * The front-office voices, short. The full voices live in front-office/voices.ts, which public
 * code must not import (front-office/boundary.test.ts); `EditorDeps.foVoices` may pass longer ones.
 * Each line carries the character's full name.
 */
export const FO_VOICE_LINES: Readonly<Record<FoAuthorId, string>> = {
  ray: 'You are Ray Dufresne, General Manager of the Boogeymen. Calm executive confidence, warmth and quiet wit. Fair, a closer, never cruel. Clean language: no swearing at all.',
  bunk: 'You are Bunk McAllister, Head Coach of the Boogeymen. Direct and terse, short sentences, old school. Compete level, defence and roles; no excuses. Criticise hockey, never the person. Clean language: no swearing at all.',
  hal: 'You are Hal Brennan, Owner of the Boogeymen. Grand, impatient and deeply sentimental about hockey; the dynasty is your legacy. Clean language: no swearing at all.',
  dot: 'You are Dot Vasquez, Capologist of the Boogeymen. Concise, literal, deadpan; one or two short sentences. Clean language: no swearing at all.',
  sully:
    "You are Sully Price, the players' agent. Flashy, smooth and loyal to your clients, with a salesman's smile. Clean language: no swearing at all.",
}

/** The cast lines for the model (who the front-office authors are). */
const CAST: readonly string[] = [
  'Ray Dufresne (ray), General Manager: signings, suspensions, send-downs, captaincy',
  'Bunk McAllister (bunk), Head Coach: lineup and roles',
  'Hal Brennan (hal), Owner',
  'Dot Vasquez (dot), Capologist: contracts and the cap',
  "Sully Price (sully), players' agent",
]

/** The front-office characters' full names. */
export const FO_FULL_NAMES: Readonly<Record<FoAuthorId, string>> = {
  ray: 'Ray Dufresne',
  bunk: 'Bunk McAllister',
  hal: 'Hal Brennan',
  dot: 'Dot Vasquez',
  sully: 'Sully Price',
}

const DISCORD_ID_RE = /^[0-9]{17,20}$/

/**
 * `STORY_FO_BOT_IDS`: the front-office bots' Discord user ids, `ray=<id>,bunk=<id>,...` (ids are not
 * secrets). A pair with an unknown name or a bad id is dropped. Map: user id → character id.
 */
export function parseFoBotIds(value: string | undefined): Map<string, FoAuthorId> {
  const out = new Map<string, FoAuthorId>()
  for (const part of (value ?? '').split(',')) {
    const [name, id] = part.split(/[=:]/).map((s) => s.trim())
    if (name === undefined || id === undefined) continue
    const fo = name.toLowerCase() as FoAuthorId
    if (FO_AUTHORS.includes(fo) && DISCORD_ID_RE.test(id)) out.set(id, fo)
  }
  return out
}

export interface EditorRosterEntry {
  playerId: number
  name: string
  gamertag: string
  /** Nicknames (news_player_aliases). */
  nicknames: string[]
  pressLevel: PressLevel
}

/** Thin interface over the db functions, so tests use a fake. */
export interface EditorStore {
  /** One editor run at a time over every service; `{ ran: false }` when another run holds it. */
  withRunLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>
  getEditorState(): Promise<EditorState>
  /** Writes only the given columns (cursor, known members, link proposals). */
  updateEditorState(patch: EditorStatePatch): Promise<void>
  /** Adds to the night's spend in SQL (a new night starts from 0); returns the night's total. */
  addNightSpend(night: string, usd: number): Promise<number>
  monthNewsSpendUsd(now: Date): Promise<number>
  /**
   * Writes the events a stored key does not have yet. A row the database refuses (a broken rule)
   * is not written: it is in `dropped` with the rule's name, and the others are written. A
   * database outage throws.
   */
  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{
    inserted: number
    existing: number
    dropped?: { dedupeKey: string; kind: string; why: string }[]
  }>
  /** Story facts not expired at `now`. */
  listOpenFacts(now: Date): Promise<MemoryEvent[]>
  /** Sets `expires_at = endAt` of a story fact (never later than an end it has). */
  closeFact(eventId: number, endAt: Date): Promise<boolean>
  /** A repeat of an open story fact: its new data and expiry (`applyAddedSource`). */
  addFactSource(
    eventId: number,
    data: Record<string, unknown>,
    expiresAt: Date | null,
    now: Date,
  ): Promise<boolean>
  /** The active title's club nights (games, each with its lineup) from `since` to `now`. */
  listNights(since: Date, now: Date): Promise<GameNight[]>
  listTitleMembers(): Promise<TitleMembers | null>
  linkedDiscordUsers(): Promise<{ playerId: number; discordUserId: string }[]>
  listPostedMessageIds(sinceDays: number): Promise<Set<string>>
  /** Writes the drafts (each passes `storyDraftRuleProblem`), returns the ids of those written. */
  insertDrafts(drafts: NewStoryDraft[]): Promise<number[]>
  listDrafts(args: ListDraftsArgs): Promise<StoryDraft[]>
  setDraftStatus(
    id: number,
    from: StoryDraft['status'][],
    to: StoryDraft['status'],
  ): Promise<boolean>
  countAutoPosted(night: string): Promise<number>
  loadPressLevels(ids: number[] | null): Promise<Map<number, PressLevel>>
  /** Team members with names, gamertags, nicknames and press levels. */
  roster(): Promise<EditorRosterEntry[]>
  /** Bot memory for one beat's writer (a Discord writer); null = none. */
  memoryFor(args: {
    reporter: ReporterId | null
    playerId: number | null
    facts: NewsFactsResponse['facts']
    forbiddenNames: string[]
    now: Date
  }): Promise<MemoryForWriter | null>
}

/** Process state kept between runs (not in the DB). */
export interface EditorRunState {
  /** The night the "members list refused" line was last logged (once a night). */
  roleWarnNight: string | null
  /** The batch that gave no usable answer last (its start), and how often in a row. */
  failedCursor?: string | null
  failedCount?: number
}

export function createEditorRunState(): EditorRunState {
  return { roleWarnNight: null, failedCursor: null, failedCount: 0 }
}

/** A batch with no usable answer this often in a row is skipped, so it cannot stop the editor. */
export const STORY_BATCH_TRIES = 3

export interface EditorDeps {
  mode: EditorMode
  now(): Date
  log(m: string): void
  /** Barlow's reads (GET, base https://discord.com/api/v10) and the bots' user ids. */
  read: Pick<ReadDeps, 'fetchJson' | 'botIds'>
  guildId: string
  channelId: string
  /** The Chel role (link proposals and `member_joined.data.chelRole`). */
  chelRoleId: string
  call: ModelCall
  /** `storyEditorModels`: each request names its model; absent = the call's own. */
  models?: { extract?: string | undefined; write?: string | undefined }
  record: Recorder
  monthlyLimitUsd: number
  /** The night fact sheet (`/internal/news/night/<night>`). */
  fetchFacts(night: string): Promise<NewsFactsResponse>
  store: EditorStore
  runState?: EditorRunState
  /** Longer front-office voices by id (else `FO_VOICE_LINES`). */
  foVoices?: Partial<Record<FoAuthorId, string>>
  /** The run's clock in ms (tests); default `Date.now`. */
  clock?: () => number
  /** No new model call starts this long after the run's start; default `STORY_TIME_BUDGET_MS`. */
  timeBudgetMs?: number
  /** One model call may take this long, then it counts as no answer; default `STORY_CALL_TIMEOUT_MS`. */
  callTimeoutMs?: number
}

export interface EditorRunOptions {
  origin: DraftOrigin
  /** `/gm cook`: the GM's steer for the beats. */
  direction: string | null
  maxBeats: number
}

export interface EditorResult {
  saved: number
  drafts: number[]
  spentUsd: number
  /**
   * Why the run stopped early: off, busy, night limit, month budget, time budget, read, model,
   * error; null = done.
   */
  stopped: string | null
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The spend guard refused a model call (`why`: night limit or night reserve). */
class SpendStop extends Error {
  readonly why: string
  constructor(why: string) {
    super(`story editor: ${why}: no model call`)
    this.why = why
    this.name = 'SpendStop'
  }
}
const cut = (s: string, n: number): string => Array.from(s).slice(0, n).join('')

const EMPTY_MEMORY: MemoryForWriter = {
  cards: [],
  storylines: [],
  numbers: [],
  offeredStorylineIds: [],
  blocked: [],
  claimLineCount: 0,
  chars: 0,
}

/** Runs the editor once. Never throws. */
export async function runStoryEditor(
  deps: EditorDeps,
  opts: EditorRunOptions,
): Promise<EditorResult> {
  const result: EditorResult = { saved: 0, drafts: [], spentUsd: 0, stopped: null }
  if (deps.mode === 'off') return { ...result, stopped: 'off' }
  try {
    const locked = await deps.store.withRunLock(() => runLocked(deps, opts, result))
    if (!locked.ran) {
      deps.log('[story] another editor run is busy; this one does nothing')
      return { ...result, stopped: 'busy' }
    }
  } catch (err: unknown) {
    // the cause only: a database error's code, constraint and message, never its SQL or values
    deps.log(`[story] run failed: ${describeError(err)}`)
    result.stopped = 'error'
  }
  return result
}

function factStatus(e: MemoryEvent): FactStatus | null {
  const s = e.data['status']
  return typeof s === 'string' && (FACT_STATUSES as readonly string[]).includes(s)
    ? (s as FactStatus)
    : null
}

function isForbidden(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status
  return status === 403 || /\bHTTP 403\b/.test(msg(err))
}

interface GuildMember {
  discordUserId: string
  names: string[]
  roles: string[]
}

function guildMembersOf(page: unknown): GuildMember[] {
  if (!Array.isArray(page)) return []
  return page.flatMap((m): GuildMember[] => {
    const o = m as Record<string, unknown> | null
    const user = o?.['user'] as Record<string, unknown> | undefined
    const id = user?.['id']
    if (user === undefined || typeof id !== 'string' || user['bot'] === true) return []
    const names = [user['username'], user['global_name'], o?.['nick']].filter(
      (n): n is string => typeof n === 'string' && n.trim() !== '',
    )
    const roles = Array.isArray(o?.['roles'])
      ? (o['roles'] as unknown[]).filter((r): r is string => typeof r === 'string')
      : []
    return [{ discordUserId: id, names, roles }]
  })
}

async function runLocked(
  deps: EditorDeps,
  opts: EditorRunOptions,
  result: EditorResult,
): Promise<void> {
  const { store, log } = deps
  const mode = deps.mode === 'on' ? 'on' : 'log'
  const now = deps.now()
  const night = nightKey(now)
  const cook = opts.origin === 'cook'

  const clock = deps.clock ?? Date.now
  const startedAt = clock()
  const budgetMs = deps.timeBudgetMs ?? STORY_TIME_BUDGET_MS
  const timeoutMs = deps.callTimeoutMs ?? STORY_CALL_TIMEOUT_MS
  const timeUp = (): boolean => clock() - startedAt >= budgetMs

  const state = await store.getEditorState()

  // Drafts of an ended night expire (their buttons then say "expired"), on every run.
  for (const d of await store.listDrafts({ statuses: ['waiting', 'queued'] })) {
    if (draftExpired(d, now)) await store.setDraftStatus(d.id, [d.status], 'expired')
  }
  const [levels, roster, linked, monthSpend] = await Promise.all([
    store.loadPressLevels(null),
    store.roster(),
    store.linkedDiscordUsers(),
    store.monthNewsSpendUsd(now),
  ])
  const isOut = (ids: readonly number[]): boolean => ids.some((id) => levels.get(id) === 'out')
  const names = new Map(roster.map((r) => [r.playerId, r.name] as const))

  // ── Spend ──────────────────────────────────────────────────────────────────
  let nightSpend = state.nightKey === night ? state.nightSpendUsd : 0
  let limitLogged = false
  let timeLogged = false
  /** null = money and time left; else why the editor may not call the model now. */
  const moneyStop = (): string | null => {
    if (timeUp()) {
      if (!timeLogged) log('[story] time budget reached')
      timeLogged = true
      return 'time budget'
    }
    if (nightSpend >= STORY_NIGHT_LIMIT_USD) {
      if (!limitLogged) log('[story] night limit reached')
      limitLogged = true
      return 'night limit'
    }
    if (!extrasBudgetLeft(monthSpend + result.spentUsd, deps.monthlyLimitUsd)) {
      if (!limitLogged) log('[story] the monthly news budget is spent; no model call')
      limitLogged = true
      return 'month budget'
    }
    return null
  }
  // The spend counts first: a failed usage row must not hide it from the night limit.
  const record: Recorder = async (purpose, model, usage) => {
    const usd = costUsd(model, usage)
    result.spentUsd += usd
    nightSpend += usd
    try {
      nightSpend = await store.addNightSpend(night, usd)
    } catch (err: unknown) {
      log(`[story] night spend not stored (${describeError(err)})`)
    }
    await deps.record(purpose, model, usage)
  }
  // A timed-out call may still run and be billed: it counts at its highest possible cost, so the
  // night total is never too low. (No usage row: its real usage is not known.)
  const chargeTimeout = async (req: Parameters<ModelCall>[0]): Promise<void> => {
    const usd = callCeilingUsd(req)
    result.spentUsd += usd
    nightSpend += usd
    try {
      nightSpend = await store.addNightSpend(night, usd)
    } catch (err: unknown) {
      log(`[story] night spend not stored (${describeError(err)})`)
    }
    log(`[story] the timed-out call counts as $${usd.toFixed(4)} (its highest possible cost)`)
  }
  // The spend guard: no call starts when the night spend plus its highest possible cost could
  // pass `cap` (the night limit; for a beat text, the limit less the write reserve). A refused
  // call throws `SpendStop`; `refusals` tells the caller the run must stop.
  let refusals = 0
  let refusedWhy: string | null = null
  const call = async (req: Parameters<ModelCall>[0], cap: number) => {
    if (timeUp()) throw new Error('story editor: time budget reached')
    const worst = callCeilingUsd(req)
    if (nightSpend + worst > cap + 1e-9) {
      const why = cap < STORY_NIGHT_LIMIT_USD ? 'night reserve' : 'night limit'
      if (refusals === 0) {
        log(
          `[story] ${why}: the next call could cost up to $${worst.toFixed(4)} and the night spend is $${nightSpend.toFixed(4)}; no call`,
        )
      }
      refusals++
      refusedWhy = why
      throw new SpendStop(why)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let timedOut = false
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        log(`[story] a model call timed out after ${String(Math.round(timeoutMs / 1000))} s`)
        reject(new Error('story editor: model call timed out'))
      }, timeoutMs)
    })
    try {
      return await Promise.race([deps.call(req), timeout])
    } catch (err: unknown) {
      if (timedOut) await chargeTimeout(req)
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
  const withModel =
    (model: string | undefined, kind: 'extract' | 'text'): ModelCall =>
    (req) => {
      const review = kind === 'text' && req.purpose === 'review'
      const maxTokens =
        kind === 'extract'
          ? STORY_MAX_TOKENS.extract
          : review
            ? STORY_MAX_TOKENS.review
            : STORY_MAX_TOKENS.write
      // a beat text starts only inside the write reserve; its review may use the rest
      const cap =
        kind === 'text' && !review
          ? STORY_NIGHT_LIMIT_USD - STORY_WRITE_RESERVE_USD
          : STORY_NIGHT_LIMIT_USD
      return call({ ...req, ...(model === undefined ? {} : { model }), maxTokens }, cap)
    }
  const extractCall = withModel(deps.models?.extract, 'extract')
  const writeCall = withModel(deps.models?.write, 'text')
  /** Every event this run knows by key (open facts, new items, conflicts, new members). */
  const runEvents = new Map<string, MemoryEventDraft>()
  const know = (es: readonly MemoryEventDraft[]): void => {
    for (const e of es) runEvents.set(e.dedupeKey, e)
  }
  /**
   * Saves events; returns those not refused. A refused row (a broken database rule) is logged by
   * its kind and the rule's name, never its text; the run goes on. An outage throws.
   */
  const saveEvents = async (list: MemoryEventDraft[]): Promise<MemoryEventDraft[]> => {
    if (list.length === 0) return []
    const res = await store.insertMemoryEvents(list)
    result.saved += res.inserted
    const refused = new Set<string>()
    for (const d of res.dropped ?? []) {
      refused.add(d.dedupeKey)
      log(`[story] item not saved (${d.kind}): ${d.why}`)
    }
    return list.filter((e) => !refused.has(e.dedupeKey))
  }

  // ── Open facts: lifts, conflicts, ends ─────────────────────────────────────
  const firstOpen = await store.listOpenFacts(now)
  const oldest = firstOpen.reduce(
    (min, f) => Math.min(min, f.occurredAt.getTime()),
    now.getTime() - NIGHTS_BACK_DAYS * DAY_MS,
  )
  const nights = await store.listNights(new Date(oldest - DAY_MS), now)
  const conflicts: MemoryEventDraft[] = []

  /** Closes lifted and ended facts; returns the facts still open. New conflicts are saved. */
  const maintain = async (facts: MemoryEvent[]): Promise<MemoryEvent[]> => {
    const byId = new Map(facts.map((f) => [f.id, { ...f }] as const))
    const sorted = [...byId.values()].sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
    )
    const lifted = new Set<number>()
    for (const g of sorted) {
      const status = factStatus(g)
      if (status === null) continue
      const older = sorted.filter((f) => f.occurredAt.getTime() < g.occurredAt.getTime())
      for (const id of factsLiftedBy({ status, subjectPlayerIds: g.subjectPlayerIds }, older)) {
        const f = byId.get(id)
        if (f === undefined || lifted.has(id)) continue
        lifted.add(id)
        if (f.expiresAt === null || f.expiresAt.getTime() > g.occurredAt.getTime()) {
          byId.set(id, { ...f, expiresAt: g.occurredAt })
        }
        await store.closeFact(id, g.occurredAt)
      }
    }
    // a lifted fact still counts the games before its lift
    const found = detectFactConflicts([...byId.values()], nights, now).filter(
      (c) => !isOut(c.subjectPlayerIds) && !conflicts.some((x) => x.dedupeKey === c.dedupeKey),
    )
    conflicts.push(...(await saveEvents(found)))
    const open: MemoryEvent[] = []
    for (const f of byId.values()) {
      if (lifted.has(f.id)) continue
      const r = factEndsAt(f, nights, now)
      if (r.ended && r.endedAt !== null) {
        await store.closeFact(f.id, r.endedAt)
        continue
      }
      open.push(f)
    }
    return open
  }
  let open = await maintain(firstOpen)
  know(open)

  // ── New members and link proposals ─────────────────────────────────────────
  const joined: MemoryEventDraft[] = []
  const title = await store.listTitleMembers()
  if (title !== null) {
    const chel = await chelMembers(deps, night)
    const playerByDiscord = new Map(linked.map((l) => [l.discordUserId, l.playerId] as const))
    let chelRole: Map<number, boolean> | null = null
    if (chel !== null) {
      chelRole = new Map()
      for (const l of linked) chelRole.set(l.playerId, false)
      for (const m of chel) {
        const p = playerByDiscord.get(m.discordUserId)
        if (p !== undefined && m.roles.includes(deps.chelRoleId)) chelRole.set(p, true)
      }
    }
    const current = title.members.map((m) => m.playerId)
    const memberNames = new Map(title.members.map((m) => [m.playerId, m.name] as const))
    const found = detectNewMembers(state.knownMemberIds, current, now, memberNames, {
      titleSlug: title.titleSlug,
      gameTitleId: title.gameTitleId,
      chelRole,
    }).filter((d) => !isOut(d.subjectPlayerIds))
    const saved = await saveEvents(found)
    joined.push(...saved)
    know(saved)
    const known = [...new Set([...state.knownMemberIds, ...current])]

    // proposals: a Chel-role member whose name is the gamertag of an unlinked member
    const linkedPlayers = new Set(linked.map((l) => l.playerId))
    const linkedIds = new Set(linked.map((l) => l.discordUserId))
    const kept = state.linkProposals.filter(
      (p) =>
        !linkedPlayers.has(p.playerId) &&
        !linkedIds.has(p.discordUserId) &&
        levels.get(p.playerId) !== 'out',
    )
    let proposals: LinkProposal[] = kept
    if (chel !== null) {
      const unlinked = title.members
        .filter((m) => !linkedPlayers.has(m.playerId) && levels.get(m.playerId) !== 'out')
        .map((m) => ({ playerId: m.playerId, gamertag: m.gamertag }))
      const withRole = chel
        .filter((m) => m.roles.includes(deps.chelRoleId))
        .map((m) => ({ discordUserId: m.discordUserId, names: m.names }))
      // one proposal per player and per Discord user: a waiting one is kept as it is
      const fresh = proposeDiscordLinks(unlinked, withRole, linkedIds, now).filter(
        (p) => !kept.some((k) => k.playerId === p.playerId || k.discordUserId === p.discordUserId),
      )
      proposals = [...kept, ...fresh]
      for (const p of fresh) log(`[story] link proposal: player ${String(p.playerId)}`)
    }
    await store.updateEditorState({ knownMemberIds: known, linkProposals: proposals })
  }

  // ── Read and understand ────────────────────────────────────────────────────
  const stop = moneyStop()
  if (stop !== null) {
    result.stopped = stop
    return
  }
  const ownMessageIds = await store.listPostedMessageIds(STORY_OWN_POST_DAYS)
  // the texts of posted drafts (and failed ones: a send with an unknown outcome may have posted),
  // so an own post whose message id was not saved is still own
  const ownSince = now.getTime() - STORY_OWN_POST_DAYS * DAY_MS
  const ownTexts = new Set(
    (await store.listDrafts({ statuses: ['posted', 'failed'] }))
      .filter((d) => d.createdAt.getTime() >= ownSince)
      .map((d) => ownTextKey(d.body)),
  )
  const readDeps: ReadDeps = {
    fetchJson: deps.read.fetchJson,
    botIds: deps.read.botIds,
    memberByDiscordId: new Map(linked.map((l) => [l.discordUserId, l.playerId] as const)),
    ownMessageIds,
    ownTexts,
  }
  let read: { messages: ChelMessage[]; lastId: string | null }
  try {
    read = await readChelSince(readDeps, deps.channelId, state.cursorMessageId, STORY_READ_MAX)
  } catch (err: unknown) {
    log(`[story] #chel read failed; the cursor stays (${cut(msg(err), 120)})`)
    result.stopped = 'read'
    read = { messages: [], lastId: state.cursorMessageId }
  }
  // A cook with nothing new reads the last messages again as context (the items dedupe); the
  // cursor does not move for them.
  let saveCursor = true
  if (cook && read.messages.length === 0 && result.stopped === null) {
    read = await readChelSince(readDeps, deps.channelId, null, EXTRACT_BATCH_MAX)
    saveCursor = false
  }

  const extractRoster = roster.map((r) => ({
    playerId: r.playerId,
    name: r.name,
    nicknames: [...new Set([r.gamertag, ...r.nicknames])],
    pressLevel: r.pressLevel,
  }))
  const knownPlayerIds = new Set<number>([
    ...roster.map((r) => r.playerId),
    ...(title?.members.map((m) => m.playerId) ?? []),
  ])

  // the night sheet: tonight's, else the last club night's (a night without games has none)
  let sheet: NewsFactsResponse | null | undefined
  const loadSheet = async (): Promise<NewsFactsResponse | null> => {
    if (sheet !== undefined) return sheet
    const tries = [night, ...nights.map((n) => n.night).reverse()].filter(
      (n, i, all) => all.indexOf(n) === i,
    )
    for (const key of tries.slice(0, 2)) {
      try {
        sheet = await deps.fetchFacts(key)
        return sheet
      } catch {
        // try the next night
      }
    }
    sheet = null
    return null
  }

  const allMessages = new Map<string, ChelMessage>()
  const beats: { beat: EditorBeat; sources: ChelMessage[] }[] = []
  const batches = chelBatches(read.messages)
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!
    for (const m of batch) allMessages.set(m.id, m)
    const cursorAfter = b === batches.length - 1 ? read.lastId : batch.at(-1)!.id
    // only own posts (or posts of "Leave me out" players): nothing to read, no model call
    if (!batch.some((m) => !m.own && !(m.playerId !== null && levels.get(m.playerId) === 'out'))) {
      if (saveCursor) await store.updateEditorState({ cursorMessageId: cursorAfter })
      continue
    }
    const why = moneyStop()
    if (why !== null) {
      result.stopped = why
      break
    }
    const facts = await loadSheet()
    const ctx: ExtractContext = {
      messages: batch,
      openFacts: open,
      roster: extractRoster,
      cast: [...CAST],
      recentNights:
        facts?.facts.recentNights.map(
          (n) =>
            `${n.night}: ${String(n.wins)}-${String(n.losses)}-${String(n.otl)}, goals ${String(n.goalsFor)}-${String(n.goalsAgainst)}`,
        ) ?? nights.slice(-3).map((n) => `${n.night}: ${String(n.games.length)} club game(s)`),
      events: [...conflicts, ...joined],
      direction: opts.direction,
      maxBeats: Math.max(0, opts.maxBeats - beats.length),
    }
    // An API or database error is not the batch's fault: it never counts toward a skip.
    let outage = false
    const res = await extractStory(
      async (req) => {
        try {
          return await extractCall(req)
        } catch (err: unknown) {
          if (
            err instanceof NewsRetryableError ||
            err instanceof NewsStopError ||
            err instanceof SpendStop
          ) {
            outage = true
          }
          throw err
        }
      },
      ctx,
      async (purpose, model, usage) => {
        try {
          await record(purpose, model, usage)
        } catch (err: unknown) {
          outage = true
          throw err
        }
      },
    )
    const st = deps.runState
    // the spend guard refused the read: the batch waits, never counted as a bad answer
    if (res === null && refusedWhy !== null) {
      result.stopped = refusedWhy
      break
    }
    if (res === null) {
      const start = batch[0]!.id
      let failed = 0
      if (st !== undefined && saveCursor && !outage) {
        failed = st.failedCursor === start ? (st.failedCount ?? 0) + 1 : 1
        st.failedCursor = start
        st.failedCount = failed
      }
      if (failed >= STORY_BATCH_TRIES) {
        await store.updateEditorState({ cursorMessageId: cursorAfter })
        st!.failedCursor = null
        st!.failedCount = 0
        log(`[story] batch skipped: no usable answer ${String(failed)} times`)
        continue
      }
      log('[story] the model answer was not usable; the cursor stays before this batch')
      result.stopped = 'model'
      break
    }
    if (st !== undefined) {
      st.failedCursor = null
      st.failedCount = 0
    }
    const acceptCtx: AcceptContext = {
      now,
      guildId: deps.guildId,
      channelId: deps.channelId,
      messages: new Map(batch.map((m) => [m.id, m] as const)),
      pressLevels: levels,
      knownPlayerIds,
      openFacts: open,
    }
    const gate = acceptEditorItems(res.items, acceptCtx)
    for (const d of gate.dropped) log(`[story] item ${String(d.index)} dropped: ${d.why}`)
    // only stored items anchor a beat
    const accepted = { ...gate, drafts: await saveEvents(gate.drafts) }
    know(accepted.drafts)
    for (const a of accepted.addSources) {
      const fact = open.find((f) => f.id === a.eventId)
      const m = acceptCtx.messages.get(a.source)
      if (fact === undefined || m === undefined) continue
      const next = applyAddedSource(fact, a.source, m.at)
      await store.addFactSource(fact.id, next.data, next.expiresAt, now)
    }

    // the cursor, only after the items are stored (a failure here stops the run before any draft)
    if (saveCursor) await store.updateEditorState({ cursorMessageId: cursorAfter })

    open = await maintain(await store.listOpenFacts(now))
    know(open)
    know(conflicts)
    for (const [i, raw] of res.beats.entries()) {
      const r = resolveBeat(raw, `beat:${String(b)}:${String(i)}`, accepted, open, acceptCtx)
      if ('skip' in r) {
        log(`[story] beat dropped: ${r.skip}`)
        continue
      }
      // a new member gets the welcome pair (Ray and a wire); a beat of its own would be a third post
      if (r.beat.aboutKey !== null && joined.some((j) => j.dedupeKey === r.beat.aboutKey)) {
        log('[story] beat dropped: the welcome covers the new member')
        continue
      }
      const sources = [raw.replyTo, factSourceOf(r.beat.aboutKey, open, accepted.drafts)]
        .filter((id): id is string => id !== null)
        .flatMap((id) => {
          const m = allMessages.get(id)
          return m === undefined ? [] : [m]
        })
      beats.push({ beat: r.beat, sources: [...new Map(sources.map((m) => [m.id, m])).values()] })
    }
  }
  // nothing usable to read (system messages only): the cursor still moves
  if (
    batches.length === 0 &&
    saveCursor &&
    read.lastId !== state.cursorMessageId &&
    read.lastId !== null
  ) {
    await store.updateEditorState({ cursorMessageId: read.lastId })
  }

  // ── Plan, write, store the drafts ──────────────────────────────────────────
  if (beats.length === 0 && joined.length === 0) {
    finish(deps, result)
    return
  }
  const queued = await store.listDrafts({
    statuses: mode === 'log' ? ['queued', 'logged'] : ['queued'],
    night,
  })
  const pendingGroups = new Set(
    queued.filter((d) => d.origin === 'auto').map((d) => d.groupKey ?? `id:${String(d.id)}`),
  )
  const waitingDrafts = await store.listDrafts({ statuses: ['waiting'] })
  const planInput = {
    night,
    now,
    beats: beats.map((x) => x.beat),
    newMembers: joined,
    openFacts: open,
    autoPostedTonight: (await store.countAutoPosted(night)) + pendingGroups.size,
    waitingDrafts,
    mode,
    origin: opts.origin,
    conflicts,
  } as const
  const first = planEditorActions(planInput)
  const bodies = new Map<string, string>()
  const facts = first.insert.length === 0 ? null : await loadSheet()
  if (first.insert.length > 0 && facts === null) {
    log('[story] no fact sheet for tonight or the last club night; no draft is written')
  }
  if (facts !== null) {
    const outNames = [...outNamesOf(extractRoster), ...facts.forbiddenNames]
    // their digits ("fafafooey99") are masked before the number check, never allowed numbers
    const memberNames = [
      ...extractRoster.flatMap((r) => [r.name, ...r.nicknames]),
      ...(title?.members.flatMap((m) => [m.name, m.gamertag]) ?? []),
    ]
    const outIds = new Set(
      extractRoster.filter((r) => r.pressLevel === 'out').map((r) => r.playerId),
    )
    for (const [id, level] of levels) if (level === 'out') outIds.add(id)
    // the members a post may name: the press roster and the EA members, never a left-out one
    const rosterNames = [
      ...new Set([
        ...extractRoster.filter((r) => !outIds.has(r.playerId)).map((r) => r.name),
        ...(title?.members.filter((m) => !outIds.has(m.playerId)).map((m) => m.name) ?? []),
      ]),
    ]
    let reserveLogged = false
    for (const d of first.insert) {
      const why = moneyStop()
      if (why !== null) {
        result.stopped = why
        break
      }
      if (nightSpend >= STORY_NIGHT_LIMIT_USD - STORY_WRITE_RESERVE_USD) {
        if (!reserveLogged) {
          log(
            '[story] the night spend is within the write reserve of the limit; no beat text (the rest is kept for reading)',
          )
        }
        reserveLogged = true
        result.stopped = 'night reserve'
        break
      }
      const planned = beats.find((x) => x.beat.ref === d.ref)
      const beat: Beat = {
        author: d.author,
        size: planned?.beat.size ?? 'small',
        aboutKey: planned?.beat.aboutKey ?? null,
        aboutSource: null,
        replyTo: d.replyToMessageId,
        factToSave: null,
        why: planned === undefined ? welcomeWhy(d, joined) : d.why,
      }
      const sources = planned?.sources ?? []
      const replyMsg = d.replyToMessageId === null ? undefined : allMessages.get(d.replyToMessageId)
      // the slim context: the story facts the beat is about and the sheet of its subjects only
      const welcomed = planned === undefined ? welcomePlayer(d.ref) : null
      const about =
        planned?.beat.aboutKey == null
          ? joined.find((j) => welcomed !== null && j.subjectPlayerIds[0] === welcomed)
          : runEvents.get(planned.beat.aboutKey)
      const toSave = planned?.beat.factToSave ?? null
      const storyLines = [
        ...(about === undefined ? [] : [about.summary]),
        ...(toSave === null
          ? []
          : [`This post announces it (the front office decides it now): ${toSave.summary}`]),
      ]
      const subjects = [
        ...(about?.subjectPlayerIds ?? []),
        ...(toSave?.subjectPlayerIds ?? []),
        ...(welcomed === null ? [] : [welcomed]),
        ...(replyMsg?.playerId == null ? [] : [replyMsg.playerId]),
      ].filter((id) => !outIds.has(id))
      const slim = beatSheet(facts.facts, subjects)
      let memory: MemoryForWriter | null = null
      try {
        memory = await store.memoryFor({
          reporter: d.author.kind === 'reporter' ? d.author.id : null,
          playerId: replyMsg?.playerId ?? null,
          facts: facts.facts,
          forbiddenNames: facts.forbiddenNames,
          now,
        })
      } catch (err: unknown) {
        log(`[story] memory read failed; the beat is written without it (${describeError(err)})`)
      }
      let failed = ''
      const refusedBefore = refusals
      const text = await writeBeatText(
        writeCall,
        beat,
        {
          voice:
            d.author.kind === 'reporter'
              ? reporterVoice(REPORTERS[d.author.id])
              : (deps.foVoices?.[d.author.id] ?? FO_VOICE_LINES[d.author.id]),
          memory: memory ?? EMPTY_MEMORY,
          chatQuotes: sources.filter((m) => m.authorKind === 'member').map((m) => m.text),
          allowedNumbers: [...allowedNumbers(slim)],
          maxChars:
            d.replyToMessageId !== null
              ? BEAT_MAX_CHARS.reply
              : d.author.kind === 'fo'
                ? BEAT_MAX_CHARS.ray
                : BEAT_MAX_CHARS.wire,
          facts: slim,
          sourceLines: sources.map((m) => `${authorLabel(m, names)}: ${m.text}`),
          storyLines,
          authorFullName:
            d.author.kind === 'reporter' ? REPORTERS[d.author.id].name : FO_FULL_NAMES[d.author.id],
          castNames: FO_AUTHORS.map((id) => FO_FULL_NAMES[id]),
          rosterNames,
          outNames,
          memberNames,
          onFail: (reason) => {
            failed = reason
          },
        },
        record,
      )
      if (text === null && refusals > refusedBefore) {
        result.stopped = refusedWhy
        break
      }
      if (text === null) {
        log(
          `[story] no usable text for a ${d.author.id} draft; no draft${failed === '' ? '' : ` (${cut(oneLine(failed), 240)})`}`,
        )
      } else bodies.set(d.ref, text)
    }
  }

  // the final plan: only beats with a text, and welcomes with both texts
  const plan = planEditorActions({
    ...planInput,
    beats: planInput.beats.filter((b) => bodies.has(b.ref)),
    newMembers: joined.filter((m) => {
      const p = m.subjectPlayerIds[0]
      return (
        p !== undefined && bodies.has(welcomeRef(p, 'ray')) && bodies.has(welcomeRef(p, 'wire'))
      )
    }),
    bodies,
  })
  for (const s of plan.skipped) log(`[story] beat skipped: ${s.why}`)
  // a draft that breaks a database rule is dropped here, so it never fails the insert
  const rows = plan.insert.flatMap(({ ref: _ref, ...row }) => {
    const problem = storyDraftRuleProblem(row)
    if (problem === null) return [row]
    log(`[story] draft not saved (${row.author.id}): ${problem}`)
    return []
  })
  if (rows.length > 0) {
    result.drafts = await store.insertDrafts(rows)
    if (mode === 'log') {
      for (const d of rows) {
        log(
          `[story] log mode: would post as ${d.author.id} (${d.status === 'logged' ? d.origin : d.status}): ${d.body}`,
        )
      }
    }
  }
  // the planner's expiries on every path (a fourth waiting draft replaces the oldest)
  for (const id of plan.expire) await store.setDraftStatus(id, ['waiting'], 'expired')
  finish(deps, result)
}

function finish(deps: EditorDeps, result: EditorResult): void {
  if (result.saved > 0 || result.drafts.length > 0) {
    deps.log(
      `[story] run: ${String(result.saved)} item(s) saved, ${String(result.drafts.length)} draft(s), $${result.spentUsd.toFixed(4)}`,
    )
  }
}

/** The guild members (Barlow's token), or null when Discord refuses (no Server Members Intent). */
async function chelMembers(deps: EditorDeps, night: string): Promise<GuildMember[] | null> {
  try {
    return guildMembersOf(
      await deps.read.fetchJson(
        `/guilds/${deps.guildId}/members?limit=${String(GUILD_MEMBERS_LIMIT)}`,
      ),
    )
  } catch (err: unknown) {
    const st = deps.runState
    if (st === undefined || st.roleWarnNight !== night) {
      if (st !== undefined) st.roleWarnNight = night
      deps.log(
        isForbidden(err)
          ? '[story] the guild members list was refused (403): turn on Server Members Intent for Barlow; no Chel roles, no link proposals'
          : `[story] the guild members list failed; no Chel roles, no link proposals (${cut(msg(err), 80)})`,
      )
    }
    return null
  }
}

function authorLabel(m: ChelMessage, names: ReadonlyMap<number, string>): string {
  if (m.authorKind === 'member' && m.playerId !== null) return names.get(m.playerId) ?? 'a member'
  if (m.authorKind === 'reporter' && m.reporter !== null) return REPORTERS[m.reporter].name
  if (m.authorKind === 'fo' && m.fo !== null) {
    const id = m.fo.toLowerCase() as FoAuthorId
    return FO_FULL_NAMES[id] ?? m.fo
  }
  return 'someone'
}

/** The source message of the fact a beat is about (an open fact, or a fact new in this batch). */
function factSourceOf(
  key: string | null,
  open: readonly MemoryEvent[],
  fresh: readonly MemoryEventDraft[],
): string | null {
  if (key === null) return null
  const e = open.find((f) => f.dedupeKey === key) ?? fresh.find((f) => f.dedupeKey === key)
  const s = e?.data['source']
  return typeof s === 'string' ? s : null
}

/** The player of a welcome draft's ref (`welcome:<id>:...`), else null. */
function welcomePlayer(ref: string): number | null {
  const id = Number(/^welcome:(\d+):/.exec(ref)?.[1])
  return Number.isInteger(id) && id > 0 ? id : null
}

function welcomeWhy(
  d: { ref: string; author: NewStoryDraft['author'] },
  joined: readonly MemoryEventDraft[],
): string {
  const playerId = welcomePlayer(d.ref)
  const m = joined.find((j) => j.subjectPlayerIds[0] === playerId)
  const raw = m?.data['name']
  const name = typeof raw === 'string' ? raw : 'a new player'
  return d.author.kind === 'fo'
    ? `Welcome ${name}: new on the club's EA roster. One short welcome line in the club's story; no contract terms.`
    : `${name} joined the club. A short wire welcome.`
}

/**
 * One beat from the model, ready to plan, or why it is dropped. The anchor: `aboutKey`, else the
 * key of the item of this answer whose source is `aboutSource` (a new fact, or the open fact a
 * repeat added to). A fact to save is a front-office post only and must pass the item gate.
 */
function resolveBeat(
  raw: Beat,
  ref: string,
  accepted: ReturnType<typeof acceptEditorItems>,
  open: readonly MemoryEvent[],
  ctx: AcceptContext,
): { beat: EditorBeat } | { skip: string } {
  let aboutKey = raw.aboutKey
  if (aboutKey === null && raw.aboutSource !== null) {
    const src = raw.aboutSource
    aboutKey =
      accepted.drafts.find(
        (d) => (d.kind === 'story_fact' || d.kind === 'claim') && d.data['source'] === src,
      )?.dedupeKey ??
      open.find((f) => accepted.addSources.some((a) => a.eventId === f.id && a.source === src))
        ?.dedupeKey ??
      // a message read again (a cook, or a run after a failed cursor write): its fact is open
      open.find((f) => {
        const known = f.data['sources']
        return f.data['source'] === src || (Array.isArray(known) && known.includes(src))
      })?.dedupeKey ??
      null
  }
  let factToSave: MemoryEventDraft | null = null
  if (raw.factToSave !== null) {
    if (raw.author.kind !== 'fo') return { skip: 'a consequence is a front-office post' }
    const src = ctx.messages.get(raw.factToSave.source)
    if (src === undefined) return { skip: 'its fact has an unknown source message' }
    // the fact is the front-office post the draft becomes: the gate reads it as one
    const asPost: ChelMessage = {
      ...src,
      authorKind: 'fo',
      fo: raw.author.id,
      playerId: null,
      reporter: null,
      own: false,
    }
    const g = acceptEditorItems([raw.factToSave], {
      ...ctx,
      messages: new Map([[asPost.id, asPost]]),
      openFacts: [...open],
    })
    const d = g.drafts[0]
    if (d === undefined || d.kind !== 'story_fact') {
      const why =
        g.dropped[0]?.why ?? (g.addSources.length > 0 ? 'the fact is already open' : 'not a fact')
      return { skip: `its fact was dropped (${why})` }
    }
    factToSave = d
  }
  return {
    beat: {
      ref,
      author: raw.author,
      size: raw.size,
      aboutKey,
      replyTo: raw.replyTo,
      factToSave,
      why: raw.why,
    },
  }
}
