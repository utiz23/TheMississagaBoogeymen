import { READY_ENOUGH, cardDecision, hhmm, localParts, scheduledNight } from './ready-time.ts'
import type { ReadyBot, ReadyRest } from './ready-rest.ts'
import {
  READY_NO,
  READY_YES,
  buildCardPost,
  buildPing,
  type PregameLineup,
  type ReadyMode,
} from './ready-text.ts'

/**
 * "Who's ready to play tonight?" (task whos-ready-ping).
 *
 * On a Friday or Saturday between 16:30 and 17:00 Edmonton time, one post asks the members who
 * played an NHL 27 game. Bunk asks; Ray asks on a night with an open Club Finals attempt. Players
 * answer with a reaction (check = in, cross = out). When 5 are in, Bunk replies with the lineup card
 * (their player cards, no game stats); with 4 in, the card goes out at the usual start time; with
 * fewer, nothing more is posted. One card per ping.
 *
 * Reactions are read by POLLING the REST reaction list from the service's own poll step (every
 * 15 s while a ping is open), not by gateway reaction events. Reason: the front office gateway
 * clients are built with fixed intents, only Ray reads messages, and Bunk has Guilds only; reaction
 * events would need a new intent, partials for uncached messages and a restart-safe memory of the
 * open post. Polling needs none of that: the state is in the audit lines, so a restart loses
 * nothing, and it costs two small GETs per poll on the few hours an open ping lives.
 *
 * State lives in `news_press_box_audit` (kinds `fo_ready_*`; no schema change). A claim line is
 * written BEFORE any send and a claim is never retried: a crash can lose a post but never double it.
 *
 * The switch is READY_PING_MODE (off, trial, live; default off). Trial posts only in the test
 * channel and pings nobody (see ready-text.ts); only live writes `<@id>` mentions.
 */

export interface ReadyMember {
  playerId: number
  gamertag: string
  name: string
  discordUserId: string | null
  games: number
}

export interface ReadyAuditRow {
  at: Date
  kind: string
  target: string
  summary: string
}

export interface ReadyStore {
  activeTitleId(): Promise<number | null>
  members(titleId: number): Promise<ReadyMember[]>
  /** The live win streak (DNF games skipped). May throw: the ping then goes without it. */
  winStreak(titleId: number): Promise<number>
  openFinals(titleId: number): Promise<{
    attempt: number
    roundReached: number
    wins: number
    losses: number
    lastGameAt: Date
  } | null>
  audit(since: Date): Promise<ReadyAuditRow[]>
  write(entry: { kind: string; target: string; summary: string }, at: Date): Promise<void>
}

export interface ReadyDeps {
  mode: ReadyMode
  store: ReadyStore
  rest: ReadyRest
  /** The lineup card image for these players (a screenshot of the web pregame page). */
  render(titleId: number, playerIds: readonly number[]): Promise<Uint8Array>
  /**
   * Who starts where (the web's lineup route). Optional; it may throw or return null: the card text
   * then names the players only, as before.
   */
  lineup?(titleId: number, playerIds: readonly number[]): Promise<PregameLineup | null>
  log: (m: string) => void
  now: () => Date
}

/** A Club Finals attempt counts as "tonight's" only when its last game is this recent. */
export const FINALS_OPEN_DAYS = 14

const STATE_WINDOW_MS = 30 * 3_600_000

export const AUDIT = {
  claim: 'fo_ready_claim',
  post: 'fo_ready_post',
  cardClaim: 'fo_ready_cardclaim',
  card: 'fo_ready_card',
  end: 'fo_ready_end',
} as const

/** `k=v` pairs of an audit summary. */
export function parseSummary(summary: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of summary.split(' ')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1)
  }
  return out
}

export interface PingState {
  key: string
  mode: ReadyMode
  bot: ReadyBot
  titleId: number
  claimedAt: Date
  posted: { messageId: string; at: Date } | null
  cardClaimed: boolean
  card: string | null
  ended: string | null
}

/** Keys: `<local date>:<mode>` (scheduled) or `<local date>:<mode>:m<HHMM>` (the on-demand post). */
export const keyOf = (ymd: string, mode: ReadyMode, manualHhmm?: string): string =>
  manualHhmm === undefined ? `${ymd}:${mode}` : `${ymd}:${mode}:m${manualHhmm}`

function modeOfKey(key: string): ReadyMode | null {
  const m = key.split(':')[1]
  return m === 'trial' || m === 'live' ? m : null
}

/** Builds the state of every ping from its audit lines (oldest first). Pure. */
export function stateFromAudit(rows: readonly ReadyAuditRow[]): Map<string, PingState> {
  const states = new Map<string, PingState>()
  for (const r of rows) {
    const mode = modeOfKey(r.target)
    if (mode === null) continue
    const kv = parseSummary(r.summary)
    const bot: ReadyBot = kv['bot'] === 'ray' ? 'ray' : 'bunk'
    let s = states.get(r.target)
    if (s === undefined) {
      s = {
        key: r.target,
        mode,
        bot,
        titleId: Number(kv['title'] ?? 0),
        claimedAt: r.at,
        posted: null,
        cardClaimed: false,
        card: null,
        ended: null,
      }
      states.set(r.target, s)
    }
    if (r.kind === AUDIT.claim) {
      s.bot = bot
      s.claimedAt = r.at
      s.titleId = Number(kv['title'] ?? s.titleId)
    } else if (r.kind === AUDIT.post && kv['msg'] !== undefined) {
      s.posted = { messageId: kv['msg'], at: r.at }
      s.bot = bot
      s.titleId = Number(kv['title'] ?? s.titleId)
    } else if (r.kind === AUDIT.cardClaim) s.cardClaimed = true
    else if (r.kind === AUDIT.card) s.card = kv['msg'] ?? ''
    else if (r.kind === AUDIT.end) s.ended = kv['reason'] ?? 'ended'
  }
  return states
}

/** Is a Club Finals attempt open and fresh enough to count as tonight's? */
export function finalsTonight(attempt: { lastGameAt: Date } | null, now: Date): boolean {
  return (
    attempt !== null &&
    now.getTime() - attempt.lastGameAt.getTime() <= FINALS_OPEN_DAYS * 86_400_000
  )
}

/** The members that are in: a check from a tagged member and no cross. Roster order. */
export function membersIn(
  members: readonly ReadyMember[],
  yes: readonly string[],
  no: readonly string[],
): ReadyMember[] {
  const y = new Set(yes)
  const n = new Set(no)
  return members.filter(
    (m) => m.discordUserId !== null && y.has(m.discordUserId) && !n.has(m.discordUserId),
  )
}

export interface ReadyPing {
  /** One poll: the scheduled post when due, then every open ping's reactions. Never throws. */
  pass(): Promise<void>
  /** Post a ping now (the GM's on-demand command). Returns one line for the GM. */
  postNow(): Promise<string>
}

export function createReadyPing(deps: ReadyDeps): ReadyPing {
  const { store, rest, log } = deps
  const tag = (m: string): string => `[frontoffice] ready: ${m}`
  const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e))

  // One thing at a time: the poll and the GM's command never run together.
  let chain: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn)
    chain = next.catch(() => undefined)
    return next
  }

  async function post(key: string, weekday: number, now: Date): Promise<string> {
    const titleId = await store.activeTitleId()
    if (titleId === null) return 'no active game title'
    const members = (await store.members(titleId)).filter((m) => m.discordUserId !== null)
    if (members.length === 0) return 'no member with a Discord ID'
    const finals = await store.openFinals(titleId)
    const finalsOn = finalsTonight(finals, now)
    const bot: ReadyBot = finalsOn ? 'ray' : 'bunk'
    // The streak only feeds one opener line: a failed read must never stop the ping.
    let streak: number | null = null
    try {
      streak = await store.winStreak(titleId)
    } catch (err: unknown) {
      log(tag(`win streak unreadable, opener without it: ${reason(err)}`))
    }
    const built = buildPing({
      mode: deps.mode,
      bot,
      weekday,
      members,
      finals: finalsOn && finals !== null ? finals : null,
      enough: READY_ENOUGH,
      ymd: localParts(now).ymd,
      streak,
    })
    // Claim first: from here on this key is never posted again, whatever happens next.
    await store.write(
      {
        kind: AUDIT.claim,
        target: key,
        summary: `bot=${bot} title=${String(titleId)} tagged=${String(members.length)}`,
      },
      now,
    )
    const messageId = await rest.send(bot, built.content, built.allowedMentions)
    await store.write(
      {
        kind: AUDIT.post,
        target: key,
        summary: `bot=${bot} title=${String(titleId)} msg=${messageId} tagged=${String(members.length)}`,
      },
      now,
    )
    for (const emoji of [READY_YES, READY_NO]) {
      try {
        await rest.react(bot, messageId, emoji)
      } catch (err: unknown) {
        log(tag(`reaction add failed: ${reason(err)}`))
      }
    }
    return `${key} posted by ${bot}: ${String(members.length)} members${deps.mode === 'live' ? ' tagged' : ' named (trial: nobody pinged)'}`
  }

  async function poll(s: PingState, now: Date): Promise<void> {
    if (s.posted === null || s.ended !== null || s.cardClaimed) return
    if (s.mode !== deps.mode) return
    const { messageId, at: postedAt } = s.posted
    // A ping lives for its own evening: after local midnight no card goes out any more.
    if (localParts(now).ymd > localParts(postedAt).ymd) {
      await store.write({ kind: AUDIT.end, target: s.key, summary: 'reason=expired' }, now)
      s.ended = 'expired'
      log(tag(`${s.key}: expired without a card`))
      return
    }
    const members = await store.members(s.titleId)
    const [yes, no] = await Promise.all([
      rest.reactors(s.bot, messageId, READY_YES),
      rest.reactors(s.bot, messageId, READY_NO),
    ])
    const ins = membersIn(members, yes, no)
    const decision = cardDecision(ins.length, now, postedAt)
    if (decision === 'wait') return
    if (decision === 'too_few') {
      await store.write(
        { kind: AUDIT.end, target: s.key, summary: `reason=too_few in=${String(ins.length)}` },
        now,
      )
      s.ended = 'too_few'
      log(tag(`${s.key}: only ${String(ins.length)} in at the start time, no card`))
      return
    }
    // Claim the card before rendering or sending: one card per ping, never retried.
    await store.write(
      { kind: AUDIT.cardClaim, target: s.key, summary: `in=${String(ins.length)}` },
      now,
    )
    s.cardClaimed = true
    const png = await deps.render(
      s.titleId,
      ins.map((m) => m.playerId),
    )
    // The positions only change the words: a failed read never stops the card.
    let lineup: PregameLineup | null = null
    if (deps.lineup !== undefined) {
      try {
        lineup = await deps.lineup(
          s.titleId,
          ins.map((m) => m.playerId),
        )
      } catch (err: unknown) {
        log(tag(`${s.key}: lineup positions unreadable, card names only: ${reason(err)}`))
      }
    }
    const built = buildCardPost(
      deps.mode,
      ins.map((m) => m.name),
      localParts(postedAt).ymd,
      lineup,
    )
    const cardId = await rest.sendImage(
      'bunk',
      built.content,
      built.allowedMentions,
      png,
      messageId,
    )
    await store.write(
      { kind: AUDIT.card, target: s.key, summary: `msg=${cardId} in=${String(ins.length)}` },
      now,
    )
    s.card = cardId
    log(tag(`${s.key}: lineup card posted with ${String(ins.length)} in`))
  }

  async function runPass(): Promise<void> {
    const now = deps.now()
    let states: Map<string, PingState>
    try {
      states = stateFromAudit(await store.audit(new Date(now.getTime() - STATE_WINDOW_MS)))
    } catch (err: unknown) {
      log(tag(`state unreadable, skipped: ${reason(err)}`))
      return
    }
    const night = scheduledNight(now)
    if (night !== null) {
      const key = keyOf(night.ymd, deps.mode)
      if (!states.has(key)) {
        try {
          log(tag(await post(key, night.weekday, now)))
        } catch (err: unknown) {
          log(tag(`${key}: post failed (not retried): ${reason(err)}`))
        }
        // Read the new lines back so the same pass can start polling.
        try {
          states = stateFromAudit(await store.audit(new Date(now.getTime() - STATE_WINDOW_MS)))
        } catch {
          return
        }
      }
    }
    for (const s of states.values()) {
      if (s.mode !== deps.mode) continue
      try {
        await poll(s, deps.now())
      } catch (err: unknown) {
        log(tag(`${s.key}: poll failed: ${reason(err)}`))
      }
    }
  }

  return {
    pass: () => serial(runPass),
    postNow: () =>
      serial(async () => {
        const now = deps.now()
        const p = localParts(now)
        const key = keyOf(p.ymd, deps.mode, hhmm(p.minutes))
        try {
          return await post(key, p.weekday, now)
        } catch (err: unknown) {
          log(tag(`${key}: post failed (not retried): ${reason(err)}`))
          return `Failed: ${reason(err)}`
        }
      }),
  }
}
