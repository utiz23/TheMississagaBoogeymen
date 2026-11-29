import { nightLabel } from '@eanhl/db/news'
import type { InterviewStore } from './interview-store.ts'

/**
 * Time-aware interviews (task interview-quality, interview 7: the questions came from a night three
 * weeks old and the reporter called it "tonight's sheet"). When the interview's night is older than
 * `STALE_NIGHT_DAYS`, the writer is told so, with the club's games since; it frames the interview as
 * an absence or a return and never says "tonight".
 */

/** A night older than this many days is "old": the interview is an absence or return story. */
export const STALE_NIGHT_DAYS = 7

export interface Absence {
  /** The night key of the player's last game (`YYYY-MM-DD`). */
  night: string
  /** Whole days from that night to now (Edmonton nights). */
  days: number
  /** The club's counted games on the nights after it; null when the count could not be read. */
  club: { games: number; wins: number; losses: number; otl: number } | null
}

const EDMONTON_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** The night key of a moment: nights run from 6 am to 6 am Edmonton time (`nightKeySql`). */
export function nightKeyOf(at: Date): string {
  return EDMONTON_DAY.format(new Date(at.getTime() - 6 * 3_600_000))
}

/** Whole days from the night `night` (`YYYY-MM-DD`) to the night of `now`. */
export function daysSinceNight(night: string, now: Date): number {
  const from = Date.parse(`${night}T00:00:00Z`)
  const to = Date.parse(`${nightKeyOf(now)}T00:00:00Z`)
  return Math.round((to - from) / 86_400_000)
}

/** The absence of a player whose night is old; null for a fresh night. */
export async function loadAbsence(
  st: Pick<InterviewStore, 'clubResultsAfterNight'>,
  night: string,
  now: Date,
): Promise<Absence | null> {
  const days = daysSinceNight(night, now)
  if (days <= STALE_NIGHT_DAYS) return null
  let club: Absence['club'] = null
  try {
    club = await st.clubResultsAfterNight(night)
  } catch {
    club = null
  }
  return { night, days, club }
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many)

/**
 * The time check as one desk note (a true fact; the review reads it as trusted material, and its
 * numbers are allowed in the question).
 */
export function absenceNote(a: Absence, name: string): string {
  const since =
    a.club === null || a.club.games === 0
      ? ''
      : ` Since then the club played ${String(a.club.games)} ${plural(a.club.games, 'game', 'games')} (${String(a.club.wins)}-${String(a.club.losses)}-${String(a.club.otl)}).`
  return `The night on the sheet, ${nightLabel(a.night)}, was ${String(a.days)} days ago, ${name}'s last game. It is not tonight.${since}`
}

/** The "when" line that replaces the sheet's "The night: ..." for an old night. */
export function absenceWhen(a: Absence): string {
  return `The night on the sheet: ${nightLabel(a.night)}, ${String(a.days)} days ago (not tonight).`
}

/** How to frame an interview on an old night (one prompt line). */
export function absenceFraming(): string {
  return 'Frame this interview as an absence or a return. The night on the sheet is old: never call it "tonight", "last night", "yesterday" or "this week"; say "your last game" or give its date. The season ("seasonTotals"), the career, the club records ("records") and the milestones lead; the old night is background (at most one question about it). Quote only numbers of the sheet and of this time check.'
}

/** The prompt block of an old night: the time check, then how to frame the interview. */
export function absenceLines(a: Absence, name: string): string[] {
  return [`Time check: ${absenceNote(a, name)}`, absenceFraming()]
}

/** Words that put an old night in the present. */
const NOW_WORDS =
  /\b(tonight|tonight's|last night|yesterday|this week|this morning|just now|today)\b/i

/** A problem when text about an old night talks as if it were now. */
export function nowWordProblems(text: string, absence: Absence | null | undefined): string[] {
  if (absence === null || absence === undefined) return []
  const m = NOW_WORDS.exec(text)
  return m === null
    ? []
    : [
        `The text says "${m[0]}", but the night on the sheet was ${String(absence.days)} days ago. Say "your last game" or give the date.`,
      ]
}

/** The facts the writer may quote besides the sheet: the time check's note text as a trusted desk note. */
export function absenceNotes(a: Absence | null | undefined, name: string): string[] {
  return a === null || a === undefined ? [] : [absenceNote(a, name)]
}
