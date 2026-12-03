import type { FoSettings, NegotiationRow, NegotiationState } from '@eanhl/db/front-office'

/**
 * Who may do what, in code and not in a prompt (design 6.4). Pure: no clock of its own, no
 * database, no Discord. An ignored message leaves no trace beyond one log line (thread id and
 * reason, never the text and never the sender), and costs no model call, no points and no money.
 */

/** Why a message or a button is not taken. `ok` is the only reason that lets it through. */
export type GuardReason =
  | 'ok'
  | 'not_a_talk'
  | 'not_the_player'
  | 'frozen'
  | 'switch_off'
  | 'wrong_state'
  | 'rate'

/** One new thread message, as the guard needs it. No text: the guard never reads it. */
export interface GuardMessage {
  threadId: string
  /**
   * The players.id of the sender, found by the sender's Discord id; null when the sender is not a
   * linked member, or is a bot. Only the talk's own player passes.
   */
  senderPlayerId: number | null
}

/** A button press (Accept, Not yet): the same checks, but only an offered talk takes it. */
export interface GuardPress {
  senderPlayerId: number | null
}

/**
 * The states in which a typed message is read (design 6.4). An `idle` talk resumes when the player
 * writes again (Lead decision, F9): the turn handler moves it back to `open`.
 */
export const MESSAGE_STATES: readonly NegotiationState[] = ['open', 'offered', 'idle']
/** The only state in which Accept and Not yet work: a term sheet is on the table. */
export const PRESS_STATES: readonly NegotiationState[] = ['offered']

export const MESSAGE_RATE_MAX = 6
export const MESSAGE_RATE_WINDOW_MS = 60_000

/** A sliding window of the last minute per key (design 6.4: 6 player messages a minute). */
export interface RateLimiter {
  /** Counts one hit now; false when the window is already full (the extra message is dropped). */
  allow(key: number, now: Date): boolean
}

export function createRateLimiter(
  max: number = MESSAGE_RATE_MAX,
  windowMs: number = MESSAGE_RATE_WINDOW_MS,
): RateLimiter {
  const hits = new Map<number, number[]>()
  return {
    allow(key, now) {
      const t = now.getTime()
      const recent = (hits.get(key) ?? []).filter((h) => t - h < windowMs)
      if (recent.length >= max) {
        hits.set(key, recent)
        return false
      }
      recent.push(t)
      hits.set(key, recent)
      return true
    },
  }
}

/**
 * The guard for one thread message. The order is the order of design 6.4. A frozen talk answers
 * with one fixed note (the caller reads `frozen`); every other reason is silent.
 */
export function guardMessage(
  msg: GuardMessage,
  talk: NegotiationRow | null,
  settings: FoSettings,
  now: Date,
  rate?: RateLimiter,
): GuardReason {
  if (talk === null || talk.threadId === null || talk.threadId !== msg.threadId) return 'not_a_talk'
  // A teammate's message is ignored entirely, so nobody can "give him 20M" for the player.
  if (msg.senderPlayerId === null || msg.senderPlayerId !== talk.playerId) return 'not_the_player'
  if (talk.state === 'frozen') return 'frozen'
  if (!settings.talksOn) return 'switch_off'
  if (!MESSAGE_STATES.includes(talk.state)) return 'wrong_state'
  if (rate !== undefined && !rate.allow(talk.id, now)) return 'rate'
  return 'ok'
}

/** The guard for Accept and Not yet. The same order; no rate limit (a button cannot be typed fast). */
export function guardPress(
  press: GuardPress,
  talk: NegotiationRow | null,
  settings: FoSettings,
): GuardReason {
  if (talk === null) return 'not_a_talk'
  if (press.senderPlayerId === null || press.senderPlayerId !== talk.playerId) {
    return 'not_the_player'
  }
  if (talk.state === 'frozen') return 'frozen'
  if (!settings.talksOn) return 'switch_off'
  if (!PRESS_STATES.includes(talk.state)) return 'wrong_state'
  return 'ok'
}

/** The one log line of an ignored message: the thread id and the reason. Never text, never a user. */
export function ignoredLine(threadId: string, reason: GuardReason | 'busy'): string {
  return `[frontoffice] ignored message: thread ${threadId}: ${reason}`
}

/** One turn at a time per talk (design 6.4). A second message while a turn runs is dropped. */
export interface TurnLock {
  /** Runs `fn` unless a turn of this talk is running. The lock is released on error too. */
  run<T>(talkId: number, fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>
}

export function createTurnLock(): TurnLock {
  const busy = new Set<number>()
  return {
    async run(talkId, fn) {
      if (busy.has(talkId)) return { ran: false }
      busy.add(talkId)
      try {
        return { ran: true, value: await fn() }
      } finally {
        busy.delete(talkId)
      }
    },
  }
}
