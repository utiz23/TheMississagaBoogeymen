import {
  FO_LIMITS,
  goodwillOf,
  sheetHash,
  sheetOf,
  standingOffer,
  validateSheet,
  type DeadlineCandidate,
  type DealTerms,
  type FoClubSeason,
  type FoContract,
  type FoPressLevel,
  type FoStore,
  type NegotiationRow,
  type Snapshot,
} from '@eanhl/db/front-office'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import { formatUsd } from './checks.ts'
import type { FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import { plainMessage, runCapCheck, sheetLabels, type CapOutcome } from './sheet-post.ts'
import type { FoPassStep } from './service.ts'
import { rosterOf } from './turn.ts'
import { foTemplateLine } from './writer.ts'
import type { CapSheetView, FoWebClient } from './web.ts'

/**
 * The deadline default run (plan task F11, design 7.4, decision FO1).
 *
 * At the deadline (the club season's `ends_at` minus 24 hours, read from the database every time)
 * every EXPIRING human member who has no executed deal this season and no "do not sign" flag is
 * signed at the front office's standing offer: the higher of (a) Ray's last offer on the table and
 * (b) the standing deal (F with the good will shift, the fair term, inside the range). Sully signs
 * it for him (accepted by `sully_default`), which is the only accept without a user. Code makes
 * every number. The run makes NO model call: Sully's public line is a fixed template, and a
 * "Leave me out" player is signed with no line that names him. The ONE Barlow roundup is the
 * announcer's job (F12): it collects the executed `default` rows.
 *
 * ORDER OF A PASS. (1) Read the candidates. (2) Score the open goals (F10 `scoreOpenGoalsAt`) so
 * good will is final. (3) Plan: the standing offer per player, the range, and the cap, checked in
 * order of cap hit, highest first, each check seeing the deals planned before it. (4) For each
 * planned player: open a `default` row, make the code-made sheet, Sully's accept, the once-only
 * execution (`executeAgreedDeal`), then his line.
 *
 * ONCE PER SEASON, AND A RESTART IS SAFE. A player who has an executed deal drops out of the
 * candidate list (a hard filter of the query), the `default` row is unique per player per season,
 * `acceptDefault` refuses before the deadline and for any row that is not `default`, and
 * `executeAgreedDeal` writes one deal per talk. A restart in the middle finds the half-done row
 * (`open`, `offered` or `accepted`) and carries on from where it stopped. A player whose row is
 * `blocked`, `ended` or `frozen` is never signed again by the run; the admin page shows him.
 * Sully's line is said once, right after the execution that wrote the deal: if the process dies in
 * between, the deal is live and on the roundup, and the line is lost (never doubled).
 *
 * The run signs nothing outside the window `[deadline, ends_at)` and nothing at all in a trial
 * (`FO_MODE` is not exactly `live`): then it only logs what it would do.
 */

const HOUR = 3_600_000

// ── the dates ────────────────────────────────────────────────────────────────

/** The deadline: `ends_at` minus the lead; null when the season has no end date (no run). */
export function deadlineAt(season: Pick<FoClubSeason, 'endsAt'>): Date | null {
  if (season.endsAt === null) return null
  const end = Date.parse(season.endsAt)
  if (!Number.isFinite(end)) return null
  return new Date(end - FO_LIMITS.deadlineLeadHours * HOUR)
}

/** `Jan 12 at 5:00 PM` in America/Edmonton, for lines players read (the containers run UTC). */
export function edmontonFriendly(d: Date): string {
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Edmonton',
    month: 'short',
    day: 'numeric',
  }).format(d)
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Edmonton',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d)
  return `${date} at ${time}`
}

/** `2027-01-12 17:00` in America/Edmonton (the containers run UTC). */
export function edmontonStamp(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const p = (t: string): string => parts.find((x) => x.type === t)?.value ?? '??'
  return `${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}`
}

// ── the store the run needs ─────────────────────────────────────────────────

/** What the run reads and writes. The real store is `loadDeadlineDbStore`; tests pass a fake. */
export type FoDeadlineStore = Pick<
  FoStore,
  | 'getSettings'
  | 'getClubSeason'
  | 'listDeadlineCandidates'
  | 'listNoSignPlayerIds'
  | 'listGoalsFor'
  | 'getCoachWord'
  | 'getPlayer'
  | 'findLiveNegotiation'
  | 'openNegotiation'
  | 'updateNegotiation'
  | 'setSheet'
  | 'acceptDefault'
  | 'executeAgreedDeal'
  | 'audit'
>

// ── the plan (pure) ──────────────────────────────────────────────────────────

/** Why a player is not signed by the run. The preview prints these words, the admin page may too. */
export type SkipCode =
  | 'signed_this_season'
  | 'talk_reversed'
  | 'talk_overridden'
  | 'talk_accepted'
  | 'talk_frozen'
  | 'no_fair_deal'

export const SKIP_TEXT: Readonly<Record<SkipCode, string>> = {
  signed_this_season: 'a deal was signed for him this season (operator deal): not touched',
  talk_reversed: 'the operator undid a deal this season: not signed again',
  talk_overridden: 'the operator set a deal over his talk: not touched',
  talk_accepted: 'his talk is accepted and waits for execution: the talk finishes it',
  talk_frozen: 'his talk is frozen by the operator: resume it or sign him by hand',
  no_fair_deal: 'the valuation has no fair deal for him',
}

export type PlanStatus = 'sign' | 'blocked' | 'skip' | 'wait'

export interface PlanItem {
  playerId: number
  gamertag: string
  /** The site display name: what Sully's line says. */
  name: string
  pressLevel: FoPressLevel
  /** "Leave me out": signed with no public line. */
  silent: boolean
  contract: FoContract
  status: PlanStatus
  /** Set when `status` is `skip`. */
  skip: SkipCode | null
  /** Set when `status` is `blocked` or `wait`: a plain reason. */
  reason: string | null
  /** The deal that would be signed (`sign`), or that failed the cap (`blocked`). */
  terms: DealTerms | null
  /** `table_offer`: Ray's last offer is the standing offer; `standing_deal`: F with the shift. */
  why: 'table_offer' | 'standing_deal' | null
  /** Ray's last offer on the table, if he had one. */
  tableOffer: DealTerms | null
  /** The standing deal alone (without the table offer). */
  standing: DealTerms | null
  goodwill: number
  coach: -1 | 0 | 1
  cap: CapOutcome | null
  snapshot: Snapshot | null
  /** Open goals that the run scores first (preview only: they may still move good will). */
  openGoals: number
  /** The state of his `talks` row, if any. */
  talkState: NegotiationRow['state'] | null
}

/** What the plan needs about one candidate, read before. `snapshot` is null when the read failed. */
export interface PlanFacts {
  snapshot: Snapshot | null
  /** True when the web route said he has no fair deal (a 404). */
  noFair?: boolean
  goodwill: number
  coach: -1 | 0 | 1
  openGoals: number
}

export interface PlanInput {
  candidates: readonly DeadlineCandidate[]
  facts: ReadonlyMap<number, PlanFacts>
  cap: CapSheetView
}

export interface DeadlinePlan {
  /** Players to sign or blocked by the cap, in the order they are checked (cap hit, highest first). */
  items: PlanItem[]
}

const sameTerms = (a: DealTerms, b: DealTerms): boolean =>
  a.contractType === b.contractType && a.capHit === b.capHit && a.seasons === b.seasons

/** The F11 policy that the query leaves to the service (see `listDeadlineCandidates`). */
export function skipCodeOf(c: DeadlineCandidate): SkipCode | null {
  if (c.signedThisSeason) return 'signed_this_season'
  if (c.states.includes('reversed')) return 'talk_reversed'
  if (c.states.includes('overridden')) return 'talk_overridden'
  // Only his `talks` row counts here: a `default` row of this run is resumed, never skipped.
  // An `accepted` talks row is the player's own Accept. It is skipped, not executed here: the talk
  // poll pass (flow.ts `sweepAccepted`, live mode, after 60 seconds) finishes it with its own accepter.
  if (c.talk?.state === 'accepted') return 'talk_accepted'
  if (c.talk?.state === 'frozen') return 'talk_frozen'
  return null
}

/** The sheet's cap view after a deal is planned: his old deal replaced by the new one. */
function withDeal(cap: CapSheetView, playerId: number, terms: DealTerms): CapSheetView {
  const own = cap.deals.find((d) => d.playerId === playerId)
  const next = {
    ownerKey: own?.ownerKey ?? `p${String(playerId)}`,
    playerId,
    name: own?.name ?? '',
    isAi: false,
    contractType: terms.contractType,
    capHit: terms.capHit,
    lengthYears: terms.seasons,
    signedIndex: cap.currentIndex,
    yearsLeft: terms.seasons,
  }
  return {
    ...cap,
    deals: [...cap.deals.filter((d) => d.playerId !== playerId), next],
  }
}

/**
 * The plan, pure: no clock, no database, no network. Every candidate gets an item. The players
 * that can be signed come first, checked against the cap in order of cap hit (highest first, then
 * player id); a deal that fits is added to the working cap sheet, so the next check sees it.
 */
export function buildPlan(input: PlanInput): DeadlinePlan {
  const rows: PlanItem[] = []
  const eligible: PlanItem[] = []
  for (const c of input.candidates) {
    const f = input.facts.get(c.player.id)
    const base: PlanItem = {
      playerId: c.player.id,
      gamertag: c.player.gamertag,
      name: c.player.name,
      pressLevel: c.player.pressLevel,
      silent: c.player.pressLevel === 'out',
      contract: c.contract,
      status: 'skip',
      skip: null,
      reason: null,
      terms: null,
      why: null,
      tableOffer: c.lastOffer,
      standing: null,
      goodwill: f?.goodwill ?? 0,
      coach: f?.coach ?? 0,
      cap: null,
      snapshot: null,
      openGoals: f?.openGoals ?? 0,
      talkState: c.talk?.state ?? null,
    }
    const skip = skipCodeOf(c)
    if (skip !== null) {
      rows.push({ ...base, skip })
      continue
    }
    // The snapshot of his talk, if he had one (the offer on the table was made inside its range);
    // else a fresh fair deal from the web route.
    const snapshot = c.talk?.snapshot ?? f?.snapshot ?? null
    if (snapshot === null) {
      rows.push(
        f?.noFair === true
          ? { ...base, skip: 'no_fair_deal' }
          : {
              ...base,
              status: 'wait',
              reason: 'the fair deal could not be read; the run tries again on the next pass',
            },
      )
      continue
    }
    const standing = standingOffer(snapshot, base.goodwill, base.coach, null)
    const terms = standingOffer(snapshot, base.goodwill, base.coach, c.lastOffer)
    const fromTable =
      c.lastOffer !== null && terms.capHit >= standing.capHit && sameTerms(terms, c.lastOffer)
    const item: PlanItem = {
      ...base,
      status: 'sign',
      terms,
      standing,
      why: fromTable ? 'table_offer' : 'standing_deal',
      snapshot,
    }
    // The standing offer is a legal sheet by construction. A hole here is a bug: never sign it.
    const legal = validateSheet(terms, snapshot)
    if (!legal.ok) {
      rows.push({
        ...item,
        status: 'blocked',
        reason: `the sheet check refused it (${legal.code})`,
      })
      continue
    }
    // Never below what was on the table (review focus 6).
    if (c.lastOffer !== null && validateSheet(c.lastOffer, snapshot).ok) {
      if (terms.capHit < c.lastOffer.capHit) {
        rows.push({
          ...item,
          status: 'blocked',
          reason: 'the standing offer is below the table offer',
        })
        continue
      }
    }
    eligible.push(item)
  }

  eligible.sort(
    (a, b) => (b.terms?.capHit ?? 0) - (a.terms?.capHit ?? 0) || a.playerId - b.playerId,
  )
  let work = input.cap
  const checked: PlanItem[] = []
  for (const item of eligible) {
    const terms = item.terms
    if (terms === null) continue
    const out = runCapCheck(work, item.playerId, terms)
    if (out === null) {
      checked.push({
        ...item,
        status: 'blocked',
        reason: 'the cap check could not read the numbers',
      })
    } else if (!out.ok) {
      const when = out.seasonLabel ?? 'a later season'
      checked.push({
        ...item,
        status: 'blocked',
        cap: out,
        reason: `over the cap by ${formatUsd(out.over)} in ${when}`,
      })
    } else {
      checked.push({ ...item, cap: out })
      work = withDeal(work, item.playerId, terms)
    }
  }
  rows.sort((a, b) => a.playerId - b.playerId)
  return { items: [...checked, ...rows] }
}

// ── reading the plan's inputs ────────────────────────────────────────────────

export interface DeadlineReadDeps {
  store: Pick<FoDeadlineStore, 'listDeadlineCandidates' | 'listGoalsFor' | 'getCoachWord'>
  web: FoWebClient
  log: (m: string) => void
}

export type GatherResult =
  | { status: 'ok'; plan: DeadlinePlan; candidates: DeadlineCandidate[]; cap: CapSheetView }
  | { status: 'no_candidates' }
  | { status: 'unavailable'; why: string }

/**
 * Reads everything the plan needs and builds it. A failed cap sheet read is `unavailable` (never
 * "payroll 0"): nothing is signed on a guess. A failed fair deal read makes only that player
 * `wait`. `candidates` may be given when the caller has read them already.
 */
export async function planDeadline(
  deps: DeadlineReadDeps,
  season: FoClubSeason,
  now: Date,
  candidates?: DeadlineCandidate[],
): Promise<GatherResult> {
  const list = candidates ?? (await deps.store.listDeadlineCandidates(now))
  if (list.length === 0) return { status: 'no_candidates' }
  const capRead = await deps.web.capSheet()
  if (capRead.status !== 'ok')
    return { status: 'unavailable', why: 'the cap sheet could not be read' }

  const facts = new Map<number, PlanFacts>()
  for (const c of list) {
    if (skipCodeOf(c) !== null) continue
    const goals = await deps.store.listGoalsFor(c.player.id, season.id)
    const coach = await deps.store.getCoachWord(c.player.id)
    const f: PlanFacts = {
      snapshot: null,
      goodwill: goodwillOf(goals),
      coach,
      openGoals: goals.filter((g) => g.status === 'proposed' || g.status === 'active').length,
    }
    if (c.talk === null) {
      const fair = await deps.web.fairDeal(c.player.id)
      if (fair.status === 'ok') f.snapshot = fair.snapshot
      else if (fair.status === 'none') f.noFair = true
    }
    facts.set(c.player.id, f)
  }
  return {
    status: 'ok',
    plan: buildPlan({ candidates: list, facts, cap: capRead.sheet }),
    candidates: list,
    cap: capRead.sheet,
  }
}

// ── the run ──────────────────────────────────────────────────────────────────

export interface DeadlineDeps {
  store: FoDeadlineStore
  /** Sully posts through this (the channel lock of discord-ops applies). */
  ops: Pick<FoDiscordOps, 'send'>
  web: FoWebClient
  config: Pick<FoConfig, 'mode' | 'channelId'>
  log: (m: string) => void
  now: () => Date
  /** Scores the open goals first (F10 `scoreOpenGoalsAt`); returns how many it closed. */
  scoreGoals?: (now: Date) => Promise<number>
  sleep?: (ms: number) => Promise<void>
}

export type RunStatus =
  | 'off'
  | 'no_season'
  | 'not_due'
  | 'after_season'
  | 'trial'
  | 'nothing_to_do'
  | 'unavailable'
  | 'ran'

export interface RunResult {
  status: RunStatus
  signed: number
  alreadyDone: number
  blocked: number
  skipped: number
  waiting: number
  /** Players whose line was posted. */
  lines: number
  detail: string
}

const emptyResult = (status: RunStatus, detail = ''): RunResult => ({
  status,
  signed: 0,
  alreadyDone: 0,
  blocked: 0,
  skipped: 0,
  waiting: 0,
  lines: 0,
  detail,
})

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const LINE_TRIES = 3

/** Sully's public line for one signed player. Null when no line may be posted (a "Leave me out" player). */
export function sullyDeadlineLine(
  item: Pick<PlanItem, 'name' | 'pressLevel'>,
  terms: DealTerms,
  rosterNames: readonly string[],
): string | null {
  return foTemplateLine({
    speaker: 'sully',
    key: 'deadline',
    present: ['sully'],
    player: { name: item.name, pressLevel: item.pressLevel },
    deal: terms,
    rosterNames,
  })
}

type OneResult = 'executed' | 'already_done' | 'blocked' | 'skipped' | 'wait' | 'stop'

/**
 * A player the run has settled for good in this process (his row is blocked, ended or frozen): the
 * next pass does not open or log him again. A restart forgets it, which costs only a log line.
 */
const settledKey = (seasonId: number, playerId: number): string =>
  `${String(seasonId)}:${String(playerId)}`

/**
 * One run. Never throws. Writes nothing unless `deadline_on` is ON, the mode is `live` and now is in
 * `[deadline, ends_at)`. See the file header for the order and for why a repeat is safe.
 */
export async function runDeadline(
  deps: DeadlineDeps,
  now: Date,
  memo: { settled: Set<string> } = { settled: new Set() },
): Promise<RunResult> {
  const { store, log } = deps
  try {
    const settings = await store.getSettings()
    if (!settings.deadlineOn) return emptyResult('off')
    const season = await store.getClubSeason()
    if (season === null) return emptyResult('no_season', 'no club season')
    const deadline = deadlineAt(season)
    if (deadline === null) return emptyResult('no_season', 'the season has no end date')
    if (now.getTime() < deadline.getTime())
      return emptyResult('not_due', `deadline ${edmontonStamp(deadline)}`)
    if (season.endsAt !== null && now.getTime() >= Date.parse(season.endsAt))
      return emptyResult('after_season', 'the season has ended; sign by hand')

    const candidates = (await store.listDeadlineCandidates(now)).filter(
      (c) => !memo.settled.has(settledKey(season.id, c.player.id)),
    )
    if (candidates.length === 0) return emptyResult('nothing_to_do')

    if (deps.config.mode !== 'live') {
      return emptyResult(
        'trial',
        `trial: ${String(candidates.length)} candidate(s), nothing written`,
      )
    }

    // Good will must be final before any standing offer is made.
    if (deps.scoreGoals !== undefined) {
      try {
        const closed = await deps.scoreGoals(now)
        if (closed > 0) log(`[frontoffice] deadline: ${String(closed)} open goal(s) scored first`)
      } catch (err: unknown) {
        log(`[frontoffice] deadline: scoring open goals failed: ${reason(err)}`)
      }
    }

    const got = await planDeadline(deps, season, now, candidates)
    if (got.status === 'no_candidates') return emptyResult('nothing_to_do')
    if (got.status === 'unavailable') return emptyResult('unavailable', got.why)

    const result = emptyResult('ran')
    const names = rosterOf(got.cap).names
    for (const item of got.plan.items) {
      if (item.status === 'skip') {
        result.skipped++
        continue
      }
      if (item.status === 'wait') {
        result.waiting++
        continue
      }
      const one = await settleOne(deps, season, item, got.cap, names, memo)
      switch (one.outcome) {
        case 'executed':
          result.signed++
          if (one.line) result.lines++
          break
        case 'already_done':
          result.alreadyDone++
          break
        case 'blocked':
          result.blocked++
          break
        case 'wait':
          result.waiting++
          break
        case 'skipped':
          result.skipped++
          break
        case 'stop':
          result.detail = 'stopped: the database clock is before the deadline'
          return result
      }
    }
    return result
  } catch (err: unknown) {
    log(`[frontoffice] deadline run failed: ${reason(err)}`)
    return emptyResult('unavailable', reason(err))
  }
}

/** Opens (or resumes) the player's `default` row, signs it and posts the line. */
async function settleOne(
  deps: DeadlineDeps,
  season: FoClubSeason,
  item: PlanItem,
  cap: CapSheetView,
  rosterNames: readonly string[],
  memo: { settled: Set<string> },
): Promise<{ outcome: OneResult; line: boolean }> {
  const { store, log } = deps
  const key = settledKey(season.id, item.playerId)
  const tag = `[frontoffice] deadline: player ${String(item.playerId)}`
  const terms = item.terms
  const snapshot = item.snapshot
  if (terms === null || snapshot === null) return { outcome: 'skipped', line: false }

  const settle = (outcome: OneResult): { outcome: OneResult; line: boolean } => {
    if (outcome === 'blocked' || outcome === 'skipped') memo.settled.add(key)
    return { outcome, line: false }
  }

  // A plan that fails the cap is recorded as a blocked `default` row: nothing is signed, nothing is
  // announced, and the admin page shows the row.
  if (item.status === 'blocked') {
    const opened = await store.openNegotiation({
      playerId: item.playerId,
      clubSeasonId: season.id,
      origin: 'default',
      mode: 'self',
      baseContractId: item.contract.id,
      snapshot,
      threadId: null,
      patience: FO_LIMITS.patienceStart,
    })
    if (opened.ok) {
      await store.updateNegotiation(opened.row.id, {
        state: 'blocked',
        endedReason: `deadline: ${item.reason ?? 'blocked'}`.slice(0, 300),
      })
      await store.audit('fo_default_blocked', {
        target: `player ${String(item.playerId)}`,
        summary: `Deadline default for player ${String(item.playerId)} not signed: ${item.reason ?? 'blocked'}`,
      })
      log(`${tag}: not signed (${item.reason ?? 'blocked'}); see the admin page`)
    }
    return settle('blocked')
  }

  let talk = await store.findLiveNegotiation(item.playerId, season.id, 'default')
  if (talk === null) {
    const opened = await store.openNegotiation({
      playerId: item.playerId,
      clubSeasonId: season.id,
      origin: 'default',
      mode: 'self',
      baseContractId: item.contract.id,
      snapshot,
      threadId: null,
      patience: FO_LIMITS.patienceStart,
    })
    // `exists` with no live row: an earlier run left it blocked or ended. Never signed again here.
    if (!opened.ok) return settle('skipped')
    talk = opened.row
  }
  if (talk.state !== 'open' && talk.state !== 'offered' && talk.state !== 'accepted')
    return settle('skipped')

  // The sheet: code-made, hashed with the talk's club season id (as F9 does).
  if (talk.state !== 'accepted') {
    // A sheet an earlier pass made (and the store validated against this row's own snapshot)
    // stands: a restart never rewrites it.
    const sheetStands = talk.state === 'offered' && talk.sheet !== null
    if (!sheetStands) {
      const version = talk.sheetVersion + 1
      const labels = sheetLabels(cap, terms.seasons, season.label)
      const sheet = sheetOf(talk.id, version, terms, labels.start, labels.end)
      const hash = sheetHash(talk.id, version, terms, talk.clubSeasonId)
      const set = await store.setSheet({ talkId: talk.id, version, sheet, hash })
      if (!set.ok) {
        log(`${tag}: the sheet was refused (${set.code})`)
        return settle('skipped')
      }
    }
    // B2: Sully accepts. Refused before the deadline (the database reads the date itself).
    const acc = await store.acceptDefault(talk.id)
    if (!acc.ok) {
      if (acc.code === 'before_deadline') return { outcome: 'stop', line: false }
      log(`${tag}: Sully's accept was refused (${acc.code})`)
      return settle('skipped')
    }
  }

  const exec = await store.executeAgreedDeal(talk.id, 'sully_default')
  switch (exec.status) {
    case 'already_done':
      return { outcome: 'already_done', line: false }
    case 'not_accepted':
      log(`${tag}: the talk is not accepted (not executed)`)
      return settle('skipped')
    case 'blocked_stale':
      log(`${tag}: blocked: his deal or the season changed`)
      return settle('blocked')
    case 'blocked_cap':
      log(`${tag}: blocked by the cap in the execution (over by ${formatUsd(exec.over)})`)
      return settle('blocked')
    case 'blocked_range':
      log(`${tag}: blocked: the sheet check refused it (${exec.code})`)
      return settle('blocked')
    case 'executed':
      break
  }
  log(`${tag}: signed at the standing offer (${item.why ?? 'standing_deal'})`)
  memo.settled.add(key)

  const line = await postSullyLine(deps, item, terms, rosterNames)
  return { outcome: 'executed', line }
}

/** One line from Sully, a bounded retry on a send error, never for a "Leave me out" player. */
async function postSullyLine(
  deps: DeadlineDeps,
  item: PlanItem,
  terms: DealTerms,
  rosterNames: readonly string[],
): Promise<boolean> {
  const { log } = deps
  if (item.silent) {
    log(`[frontoffice] deadline: player ${String(item.playerId)}: press level out, no line`)
    return false
  }
  const text = sullyDeadlineLine(item, terms, rosterNames)
  if (text === null) {
    log(`[frontoffice] deadline: player ${String(item.playerId)}: no line may be posted`)
    return false
  }
  for (let attempt = 1; attempt <= LINE_TRIES; attempt++) {
    try {
      await deps.ops.send('sully', deps.config.channelId, plainMessage(text))
      return true
    } catch (err: unknown) {
      if (err instanceof WebhookOutcomeUnknownError) {
        log(
          `[frontoffice] deadline: player ${String(item.playerId)}: line outcome unknown, not retried; check the channel`,
        )
        return false
      }
      log(
        `[frontoffice] deadline: player ${String(item.playerId)}: line not posted (${reason(err)}), try ${String(attempt)}`,
      )
      if (attempt < LINE_TRIES && deps.sleep !== undefined) await deps.sleep(2_000 * attempt)
    }
  }
  return false
}

// ── the service step ─────────────────────────────────────────────────────────

/** The run is not urgent to the second; the service polls much faster. */
export const DEADLINE_PASS_MS = 60_000

/**
 * The step the service loop runs (`needs: 'deadlineOn'`). It throttles itself to one pass per
 * `intervalMs`, logs a state only when it changes, and does nothing until `getDeps` has a value
 * (the Discord side has started). A pass that signs nothing costs one candidate query.
 */
export function createDeadlineStep(
  getDeps: () => DeadlineDeps | null,
  now: () => Date = () => new Date(),
  intervalMs: number = DEADLINE_PASS_MS,
): FoPassStep {
  let lastRun = Number.NEGATIVE_INFINITY
  let lastState = ''
  const memo = { settled: new Set<string>() }
  return {
    name: 'deadline',
    needs: 'deadlineOn',
    run: async () => {
      const deps = getDeps()
      if (deps === null) return
      const at = now()
      if (at.getTime() - lastRun < intervalMs) return
      lastRun = at.getTime()
      const r = await runDeadline(deps, at, memo)
      const state =
        r.status === 'ran'
          ? `ran: signed ${String(r.signed)}, blocked ${String(r.blocked)}, skipped ${String(r.skipped)}, waiting ${String(r.waiting)}`
          : `${r.status}${r.detail === '' ? '' : ` (${r.detail})`}`
      if (state === lastState) return
      lastState = state
      if (r.status === 'off' || r.status === 'not_due') return
      deps.log(`[frontoffice] deadline: ${state}`)
    },
  }
}
