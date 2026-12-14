import type { CountedGame, FoPlayer } from '@eanhl/db/front-office'
import type { MemoryEventDraft } from '@eanhl/db/news'
import type { FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import type { GoalsDeps, GoalsStore } from './goals-flow.ts'
import { edmontonDay } from './goals-pass.ts'
import type { FoPassStep } from './service.ts'

/**
 * The send-down warning (task fo-send-down; operator 2026-12-04: words only, Bunk only, public).
 *
 * When a player who is usually good plays well under his own level, Bunk posts ONE public line in
 * the front office channel (`config.channelId`: #chel, `FO_LIVE_CHANNEL_ID`, in live mode; the test
 * channel, `FO_TEST_CHANNEL_ID`, in trial): he could be sent down to the Oregon Outlaws (the farm club), and what
 * avoids it. Words only: nothing changes on the roster or in a deal.
 *
 * The trigger (all of it from his own counted games of the active title, never invented):
 *
 * - "Playing badly": the coach's word is -1 (`coachFormOf` of the queries: his last 10 counted
 *   games run 20% or more under his norm over all his games; at least 6 games). Skaters only: the
 *   measure is points a game (a goalie's word is nearly always 0).
 * - "Usually good": his norm is at or above the middle (median) norm of the roster's skaters.
 * - He played in the last 24 hours (the warning follows a game night, not an absence).
 *
 * The line PINGS him (operator 2026-12-14: "yes bunk does"): his linked Discord id (`FoPlayer.discordId`,
 * the same field Ray's "opened contract talks" post and the goal starter use) becomes a `<@id>`
 * mention where his name stood, and `allowed_mentions` lets exactly that one user be pinged (no
 * `@everyone`, no role, nobody else). No linked id = the plain name and `{ parse: [] }`.
 *
 * Rules: only a member with press level "full" ("Go easy" and "Leave me out" get nothing); at most
 * one warning per player per 21 days; at most one player a night (none in the last 20 hours); in a
 * trial only the operator's own player. The deepest drop goes first.
 *
 * Memory with no schema change: the warning is CLAIMED as a `fo_send_down` audit row (target
 * `player:<id>`) before the post, and the rows of the last 21 days are read back for both rules.
 * So a crash or a failed post can never post twice; a failed post is not tried again. After the
 * post a `slump` memory event is written so reporters can ask about it; a failed write is logged.
 *
 * The lines are fixed templates: no model call, so no spend. The pass never throws; a failed read
 * ends it with nothing written (fail closed). Log lines hold a player id, never a name.
 */

export const SEND_DOWN_AUDIT_KIND = 'fo_send_down'
export const SEND_DOWN_COOLDOWN_DAYS = 21
/** "One player a night": no second warning within this long of the last one. */
export const SEND_DOWN_NIGHT_MS = 20 * 3_600_000
/** He must have played a counted game this recently. */
export const SEND_DOWN_FRESH_MS = 24 * 3_600_000
/** The service loop polls every 15 seconds; this pass runs every 15 minutes. */
export const SEND_DOWN_INTERVAL_MS = 15 * 60_000
const DAY_MS = 86_400_000
/** Every counted game of the active title: the same range as the coach's word (`getCoachWord`). */
const ALL_GAMES_FROM = '1970-01-01T00:00:00Z'

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The numbers behind the coach's word: the shape of `coachFormOf` in `@eanhl/db/queries`. */
export interface SendDownForm {
  word: -1 | 0 | 1
  goalie: boolean
  games: number
  recentGames: number
  recentPoints: number
  norm: number | null
  recent: number | null
}

export interface SendDownStore extends Pick<
  GoalsStore,
  'getSettings' | 'listApprovedContracts' | 'getPlayer' | 'listCountedGames'
> {
  /** The audit rows of one `fo_*` kind from an instant on (`listFoAuditSince`). */
  listAuditSince(kind: string, sinceIso: string): Promise<{ at: string; target: string }[]>
  /** One audit row as the front office (`auditFo`). */
  audit(entry: { kind: string; target: string; summary: string }, now: Date): Promise<void>
  /** One memory event (`insertMemoryEvents`); absent = no memory event is written. */
  recordMemory?(draft: MemoryEventDraft): Promise<void>
}

export interface SendDownDeps {
  store: SendDownStore
  ops: Pick<FoDiscordOps, 'send'>
  /** `coachFormOf` of the queries (injected: that module opens the database pool on import). */
  formOf: (games: readonly CountedGame[]) => SendDownForm
  config: Pick<FoConfig, 'channelId' | 'mode' | 'gmUserId'>
  log: (m: string) => void
}

// ── the lines (pure) ─────────────────────────────────────────────────────────

export interface SendDownFacts {
  /** The site display name. */
  name: string
  /**
   * The player's linked Discord user id (`FoPlayer.discordId`). When it is a real id the line
   * writes a mention `<@id>` where the name stands; null or anything else = the plain name.
   */
  discordId?: string | null
  recentPoints: number
  recentGames: number
  /** His norm in points a game. */
  norm: number
}

type LineFn = (f: { name: string; pts: string; n: string; norm: string }) => string

/**
 * Bunk's lines. Each one: the player's own numbers, the Oregon Outlaws, and what avoids it. Bunk
 * criticises the hockey, never the person; no money, no deal terms, no strong words.
 */
const LINES: readonly LineFn[] = [
  (f) =>
    `${f.name}. ${f.pts} in your last ${f.n} games. Your own standard is ${f.norm} a game. That is not it. Keep this up and you are on the bus to the Oregon Outlaws. Get back to your game and it never happens.`,
  (f) =>
    `I will say it in public, ${f.name}. ${f.pts} in your last ${f.n} games, from a player who gives us ${f.norm} a game. I know what you can do, and this is not it. The Oregon Outlaws have a sweater in your size. Play your game again and it stays on the hook.`,
  (f) =>
    `${f.name}, you are on notice. ${f.pts} in the last ${f.n} games. You set the bar at ${f.norm} a game, not me. Nobody here has a seat for life, and the Oregon Outlaws always need bodies. Get back to your game and this talk is over.`,
  (f) =>
    `Not interested in excuses, ${f.name}. ${f.pts} in ${f.n} games is well under the ${f.norm} a game you set yourself. One more stretch like it and you ride the bus to the Oregon Outlaws. The fix is simple. Play your game. Then I never bring it up again.`,
]

export const SEND_DOWN_LINE_COUNT = LINES.length

const DISCORD_ID_RE = /^[0-9]{17,20}$/

/** Who the line addresses: a Discord mention when he has a linked id, else his plain name. */
function sendDownWho(f: Pick<SendDownFacts, 'name' | 'discordId'>): string {
  const id = f.discordId?.trim() ?? ''
  return DISCORD_ID_RE.test(id) ? `<@${id}>` : f.name.trim()
}

/** The mention rule of the post: exactly that one user, no `@everyone`, no roles, no other user. */
export function sendDownAllowedMentions(discordId: string | null | undefined): {
  parse: never[]
  users?: string[]
} {
  const id = discordId?.trim() ?? ''
  return DISCORD_ID_RE.test(id) ? { parse: [], users: [id] } : { parse: [] }
}

/** One line; `variant` picks the template (it wraps). Same input, same output. */
export function sendDownLine(f: SendDownFacts, variant: number): string {
  const i = ((Math.trunc(variant) % LINES.length) + LINES.length) % LINES.length
  const line = LINES[i] ?? LINES[0]
  if (line === undefined) throw new Error('no send-down line')
  return line({
    name: sendDownWho(f),
    pts: f.recentPoints === 1 ? '1 point' : `${String(f.recentPoints)} points`,
    n: String(f.recentGames),
    norm: f.norm.toFixed(1),
  })
}

// ── who is warned (pure) ─────────────────────────────────────────────────────

const targetOf = (playerId: number): string => `player:${String(playerId)}`

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  const hi = s[mid]
  const lo = s[mid - 1]
  if (hi === undefined) return null
  return s.length % 2 === 1 || lo === undefined ? hi : (lo + hi) / 2
}

/** Member, press level "full", and in a trial only the operator's own player. */
export function eligibleForSendDown(
  p: FoPlayer,
  a: { mode: 'trial' | 'live'; gmUserId: string },
): boolean {
  if (!p.isMember || p.pressLevel !== 'full') return false
  if (a.mode === 'trial' && p.discordId !== a.gmUserId) return false
  return true
}

interface Pick1 {
  player: FoPlayer
  form: SendDownForm & { norm: number; recent: number }
}

// ── the pass ─────────────────────────────────────────────────────────────────

/** One pass. Never throws. Posts at most one line. */
export async function sendDownPass(deps: SendDownDeps, now: Date): Promise<void> {
  try {
    const settings = await deps.store.getSettings()
    if (!settings.goalsOn) return
    const t = now.getTime()

    const since = new Date(t - SEND_DOWN_COOLDOWN_DAYS * DAY_MS).toISOString()
    const past = await deps.store.listAuditSince(SEND_DOWN_AUDIT_KIND, since)
    if (past.some((a) => t - Date.parse(a.at) < SEND_DOWN_NIGHT_MS)) return // one player a night
    const warned = new Set(past.map((a) => a.target))

    const roster: FoPlayer[] = []
    for (const c of await deps.store.listApprovedContracts()) {
      const p = await deps.store.getPlayer(c.playerId)
      if (p !== null) roster.push(p)
    }
    const ctx = { mode: deps.config.mode, gmUserId: deps.config.gmUserId }
    const open = roster.filter((p) => eligibleForSendDown(p, ctx) && !warned.has(targetOf(p.id)))
    if (open.length === 0) return

    // The norms of the whole roster's skaters: "usually good" is measured against their middle.
    const forms = new Map<number, { form: SendDownForm; lastAt: number }>()
    for (const p of roster) {
      const games = await deps.store.listCountedGames(p.id, ALL_GAMES_FROM)
      const last = games.at(-1)
      forms.set(p.id, {
        form: deps.formOf(games),
        lastAt: last === undefined ? Number.NEGATIVE_INFINITY : Date.parse(last.playedAt),
      })
    }
    const norms: number[] = []
    for (const { form } of forms.values()) {
      if (!form.goalie && form.norm !== null && form.games >= 6) norms.push(form.norm)
    }
    const middle = median(norms)
    if (middle === null) return

    const picks: Pick1[] = []
    for (const p of open) {
      const f = forms.get(p.id)
      if (f === undefined) continue
      const { form, lastAt } = f
      if (form.goalie || form.word !== -1 || form.norm === null || form.recent === null) continue
      if (!(form.norm > 0) || form.norm < middle - 1e-9) continue
      if (t - lastAt > SEND_DOWN_FRESH_MS || lastAt > t) continue
      picks.push({ player: p, form: { ...form, norm: form.norm, recent: form.recent } })
    }
    // The deepest drop first, then the lowest id.
    picks.sort(
      (x, y) =>
        x.form.recent / x.form.norm - y.form.recent / y.form.norm || x.player.id - y.player.id,
    )
    const pick = picks[0]
    if (pick === undefined) return
    await warn(deps, now, pick)
  } catch (err: unknown) {
    deps.log(`[frontoffice] send-down pass failed: ${reason(err)}`)
  }
}

/** Claim (the audit row), then the post, then the memory event. */
async function warn(deps: SendDownDeps, now: Date, pick: Pick1): Promise<void> {
  const { player, form } = pick
  const id = String(player.id)
  // The claim: from here on the 21-day rule and the one-a-night rule both see this warning.
  await deps.store.audit(
    {
      kind: SEND_DOWN_AUDIT_KIND,
      target: targetOf(player.id),
      summary: `Send-down warning by Bunk for player ${id}`,
    },
    now,
  )
  const day = edmontonDay(now)
  const text = sendDownLine(
    {
      name: player.name,
      discordId: player.discordId,
      recentPoints: form.recentPoints,
      recentGames: form.recentGames,
      norm: form.norm,
    },
    player.id + Math.floor(now.getTime() / DAY_MS),
  )
  try {
    await deps.ops.send('bunk', deps.config.channelId, {
      content: text,
      allowed_mentions: sendDownAllowedMentions(player.discordId),
    })
  } catch (err: unknown) {
    deps.log(`[frontoffice] send-down warning for player ${id} not posted: ${reason(err)}`)
    return
  }
  deps.log(`[frontoffice] send-down warning posted for player ${id}`)
  if (deps.store.recordMemory === undefined) return
  try {
    await deps.store.recordMemory({
      dedupeKey: `fo_send_down:${id}:${day}`,
      kind: 'slump',
      source: 'game_data',
      trust: 'fact',
      occurredAt: now,
      night: day,
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [player.id],
      subjectClub: false,
      subjectReporter: null,
      summary:
        `On notice: coach Bunk McAllister warned ${player.name.trim()} in public that he could be sent down to the Oregon Outlaws (${String(form.recentPoints)} points in his last ${String(form.recentGames)} games; his norm is ${form.norm.toFixed(1)} a game).`.slice(
          0,
          240,
        ),
      data: {
        onNotice: true,
        by: 'bunk',
        farmClub: 'Oregon Outlaws',
        recentPoints: form.recentPoints,
        recentGames: form.recentGames,
        normPerGame: Number(form.norm.toFixed(2)),
      },
      importance: 3,
      expiresAt: new Date(now.getTime() + SEND_DOWN_COOLDOWN_DAYS * DAY_MS),
    })
  } catch (err: unknown) {
    deps.log(`[frontoffice] send-down memory event for player ${id} not written: ${reason(err)}`)
  }
}

// ── the step and the wiring ──────────────────────────────────────────────────

/**
 * The step the service loop runs (`needs: 'goalsOn'`), throttled to one pass per `intervalMs`.
 * `getDeps` is null until the Discord side has started.
 */
export function createSendDownStep(
  getDeps: () => SendDownDeps | null,
  now: () => Date = () => new Date(),
  intervalMs: number = SEND_DOWN_INTERVAL_MS,
): FoPassStep {
  let lastRun = Number.NEGATIVE_INFINITY
  return {
    name: 'send_down',
    needs: 'goalsOn',
    run: async () => {
      const deps = getDeps()
      if (deps === null) return
      const at = now()
      if (at.getTime() - lastRun < intervalMs) return
      lastRun = at.getTime()
      await sendDownPass(deps, at)
    },
  }
}

/**
 * Called once from `startDiscord`, after the goals are wired: the goals' store for the roster and
 * the games, the queries for the audit rows, the coach's form and the memory event.
 */
export async function wireSendDown(goals: GoalsDeps): Promise<SendDownDeps> {
  const queries = await import('@eanhl/db/queries')
  return {
    store: {
      getSettings: () => goals.store.getSettings(),
      listApprovedContracts: () => goals.store.listApprovedContracts(),
      getPlayer: (id) => goals.store.getPlayer(id),
      listCountedGames: (playerId, fromIso) => goals.store.listCountedGames(playerId, fromIso),
      listAuditSince: (kind, sinceIso) => queries.listFoAuditSince(kind, sinceIso),
      audit: (entry, now) => queries.auditFo(entry, now),
      recordMemory: async (draft) => {
        await queries.insertMemoryEvents([draft])
      },
    },
    ops: goals.ops,
    formOf: (games) => queries.coachFormOf(games),
    config: goals.config,
    log: goals.log,
  }
}
