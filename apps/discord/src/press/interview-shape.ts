import type { NewsFacts } from '@eanhl/db/news'
import { numbersIn } from '../news/fact-check.ts'
import type { ScrumHistoryEntry } from './asker.ts'

/**
 * The shape of interview questions (task interview-quality, interview 7: four of six questions were
 * "X or Y?", and a follow-up joined two facts). Pure helpers: the either-or count and its cap, the
 * shape the next question should try, the guide lines of a follow-up, and the number check of a
 * follow-up (every number it restates comes from one fact of the sheet, or from the player's words).
 */

/** At most this many either-or questions ("X or Y?") in one interview. */
export const INTERVIEW_MAX_EITHER_OR = 2

/**
 * An either-or question: a sentence that ends in "?" and has an "or" in it, or "whether ... or".
 * It over-counts a little ("two or three games?"): the writer then varies more, never less.
 */
export function isEitherOr(question: string): boolean {
  const sentences = question.match(/[^.?!]*\?/g) ?? []
  return sentences.some((s) => /\bor\b/i.test(s)) || /\bwhether\b[^.?!]*\bor\b/i.test(question)
}

/** How many questions of the interview so far (follow-ups too) were either-or. */
export function eitherOrCount(history: readonly Pick<ScrumHistoryEntry, 'question'>[]): number {
  return history.filter((h) => isEitherOr(h.question)).length
}

/** The problem text when a new either-or question would pass the cap. */
export function eitherOrProblems(
  text: string,
  history: readonly Pick<ScrumHistoryEntry, 'question'>[],
): string[] {
  return isEitherOr(text) && eitherOrCount(history) >= INTERVIEW_MAX_EITHER_OR
    ? [
        `This is an either-or question ("X or Y?"), and the interview has already asked ${String(INTERVIEW_MAX_EITHER_OR)}. Ask an open question, a setup that invites a story, a stat to react to or a callback to his answer. Do not use "or" to offer two choices.`,
      ]
    : []
}

const SHAPES = [
  'an open question ("how", "what", "why", "walk me through"): no either-or',
  'a stat to react to: state one number from the sheet and ask what he makes of it',
  'a setup that invites a story ("take me back to ...", "what changed when ...")',
  'a look ahead: what comes next, what he wants, what the club needs',
  'a callback to something he said earlier in this interview, in his own words',
  'an open question about the club and the bigger picture',
] as const

/** The lines of the question prompt about shape: the either-or budget and a shape to try. */
export function shapeLines(history: readonly ScrumHistoryEntry[], position: number): string[] {
  const used = eitherOrCount(history)
  const left = Math.max(0, INTERVIEW_MAX_EITHER_OR - used)
  const hasAnswer = history.some((h) => h.answer !== null)
  // A callback needs an earlier answer; the first question tries an open shape.
  const pool = hasAnswer ? SHAPES : SHAPES.filter((s) => !s.startsWith('a callback'))
  const shape = pool[(Math.max(1, position) - 1) % pool.length] ?? SHAPES[0]
  return [
    `Either-or questions ("X or Y?") so far: ${String(used)} (the interview allows at most ${String(INTERVIEW_MAX_EITHER_OR)}). ${left === 0 ? 'This question must NOT be an either-or.' : 'Use one only if nothing else fits.'}`,
    `A shape to try for this question: ${shape}. Stay in your voice: a sharp reporter keeps the edge in the tone, not in an either-or.`,
  ]
}

/** The latest usable answer's follow-your-story instruction, when there is one. */
export const FOLLOW_STORY_LINE =
  'Read his last answer first. When it opened something new (a position change, a new role, a long time away, a teammate, a goal he is chasing), this question follows it with curiosity: ask him to tell it, before any challenge. A challenge may come one question later. Take the hockey side only (the move to defence, the time away from games, the comeback); never ask about an injury itself, health or real life.'

/** The guide lines of a follow-up (added to the judge's prompt). */
export const FOLLOW_UP_GUIDE: readonly string[] = [
  'Interview follow-up rules: (a) If his answer opened something new (a position change, a new role, time away, a teammate, a goal), the follow-up follows it with curiosity: ask him to tell it. A challenge can wait. Hockey side only: never ask about an injury itself, health or real life. (b) If the follow-up restates a number, take it from the fact sheet or from his own words, keep it with its own subject exactly as the sheet words it, and never join the numbers of two different facts (a goal streak and a shooting run are two facts). When unsure, quote no number. (c) Never put words in his mouth: a callback uses only what he said. (d) Avoid an either-or ("X or Y?") unless the request says one is still allowed.',
]

type Bundle = Set<number>

/**
 * The numbers that belong to one fact: for each object of the sheet, the numbers of its own direct
 * values and of its direct plain-object children (a game and its `team` line, a player line and its
 * season totals). A list item (a streak, a record, a thread) is a fact of its own. A bundle of fewer
 * than 2 numbers is dropped.
 */
export function numberBundles(facts: NewsFacts): Bundle[] {
  const out: Bundle[] = []
  const scalars = (o: object, into: Bundle): void => {
    for (const x of Object.values(o as Record<string, unknown>)) {
      if (typeof x === 'number' && Number.isFinite(x)) into.add(Math.abs(x))
      else if (typeof x === 'string') for (const n of numbersIn(x)) into.add(n)
    }
  }
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x)
    } else if (typeof v === 'object' && v !== null) {
      const own: Bundle = new Set()
      scalars(v, own)
      for (const x of Object.values(v as Record<string, unknown>)) {
        // The sheet's own top level is not one fact: only deeper objects merge their plain children.
        if (v !== facts && typeof x === 'object' && x !== null && !Array.isArray(x)) scalars(x, own)
        walk(x)
      }
      if (own.size >= 2) out.push(own)
    }
  }
  walk(facts)
  return out
}

/**
 * The number check of a follow-up: the numbers it restates (not 0 or 1, not the numbers of his own
 * answer) must all belong to ONE fact of the sheet. Two numbers from two facts is the mix-up of
 * interview 7 ("three games" of a goal streak next to "21 to 16" of one game's shots).
 */
export function followUpNumberProblems(
  followUp: string,
  answer: string,
  facts: NewsFacts,
): string[] {
  const his = numbersIn(answer)
  const restated = [...numbersIn(followUp)].filter((n) => n > 1 && !his.has(n))
  if (restated.length < 2) return []
  const fits = numberBundles(facts).some((b) => restated.every((n) => b.has(n)))
  return fits
    ? []
    : [
        `The follow-up puts numbers of different facts together (${restated.join(', ')}). Restate the numbers of ONE fact, with its own subject, or only his words.`,
      ]
}
