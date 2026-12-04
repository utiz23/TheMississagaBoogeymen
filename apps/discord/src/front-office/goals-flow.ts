import { withTypingVia } from '../typing.ts'
import type {
  FoPlayer,
  FoStore,
  GoalEvidenceSummary,
  GoalRow,
  GoalSpec,
} from '@eanhl/db/front-office'
import { counterAllowed, parseGoalSpec } from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import type { ModelCall } from '../news/writer.ts'
import type { MessageInput } from '../press/gateway.ts'
import { lineProblems } from './checks.ts'
import type { FoBotId, FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import { goalAcceptId, type FoReply } from './gateway.ts'
import { createRateLimiter, createTurnLock } from './guards.ts'
import { briefContext, goalWords, makeBrief, type FoGoalFact, type FoLineKey } from './prompts.ts'
import { foRecorder, spendGate } from './spend.ts'
import { writeFoLine, type FoLineResult } from './writer.ts'

/**
 * Season goals, the player's side (plan task F10, design 10): the Accept button, a typed counter
 * number, and the helpers the goal pass shares (the line writer for a goal, the thread post).
 *
 * Rule one holds here too: CODE owns every number and every state. A counter is read by code from
 * the digits in the player's message (`parseCounter`) and judged by `counterAllowed` (F4); the model
 * is never called on a player's goal message, and the player's text is neither stored nor logged.
 * The only model line of the goal flow is the pitch and the result line, both written from a
 * decision the code already made (writer.ts: checked, then a fixed template on any failure).
 *
 * A goal is claimed before it is posted (`insertGoal`, then the post), so a crash or a second pass
 * can never post the same pitch twice; a result is posted only for a goal that `applyGoalChecks`
 * just closed. Every read that fails throws or does nothing: it never guesses.
 */

/** The goal methods and the spend methods this flow needs. The real store is composed in goals-wire.ts. */
import type { FoServiceStore } from './store.ts'

export type GoalsStore = Pick<
  FoStore,
  | 'getSettings'
  | 'getClubSeason'
  | 'getPlayer'
  | 'listApprovedContracts'
  | 'insertGoal'
  | 'updateGoal'
  | 'listOpenGoals'
  | 'listGoalsFor'
  | 'listCountedGames'
  | 'listOpenGoalsForCheck'
  | 'loadGoalEvidence'
  | 'applyGoalChecks'
  | 'recordSpend'
  | 'recordNewsUsage'
  | 'spentOnRef'
  | 'spentSince'
  | 'newsMonthSpend'
> & {
  /** The players.id of the member who owns a Discord user id; null for a guest or a bot. */
  playerIdOfDiscordUser(userId: string): Promise<number | null>
  /** Both spend rows of one model call in one transaction; `foRecorder` uses it when present. */
  recordSpendAndUsage?: NonNullable<FoServiceStore['recordSpendAndUsage']>
}

/** What the goal pass logs once per change, not once per pass. */
export interface GoalPassState {
  last: string
}

export interface GoalsDeps {
  store: GoalsStore
  ops: FoDiscordOps
  call: ModelCall
  config: Pick<FoConfig, 'channelId' | 'mode' | 'gmUserId'>
  log: (m: string) => void
  now: () => Date
  /** Shared across passes so a pause or a failure is logged once, not every 15 minutes. */
  state?: GoalPassState
}

/** Said to a player (privately) when a goal press or a counter cannot be taken. Plain words. */
export const GOAL_CLOSED_TEXT = 'This goal is closed.'
export const GOAL_NOT_YOURS_TEXT = 'This goal is for another player.'
export const GOAL_BUSY_TEXT = 'One moment. Your answer is being taken.'

/** A counter is read only in the first part of a message (a wall of text is no counter). */
const COUNTER_TEXT_MAX = 200
/** Ray answers "too soft" this many times for one goal, then stops answering. */
export const TOO_SOFT_REPLY_MAX = 3

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// ── words and facts ──────────────────────────────────────────────────────────

export function goalThreadName(name: string): string {
  return `Season goal: ${name.trim()}`.slice(0, 100)
}

/** The public facts of a goal for a line. `actual` is added for a result line. */
export function goalFact(spec: GoalSpec, actual?: number | null): FoGoalFact {
  return {
    kind: spec.kind,
    target: spec.target,
    games: spec.games,
    days: spec.days,
    ...(spec.group === undefined ? {} : { group: spec.group }),
    ...(actual === undefined ? {} : { actual }),
  }
}

const round = (x: number, places: number): number => {
  const f = 10 ** places
  return Math.round(x * f) / f
}

/**
 * What he did, in the unit the line speaks: a rate to 3 places (a save percentage), a per-game
 * number to 2, a position goal as a count of games at the group, anything else as the plain count.
 * Null when it could not be measured.
 */
export function actualForFact(r: GoalEvidenceSummary, windowGames: number): number | null {
  if (r.actual === null) return null
  switch (r.kind) {
    case 'save_pct':
      return round(r.actual, 3)
    case 'points_pg':
      return round(r.actual, 2)
    case 'position':
      return Math.round(r.actual * windowGames)
    default:
      return r.actual
  }
}

// ── the counter ──────────────────────────────────────────────────────────────

const NUMBER_RE = /(?<![\w.])(?:\d+(?:[.,]\d+)?|[.,]\d+)(?![\w])/g
/** A minus sign right before a number ("-3"): not a counter. A range like "2-3" has two numbers anyway. */
const NEGATIVE_RE = /(?<!\d)[-\u2212\u2013]\s?[.,]?\d/
const COUNT_KINDS: readonly GoalSpec['kind'][] = [
  'goals_total',
  'assists_total',
  'points_total',
  'games_played',
  'pim_max',
]

/**
 * The player's counter, as a number in the unit of the goal's target, or null when the message is
 * not one clean counter: no number, two different numbers, a number out of range, a fraction where
 * a count is needed. Same answer for the same text. Reads only the first 200 characters.
 */
export function parseCounter(text: string, spec: GoalSpec): number | null {
  if (text.length > COUNTER_TEXT_MAX) return null
  if (NEGATIVE_RE.test(text)) return null
  const found = new Set<number>()
  for (const m of text.matchAll(NUMBER_RE)) {
    const v = Number(m[0].replace(',', '.'))
    if (!Number.isFinite(v)) return null
    found.add(v)
  }
  if (found.size !== 1) return null
  const [v] = [...found]
  if (v === undefined || v < 0 || v > 1_000_000) return null

  if (spec.kind === 'save_pct') {
    // ".925", "0.925", "92.5" (percent) and "925" (per mille) all mean the same.
    const frac = v <= 1 ? v : v <= 100 ? v / 100 : v <= 1000 ? v / 1000 : Number.NaN
    return Number.isFinite(frac) && frac > 0 && frac <= 1 ? round(frac, 3) : null
  }
  if (spec.kind === 'position') {
    // The player names a number of games out of the window.
    if (!Number.isInteger(v) || v < 1 || v > spec.games) return null
    return v / spec.games
  }
  if (spec.kind === 'games_played') {
    return Number.isInteger(v) && v >= 1 && v <= spec.games ? v : null
  }
  if (COUNT_KINDS.includes(spec.kind)) return Number.isInteger(v) ? v : null
  return round(v, 2) // points_pg
}

// ── lines and posts ──────────────────────────────────────────────────────────

/** The line of a goal (pitch, result): the brief, the writer and the spend gate of F8. Never throws. */
export async function writeGoalLine(
  deps: GoalsDeps,
  a: {
    goalId: number
    speaker: FoBotId
    key: FoLineKey
    player: FoPlayer
    fact: FoGoalFact
    /** `new` for a pitch (80% of the shared limit), `running` for a result (95%). */
    phase: 'new' | 'running'
    rosterNames?: readonly string[]
    seed?: number
  },
): Promise<FoLineResult> {
  const spend = {
    kind: 'goal' as const,
    refId: a.goalId,
    gate: (estimateUsd: number) =>
      spendGate({ store: deps.store, now: deps.now }, null, estimateUsd, { phase: a.phase }),
  }
  try {
    return await writeFoLine({
      input: {
        speaker: a.speaker,
        key: a.key,
        present: [a.speaker],
        player: { name: a.player.name, pressLevel: a.player.pressLevel },
        facts: { goal: a.fact },
        ...(a.rosterNames === undefined ? {} : { rosterNames: a.rosterNames }),
      },
      call: deps.call,
      record: foRecorder(deps.store),
      spend,
      ...(a.seed === undefined ? {} : { seed: a.seed }),
    })
  } catch (err: unknown) {
    deps.log(`[frontoffice] goal ${String(a.goalId)}: line failed: ${reason(err)}`)
    return { source: 'silent', text: null, why: 'model_error', usd: 0 }
  }
}

/** Post one message in a goal thread as `bot`. A bot other than Ray joins first (a failed join is not fatal). */
export async function postInThread(
  deps: GoalsDeps,
  bot: FoBotId,
  threadId: string,
  text: string,
  components?: unknown[],
): Promise<string> {
  if (bot !== 'ray') {
    try {
      await deps.ops.join(bot, threadId)
    } catch (err: unknown) {
      deps.log(`[frontoffice] goal thread ${threadId}: ${bot} could not join: ${reason(err)}`)
    }
  }
  const msg: BotMessage = {
    content: text,
    allowed_mentions: { parse: [] },
    ...(components === undefined ? {} : { components }),
  }
  return deps.ops.send(bot, threadId, msg)
}

/** The Accept button under a pitch. */
export function goalComponents(goalId: number): unknown[] {
  return [
    {
      type: 1,
      components: [{ type: 2, style: 1, label: 'Accept', custom_id: goalAcceptId(goalId) }],
    },
  ]
}

/** The fixed confirmation after a goal starts. Code text: it is also run through the line checks. */
export function goalSetText(spec: GoalSpec, player: FoPlayer): string | null {
  const fact = goalFact(spec)
  const text = `Your goal is set: ${goalWords(fact)}. The count starts now.`
  const brief = makeBrief({
    speaker: 'ray',
    key: 'goal_pitch',
    player: { name: player.name, pressLevel: player.pressLevel },
    facts: { goal: fact },
  })
  if (brief === null) return null
  return lineProblems(text, briefContext(brief)).length === 0 ? text : null
}

// ── the player's answers ─────────────────────────────────────────────────────

export interface GoalInteractions {
  /** The Accept button. Always answers with a short private text; a failed read throws (the router logs it). */
  onAccept(a: { userId: string; goalId: number }): Promise<FoReply>
  /** A thread message. True: this thread is a goal thread (the message was taken or ignored). */
  onMessage(m: MessageInput): Promise<boolean>
}

export function createGoalInteractions(deps: GoalsDeps): GoalInteractions {
  const lock = createTurnLock()
  const rate = createRateLimiter()
  const tooSoft = new Map<number, number>()

  /** Turn a proposed goal into an active one. Null when it was not (or no longer) `proposed`. */
  async function activate(goal: GoalRow, spec: GoalSpec): Promise<GoalRow | null> {
    const at = deps.now().toISOString()
    const row = await deps.store.updateGoal(goal.id, {
      status: 'active',
      fromAt: at,
      decidedAt: at,
      spec,
    })
    return row.status === 'active' ? row : null
  }

  return {
    async onAccept({ userId, goalId }) {
      const ran = await lock.run(goalId, async (): Promise<FoReply> => {
        const settings = await deps.store.getSettings()
        if (!settings.goalsOn) return { text: GOAL_CLOSED_TEXT }
        const goal = (await deps.store.listOpenGoals()).find((g) => g.id === goalId)
        if (goal?.status !== 'proposed') return { text: GOAL_CLOSED_TEXT }
        const senderId = await deps.store.playerIdOfDiscordUser(userId)
        if (senderId !== goal.playerId) return { text: GOAL_NOT_YOURS_TEXT }
        const player = await deps.store.getPlayer(goal.playerId)
        if (player === null || player.pressLevel === 'out') return { text: GOAL_CLOSED_TEXT }
        const spec = parseGoalSpec(goal.spec)
        if (spec === null) return { text: GOAL_CLOSED_TEXT }
        const started = await activate(goal, spec)
        if (started === null) return { text: GOAL_CLOSED_TEXT }
        return {
          text: `Your goal is set: ${goalWords(goalFact(spec))}. The count starts now.`,
        }
      })
      return ran.ran ? ran.value : { text: GOAL_BUSY_TEXT }
    },

    async onMessage(m) {
      let isGoalThread = false
      try {
        const goal = (await deps.store.listOpenGoals()).find((g) => g.threadId === m.channelId)
        if (goal === undefined) return false
        isGoalThread = true
        const found = goal
        if (found.status !== 'proposed') return true
        const settings = await deps.store.getSettings()
        if (!settings.goalsOn) return true
        const ran = await lock.run(found.id, async () => {
          const sender = await deps.store.playerIdOfDiscordUser(m.userId)
          if (sender !== found.playerId) return // a teammate or a guest: silent
          if (!rate.allow(found.id, deps.now())) return
          const player = await deps.store.getPlayer(found.playerId)
          if (player === null || player.pressLevel === 'out') return
          const spec = parseGoalSpec(found.spec)
          if (spec === null) return
          const counter = parseCounter(m.text, spec)
          if (counter === null) return
          const verdict = counterAllowed(spec, counter)
          const bot: FoBotId = found.setter
          if (verdict === 'too_soft') {
            const n = tooSoft.get(found.id) ?? 0
            if (n >= TOO_SOFT_REPLY_MAX) return
            tooSoft.set(found.id, n + 1)
            // FIX-G: "Ray is typing…" while the line is written (the only goal message with a model).
            const line = await withTypingVia(
              () =>
                writeGoalLine(deps, {
                  goalId: found.id,
                  speaker: 'ray',
                  key: 'goal_too_soft',
                  player,
                  fact: goalFact(spec),
                  phase: 'running',
                  seed: n,
                }),
              () =>
                deps.ops.typing === undefined || found.threadId === null
                  ? Promise.resolve()
                  : deps.ops.typing('ray', found.threadId),
            )
            if (line.text !== null) await postInThread(deps, 'ray', found.threadId ?? '', line.text)
            return
          }
          // `ok` and `too_hard` are both taken: a harder goal is fine (design 10.2).
          const next: GoalSpec = { ...spec, target: counter }
          const started = await activate(found, next)
          if (started === null) return
          const text = goalSetText(next, player)
          if (text !== null) await postInThread(deps, bot, found.threadId ?? '', text)
        })
        void ran // a message that arrives while one is being taken is dropped
        return true
      } catch (err: unknown) {
        // A failed read or post: nothing is guessed. The message is simply not taken.
        deps.log(`[frontoffice] goal message: ${reason(err)}`)
        return isGoalThread
      }
    },
  }
}
