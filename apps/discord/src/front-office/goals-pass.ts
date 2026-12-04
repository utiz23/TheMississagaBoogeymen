import {
  FO_LIMITS,
  goalSetterFor,
  parseGoalSpec,
  planGoalChecks,
  proposeGoal,
  type CountedGame,
  type FoContract,
  type FoPlayer,
  type GoalGroup,
  type GoalKind,
  type GoalNorm,
  type GoalRow,
  type GoalSpec,
  type GoalUpdate,
  type OpenGoal,
} from '@eanhl/db/front-office'
import {
  actualForFact,
  goalComponents,
  goalFact,
  goalThreadName,
  postInThread,
  writeGoalLine,
  type GoalsDeps,
} from './goals-flow.ts'
import type { FoPassStep } from './service.ts'
import { FO_REVIEW_ESTIMATE_USD, FO_WRITE_ESTIMATE_USD } from './writer.ts'
import { spendGate } from './spend.ts'
import type { FoLineKey } from './prompts.ts'

/**
 * The goal pass (plan task F10, design 10): one pass every poll (the service runs it when
 * `goals_on` is ON). In this order:
 *
 * 1. Results: every open goal is checked by `planGoalChecks` (F4) against the counted games from its
 *    start, `applyGoalChecks` (F5) closes it ONCE, and only a goal that call just closed gets a line.
 *    A closed goal is never looked at again, so it is never posted twice.
 * 2. Reminders and expiry: a pitch nobody answered gets one reminder after 48 hours and, 48 hours
 *    after that, becomes `expired` (no goal, no penalty) and the setter says so in the thread, once:
 *    the status change is written first, so a failed post is never repeated. A pitch claimed but
 *    never posted (a crash) expires after ten minutes, with no thread to say it in.
 * 3. New check-ins: at most one new thread per pass, three a day for the club, three a season and one
 *    every 14 days per player; only members who played 3 or more counted games in the last 14 days;
 *    never "Leave me out". The goal is CLAIMED (a row) before anything is posted.
 *
 * A read that fails ends the pass at that point with nothing written (fail closed). The pass never
 * throws. Money: a stop on the spend gate pauses NEW check-ins (they can wait); a result line has
 * already been claimed, so it falls back to a fixed template instead of being lost.
 */

export const GOAL_REMIND_MS = 48 * 3_600_000
export const GOAL_EXPIRE_AFTER_REMIND_MS = 48 * 3_600_000
/** A goal row with no thread this long after it was claimed is a crashed claim: it expires. */
export const GOAL_STALE_CLAIM_MS = 10 * 60_000
/** After a claim (posted or not) the same player is not tried again for this long. */
export const GOAL_RETRY_MS = 60 * 60_000
export const CHECKIN_DAILY_MAX = 3
const DAY_MS = 86_400_000

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const isOpen = (g: Pick<GoalRow, 'status'>): boolean =>
  g.status === 'proposed' || g.status === 'active'

// ── who is due (pure) ────────────────────────────────────────────────────────

export interface RosterEntry {
  player: FoPlayer
  capHit: number
  /** His goals of this club season, any status. */
  goals: readonly GoalRow[]
}

/** A goal that was posted (it has a thread), or is still open: it uses up the rhythm. */
const usesRhythm = (g: GoalRow): boolean => g.threadId !== null || isOpen(g)

/** The Edmonton calendar day of an instant, `YYYY-MM-DD` (the containers run UTC). */
export function edmontonDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** How many check-in threads were started today (Edmonton day) across the club. */
export function checkInsToday(entries: readonly RosterEntry[], now: Date): number {
  const today = edmontonDay(now)
  return entries
    .flatMap((e) => e.goals)
    .filter((g) => g.threadId !== null && edmontonDay(new Date(g.proposedAt)) === today).length
}

/**
 * The player and goal rules of design 10.2 (the game rule needs games: `hasRecentGames`).
 * A member with a Discord login, not "Leave me out", with no goal open, fewer than three check-ins
 * this season and none in the last 14 days. In a trial only the operator's own player.
 */
export function eligibleForCheckIn(
  e: RosterEntry,
  a: { now: Date; mode: 'trial' | 'live'; gmUserId: string },
): boolean {
  const p = e.player
  if (!p.isMember || p.discordId === null) return false
  if (a.mode === 'trial' && p.discordId !== a.gmUserId) return false
  if (p.pressLevel === 'out') return false
  if (e.goals.some(isOpen)) return false
  // A check-in that failed to post is not tried again for an hour (no storm during an outage).
  if (e.goals.some((g) => a.now.getTime() - Date.parse(g.proposedAt) < GOAL_RETRY_MS)) return false
  const used = e.goals.filter(usesRhythm)
  if (used.length >= FO_LIMITS.goalsPerSeason) return false
  const last = used.reduce(
    (m, g) => Math.max(m, Date.parse(g.proposedAt)),
    Number.NEGATIVE_INFINITY,
  )
  return a.now.getTime() - last >= FO_LIMITS.goalIntervalDays * DAY_MS
}

/** He played at least `goalMinGames` counted games in the last 14 days. */
export function hasRecentGames(games: readonly CountedGame[], now: Date): boolean {
  const from = now.getTime() - FO_LIMITS.goalIntervalDays * DAY_MS
  return (
    games.filter((g) => {
      const t = Date.parse(g.playedAt)
      return t >= from && t <= now.getTime()
    }).length >= FO_LIMITS.goalMinGames
  )
}

/** The order check-ins are tried in: the longest wait first, then the lowest id. */
export function dueOrder(entries: readonly RosterEntry[]): RosterEntry[] {
  const lastOf = (e: RosterEntry): number =>
    e.goals
      .filter(usesRhythm)
      .reduce((m, g) => Math.max(m, Date.parse(g.proposedAt)), Number.NEGATIVE_INFINITY)
  return [...entries].sort((x, y) => lastOf(x) - lastOf(y) || x.player.id - y.player.id)
}

// ── the norm and the choice of a goal (pure) ─────────────────────────────────

const GROUPS: readonly GoalGroup[] = ['F', 'D', 'G']

function mainGroup(shares: Record<GoalGroup, number>): GoalGroup {
  let main: GoalGroup = 'F'
  for (const g of GROUPS) if (shares[g] > shares[main]) main = g
  return main
}

/**
 * His norm for the season from the counted games of the whole roster (design 10.2). The club's game
 * count is the number of distinct game times across the roster; the club penalty rate is the rate
 * of the players who mostly play his group. Null when he has no games.
 */
export function buildNorm(
  playerId: number,
  byPlayer: ReadonlyMap<number, readonly CountedGame[]>,
): { norm: GoalNorm; role: 'skater' | 'goalie' } | null {
  const mine = byPlayer.get(playerId) ?? []
  if (mine.length === 0) return null
  const shares = (gs: readonly CountedGame[]): Record<GoalGroup, number> => {
    const c: Record<GoalGroup, number> = { F: 0, D: 0, G: 0 }
    for (const g of gs) c[g.position] += 1
    return { F: c.F / gs.length, D: c.D / gs.length, G: c.G / gs.length }
  }
  const groupShares = shares(mine)
  const main = mainGroup(groupShares)
  const clubTimes = new Set<string>()
  for (const gs of byPlayer.values()) for (const g of gs) clubTimes.add(g.playedAt)
  let pim = 0
  let n = 0
  for (const gs of byPlayer.values()) {
    if (gs.length === 0 || mainGroup(shares(gs)) !== main) continue
    for (const g of gs) pim += g.pim
    n += gs.length
  }
  const sum = (f: (g: CountedGame) => number): number => mine.reduce((t, g) => t + f(g), 0)
  const goalieGames = mine.filter((g) => g.position === 'G')
  const shotsAgainst = goalieGames.reduce((t, g) => t + g.shotsAgainst, 0)
  const saves = goalieGames.reduce((t, g) => t + g.saves, 0)
  const norm: GoalNorm = {
    games: mine.length,
    goalsPerGame: sum((g) => g.goals) / mine.length,
    assistsPerGame: sum((g) => g.assists) / mine.length,
    pointsPerGame: sum((g) => g.goals + g.assists) / mine.length,
    pimPerGame: sum((g) => g.pim) / mine.length,
    clubPimPerGame: n === 0 ? 0 : pim / n,
    savePct: main === 'G' && shotsAgainst > 0 ? saves / shotsAgainst : null,
    playedShare: clubTimes.size === 0 ? 0 : Math.min(1, mine.length / clubTimes.size),
    groupShares,
  }
  return { norm, role: main === 'G' ? 'goalie' : 'skater' }
}

/** The kinds in the order they are tried; the first goal of a player starts at the top. */
export const GOAL_KIND_ORDER: readonly GoalKind[] = [
  'points_pg',
  'position',
  'pim_max',
  'goals_total',
  'games_played',
  'assists_total',
  'points_total',
  'save_pct',
]

/**
 * The goal for a check-in: kinds are tried in `GOAL_KIND_ORDER`, starting one place further along
 * for each goal he has had before, never the kind of his last goal (unless it is the only one that
 * fits). `proposeGoal` (F4) returns null for a kind that does not fit him, and a role goal only
 * with a supporting fact. Same input, same output.
 */
export function chooseGoalSpec(a: {
  norm: GoalNorm
  role: 'skater' | 'goalie'
  previous: readonly GoalRow[]
}): GoalSpec | null {
  const prior = a.previous
    .filter(usesRhythm)
    .sort((x, y) => Date.parse(x.proposedAt) - Date.parse(y.proposedAt))
  const lastKind = prior.at(-1)?.kind
  const n = GOAL_KIND_ORDER.length
  const start = prior.length % n
  let repeat: GoalSpec | null = null
  for (let i = 0; i < n; i++) {
    const kind = GOAL_KIND_ORDER[(start + i) % n]
    if (kind === undefined) continue
    const spec = proposeGoal({ kind, norm: a.norm, role: a.role })
    if (spec === null) continue
    if (kind === lastKind) {
      repeat ??= spec
      continue
    }
    return spec
  }
  return repeat
}

// ── reading the roster ───────────────────────────────────────────────────────

interface Roster {
  entries: RosterEntry[]
  contracts: FoContract[]
}

async function loadRoster(deps: GoalsDeps, clubSeasonId: number): Promise<Roster> {
  const contracts = await deps.store.listApprovedContracts()
  const entries: RosterEntry[] = []
  for (const c of contracts) {
    const player = await deps.store.getPlayer(c.playerId)
    if (player === null) continue
    entries.push({
      player,
      capHit: c.capHit,
      goals: await deps.store.listGoalsFor(c.playerId, clubSeasonId),
    })
  }
  return { entries, contracts }
}

/** The names the line checks must not let a line name (the roster): the site name and the gamertag of each player. */
const rosterNamesOf = (entries: readonly RosterEntry[]): string[] =>
  entries.flatMap((e) => [e.player.name, e.player.gamertag])

// ── results ──────────────────────────────────────────────────────────────────

const RESULT_KEYS: Readonly<Record<string, FoLineKey>> = {
  goal_met: 'goal_met',
  goal_partly: 'goal_partly',
  goal_missed: 'goal_missed',
  goal_missed_soft: 'goal_missed_soft',
  // too few games to count: closed with no result and no penalty (task clear-endings)
  goal_void: 'goal_void',
}

/**
 * Check every open goal, close what is decided, and post one line for each goal this call closed.
 * `early`: the deadline hook, which scores an active goal NOW instead of waiting for its window to
 * end (a goal with fewer than three counted games is then void).
 */
async function checkGoals(deps: GoalsDeps, now: Date, early: boolean): Promise<number> {
  const rows = await deps.store.listOpenGoalsForCheck()
  const open: OpenGoal[] = []
  const rowOf = new Map<number, (typeof rows)[number]>()
  for (const r of rows) {
    const spec = parseGoalSpec(r.spec)
    if (spec === null) continue // not decidable: left alone (fail closed)
    const days =
      early && r.status === 'active' && r.fromAt !== null
        ? Math.max(0, Math.min(spec.days, (now.getTime() - Date.parse(r.fromAt)) / DAY_MS))
        : spec.days
    open.push({ id: r.id, status: r.status, spec: { ...spec, days }, pressLevel: r.pressLevel })
    rowOf.set(r.id, r)
  }
  const wanted = rows
    .filter((r) => r.status === 'active' && r.fromAt !== null && rowOf.has(r.id))
    .map((r) => ({ id: r.id, playerId: r.playerId, fromAt: r.fromAt ?? '' }))
  const evidence = wanted.length === 0 ? new Map() : await deps.store.loadGoalEvidence(wanted)
  const updates = planGoalChecks(open, evidence, now)
  if (updates.length === 0) return 0

  // Everything a line needs is read BEFORE anything is closed: a failed read here leaves every goal open.
  const posting = updates.filter((u) => u.word !== null)
  const players = new Map<number, FoPlayer>()
  let rosterNames: string[] = []
  if (posting.length > 0) {
    const contracts = await deps.store.listApprovedContracts()
    const names: string[] = []
    for (const c of contracts) {
      const p = await deps.store.getPlayer(c.playerId)
      if (p !== null) {
        players.set(p.id, p)
        names.push(p.name, p.gamertag)
      }
    }
    rosterNames = names
    for (const u of posting) {
      const pid = rowOf.get(u.id)?.playerId
      if (pid !== undefined && !players.has(pid)) {
        const p = await deps.store.getPlayer(pid)
        if (p !== null) players.set(p.id, p)
      }
    }
  }

  const changed = new Set(
    await deps.store.applyGoalChecks(
      updates.map((u) => ({
        id: u.id,
        status: u.status,
        result: u.result,
        checkedAt: u.checkedAt,
      })),
    ),
  )
  let closed = 0
  for (const u of updates) {
    if (!changed.has(u.id)) continue
    closed++
    await postResult(deps, u, rowOf.get(u.id), players, rosterNames)
  }
  return closed
}

/** One result line in the goal's thread, by the goal's setter. A failure is logged and never retried. */
async function postResult(
  deps: GoalsDeps,
  u: GoalUpdate,
  row: GoalRow | undefined,
  players: ReadonlyMap<number, FoPlayer>,
  rosterNames: readonly string[],
): Promise<void> {
  if (u.word === null || row === undefined) return
  const key = RESULT_KEYS[u.word]
  const spec = parseGoalSpec(row.spec)
  const player = players.get(row.playerId)
  if (key === undefined || spec === null || player === undefined) return
  if (row.threadId === null) return
  try {
    const line = await writeGoalLine(deps, {
      goalId: u.id,
      speaker: row.setter,
      key,
      player,
      fact: goalFact(spec, u.result === null ? null : actualForFact(u.result, spec.games)),
      phase: 'running',
      rosterNames,
      seed: u.id,
    })
    if (line.text !== null) await postInThread(deps, row.setter, row.threadId, line.text)
  } catch (err: unknown) {
    deps.log(`[frontoffice] goal ${String(u.id)}: result line not posted: ${reason(err)}`)
  }
}

// ── reminders and expiry ─────────────────────────────────────────────────────

function remindedAt(g: GoalRow): number | null {
  const r = g.result
  if (typeof r !== 'object' || r === null) return null
  const v = (r as { remindedAt?: unknown }).remindedAt
  const t = typeof v === 'string' ? Date.parse(v) : Number.NaN
  return Number.isFinite(t) ? t : null
}

/** The setter says the goal is off the table, with no penalty. Nothing for "Leave me out". Never throws. */
async function expiredLine(
  deps: GoalsDeps,
  g: GoalRow,
  players: Map<number, FoPlayer | null>,
): Promise<void> {
  try {
    if (!players.has(g.playerId)) players.set(g.playerId, await deps.store.getPlayer(g.playerId))
    const player = players.get(g.playerId) ?? null
    const spec = parseGoalSpec(g.spec)
    if (player === null || spec === null || player.pressLevel === 'out' || g.threadId === null)
      return
    const line = await writeGoalLine(deps, {
      goalId: g.id,
      speaker: g.setter,
      key: 'goal_expired',
      player,
      fact: goalFact(spec),
      phase: 'running',
      seed: g.id,
    })
    if (line.text !== null) await postInThread(deps, g.setter, g.threadId, line.text)
  } catch (err: unknown) {
    deps.log(`[frontoffice] goal ${String(g.id)}: closing line not posted: ${reason(err)}`)
  }
}

async function remindAndExpire(
  deps: GoalsDeps,
  now: Date,
  rosterNames: readonly string[],
): Promise<void> {
  const t = now.getTime()
  const nowIso = now.toISOString()
  const players = new Map<number, FoPlayer | null>()
  for (const g of await deps.store.listOpenGoals()) {
    if (g.status !== 'proposed') continue
    const age = t - Date.parse(g.proposedAt)
    if (g.threadId === null) {
      // A claim that never got a thread: a crash between the claim and the post.
      if (age >= GOAL_STALE_CLAIM_MS) {
        await deps.store.updateGoal(g.id, {
          status: 'expired',
          decidedAt: nowIso,
          result: { reason: 'never_posted' },
        })
      }
      continue
    }
    const reminded = remindedAt(g)
    if (reminded !== null) {
      if (t - reminded >= GOAL_EXPIRE_AFTER_REMIND_MS) {
        // No goal, no penalty (design 10.2). The status is the claim: written before the closing
        // line, so the line is said once and a failed post is never retried.
        await deps.store.updateGoal(g.id, { status: 'expired', decidedAt: nowIso })
        await expiredLine(deps, g, players)
      }
      continue
    }
    if (age < GOAL_REMIND_MS) continue
    if (!players.has(g.playerId)) players.set(g.playerId, await deps.store.getPlayer(g.playerId))
    const player = players.get(g.playerId) ?? null
    const spec = parseGoalSpec(g.spec)
    if (player === null || spec === null || player.pressLevel === 'out') continue
    // Claim first: the marker is written before the post, so a second pass cannot post it again.
    await deps.store.updateGoal(g.id, { result: { remindedAt: nowIso } })
    try {
      const line = await writeGoalLine(deps, {
        goalId: g.id,
        speaker: g.setter,
        key: 'goal_reminder',
        player,
        fact: goalFact(spec),
        phase: 'running',
        rosterNames,
        seed: g.id,
      })
      if (line.text !== null) await postInThread(deps, g.setter, g.threadId, line.text)
    } catch (err: unknown) {
      deps.log(`[frontoffice] goal ${String(g.id)}: reminder not posted: ${reason(err)}`)
    }
  }
}

// ── new check-ins ────────────────────────────────────────────────────────────

const STARTER_TEXT = 'The front office has a season goal for you. The details are in the thread.'

/** Claim a goal, then post: the starter message, the thread and the pitch. Any failure expires the claim. */
async function startCheckIn(
  deps: GoalsDeps,
  now: Date,
  clubSeasonId: number,
  entry: RosterEntry,
  spec: GoalSpec,
  rosterNames: readonly string[],
): Promise<void> {
  const player = entry.player
  const setter = goalSetterFor(spec.kind, entry.capHit)
  // The claim: from here on this player has an open goal, so no other pass starts a second one.
  const claim = await deps.store.insertGoal({
    playerId: player.id,
    clubSeasonId,
    setter,
    kind: spec.kind,
    spec,
    threadId: null,
  })
  try {
    const starterId = await deps.ops.send('ray', deps.config.channelId, {
      content: `<@${player.discordId ?? ''}> ${STARTER_TEXT}`,
      allowed_mentions: { parse: [], users: [player.discordId ?? ''] },
    })
    const threadId = await deps.ops.thread(
      'ray',
      deps.config.channelId,
      starterId,
      goalThreadName(player.name),
    )
    await deps.store.updateGoal(claim.id, { threadId })
    const line = await writeGoalLine(deps, {
      goalId: claim.id,
      speaker: setter,
      key: 'goal_pitch',
      player,
      fact: goalFact(spec),
      phase: 'new',
      rosterNames,
      seed: claim.id,
    })
    if (line.text === null) throw new Error('no pitch line may be posted')
    await postInThread(deps, setter, threadId, line.text, goalComponents(claim.id))
    deps.log(`[frontoffice] goal ${String(claim.id)}: check-in started (${spec.kind}, ${setter})`)
  } catch (err: unknown) {
    deps.log(`[frontoffice] goal ${String(claim.id)}: check-in not posted: ${reason(err)}`)
    try {
      await deps.store.updateGoal(claim.id, {
        status: 'expired',
        decidedAt: now.toISOString(),
        result: { reason: 'post_failed' },
      })
    } catch (err2: unknown) {
      deps.log(`[frontoffice] goal ${String(claim.id)}: claim not released: ${reason(err2)}`)
    }
  }
}

/** Starts at most one check-in. Returns the pause state when money stops it, else null. */
async function newCheckIns(deps: GoalsDeps, now: Date, roster: Roster): Promise<string | null> {
  const season = await deps.store.getClubSeason()
  if (season === null) return null
  const today = checkInsToday(roster.entries, now)
  if (today >= CHECKIN_DAILY_MAX) return null
  const ctx = { now, mode: deps.config.mode, gmUserId: deps.config.gmUserId }
  const candidates = dueOrder(roster.entries.filter((e) => eligibleForCheckIn(e, ctx)))
  if (candidates.length === 0) return null

  // Money first: a stop pauses new check-ins (they can wait). Logged once per change.
  const gate = await spendGate(
    { store: deps.store, now: () => now },
    null,
    FO_WRITE_ESTIMATE_USD + FO_REVIEW_ESTIMATE_USD,
    { phase: 'new' },
  )
  if (!gate.ok) {
    return `paused: spend stop (${gate.reason})`
  }

  const byPlayer = new Map<number, CountedGame[]>()
  for (const e of roster.entries) {
    byPlayer.set(e.player.id, await deps.store.listCountedGames(e.player.id, season.startsAt))
  }
  for (const e of candidates) {
    const games = byPlayer.get(e.player.id) ?? []
    if (!hasRecentGames(games, now)) continue
    const built = buildNorm(e.player.id, byPlayer)
    if (built === null) continue
    const spec = chooseGoalSpec({ ...built, previous: e.goals })
    if (spec === null) continue
    await startCheckIn(deps, now, season.id, e, spec, rosterNamesOf(roster.entries))
    return null // at most one new thread per pass
  }
  return null
}

/** Log a state once, not every pass. */
function note(deps: GoalsDeps, state: string): void {
  if (deps.state === undefined) {
    if (state !== 'ok') deps.log(`[frontoffice] goals ${state}`)
    return
  }
  const before = deps.state.last
  if (before === state) return
  deps.state.last = state
  // A normal pass is silent; only a pause, a failure and the recovery from one are logged.
  if (state === 'ok' && before === '') return
  deps.log(`[frontoffice] goals ${state === 'ok' ? 'running again' : state}`)
}

// ── the pass ─────────────────────────────────────────────────────────────────

/**
 * One goal pass. Never throws. Does nothing unless `goals_on` is ON (read again here). A failed read
 * ends the pass with a log line; what was already closed stays closed and nothing is posted twice.
 */
export async function goalPass(deps: GoalsDeps, now: Date): Promise<void> {
  const d: GoalsDeps = { ...deps, now: () => now }
  try {
    const settings = await d.store.getSettings()
    if (!settings.goalsOn) return
    const season = await d.store.getClubSeason()
    if (season === null) return
    await checkGoals(d, now, false)
    const roster = await loadRoster(d, season.id)
    await remindAndExpire(d, now, rosterNamesOf(roster.entries))
    note(d, (await newCheckIns(d, now, roster)) ?? 'ok')
  } catch (err: unknown) {
    note(d, `pass failed: ${reason(err)}`)
  }
}

/**
 * The deadline hook (F11, design 10.3): score every active goal now, before the default run. A goal
 * with three or more counted games gets its result; one with fewer is void; a goal nobody accepted
 * is left alone. Returns how many goals it closed. Never throws; 0 on a failed read.
 */
export async function scoreOpenGoalsAt(deps: GoalsDeps, now: Date): Promise<number> {
  const d: GoalsDeps = { ...deps, now: () => now }
  try {
    const settings = await d.store.getSettings()
    if (!settings.goalsOn) return 0
    return await checkGoals(d, now, true)
  } catch (err: unknown) {
    d.log(`[frontoffice] goals deadline scoring failed: ${reason(err)}`)
    return 0
  }
}

/** The service loop polls every 15 seconds; the goal pass runs every 15 minutes (plan F10). */
export const GOAL_PASS_INTERVAL_MS = 15 * 60_000

/**
 * The step the service loop runs (`needs: 'goalsOn'`). It throttles itself to one pass per
 * `intervalMs` (the loop polls much faster). `getDeps` is null until the Discord side has started.
 */
export function createGoalPassStep(
  getDeps: () => GoalsDeps | null,
  now: () => Date = () => new Date(),
  intervalMs: number = GOAL_PASS_INTERVAL_MS,
): FoPassStep {
  let lastRun = Number.NEGATIVE_INFINITY
  return {
    name: 'goals',
    needs: 'goalsOn',
    run: async () => {
      const deps = getDeps()
      if (deps === null) return
      const at = now()
      if (at.getTime() - lastRun < intervalMs) return
      lastRun = at.getTime()
      await goalPass(deps, at)
    },
  }
}
