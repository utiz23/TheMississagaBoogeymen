/**
 * The clock rules of the "who's ready to play tonight?" ping (task whos-ready-ping). Every time is
 * America/Edmonton (the operator's players; the container runs UTC). Pure: each function takes the
 * time as an argument, so a test can set any date, including one across a daylight saving change.
 */

export const READY_TZ = 'America/Edmonton'

/** Friday and Saturday only (operator, 2026-12-07). Day numbers: Sunday 0 ... Saturday 6. */
export const READY_NIGHTS: Readonly<Record<number, { name: string; startMin: number }>> = {
  // The usual first start of the night, from the play-times map (Friday 18:24, Saturday 18:51),
  // rounded up to the half hour. At this time the lineup card goes out with 4 players in.
  5: { name: 'Friday', startMin: 18 * 60 + 30 },
  6: { name: 'Saturday', startMin: 19 * 60 },
}

/** The ping is posted at 16:30 and never after 17:00 (the operator's window is 16:00 to 17:00). */
export const READY_POST_MIN = 16 * 60 + 30
export const READY_WINDOW_END_MIN = 17 * 60

/** Players in at once that send the lineup card without waiting for the start time. */
export const READY_ENOUGH = 5
/** Players in at the start time that still send the card. */
export const READY_MINIMUM = 4

/** Start time used for a ping posted on another day (a test or an odd night). */
const DEFAULT_START_MIN = 18 * 60 + 30
/** A ping posted late (a test) still waits this long for answers before the card decision. */
const GRACE_MS = 30 * 60_000

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export interface LocalParts {
  /** `YYYY-MM-DD` in Edmonton time. */
  ymd: string
  /** Sunday 0 ... Saturday 6. */
  weekday: number
  /** Minutes since local midnight. */
  minutes: number
}

const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: READY_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

/** The Edmonton date, weekday and minute of the day of an instant. */
export function localParts(at: Date): LocalParts {
  const p: Record<string, string> = {}
  for (const part of FORMAT.formatToParts(at)) p[part.type] = part.value
  const weekday = WEEKDAY_INDEX[p['weekday'] ?? '']
  if (weekday === undefined) throw new Error('ready time: unknown weekday')
  return {
    ymd: `${p['year'] ?? ''}-${p['month'] ?? ''}-${p['day'] ?? ''}`,
    weekday,
    minutes: Number(p['hour']) * 60 + Number(p['minute']),
  }
}

/** The usual start as words for the ping: "6:30" (Friday), "7:00" (Saturday); 6:30 on another day. */
export function startTimeText(weekday: number): string {
  const start = READY_NIGHTS[weekday]?.startMin ?? DEFAULT_START_MIN
  const h = Math.floor(start / 60) % 12 === 0 ? 12 : Math.floor(start / 60) % 12
  return `${String(h)}:${String(start % 60).padStart(2, '0')}`
}

export const weekdayName = (weekday: number): string => WEEKDAYS[weekday] ?? 'Tonight'

/** `HHMM` of a minute of the day, for a key. */
export const hhmm = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`

/**
 * The night the scheduled ping is due for now, or null. Due = a Friday or Saturday, from 16:30 up
 * to (not including) 17:00 Edmonton time. The window end is a hard stop: a service that was down
 * from 16:30 to 17:00 posts nothing that night (a late ping would break the operator's window).
 */
export function scheduledNight(now: Date): { ymd: string; weekday: number } | null {
  const p = localParts(now)
  if (READY_NIGHTS[p.weekday] === undefined) return null
  if (p.minutes < READY_POST_MIN || p.minutes >= READY_WINDOW_END_MIN) return null
  return { ymd: p.ymd, weekday: p.weekday }
}

/**
 * Has the card decision time of a ping come? It is the usual start of the posting day (Friday
 * 18:30, Saturday 19:00; 18:30 on another day) and at least 30 minutes after the post.
 */
export function cardTimeReached(now: Date, postedAt: Date): boolean {
  const posted = localParts(postedAt)
  const start = READY_NIGHTS[posted.weekday]?.startMin ?? DEFAULT_START_MIN
  const here = localParts(now)
  const afterStart = here.ymd > posted.ymd || (here.ymd === posted.ymd && here.minutes >= start) // ISO dates sort as text
  return afterStart && now.getTime() >= postedAt.getTime() + GRACE_MS
}

export type CardDecision = 'post' | 'wait' | 'too_few'

/**
 * What to do with the lineup card. 5 or more in: post now. Before the start time: wait. From the
 * start time: post with 4 or more, else stop (nothing more is posted). Pure.
 */
export function cardDecision(inCount: number, now: Date, postedAt: Date): CardDecision {
  if (inCount >= READY_ENOUGH) return 'post'
  if (!cardTimeReached(now, postedAt)) return 'wait'
  return inCount >= READY_MINIMUM ? 'post' : 'too_few'
}
