import type { FoPressLevel } from '@eanhl/db/front-office'
import { lineProblems, type FoProblem, type FoProblemCode } from '../checks.ts'
import type { FoBotId } from '../config.ts'

/**
 * The text checks of a card-based reply (talk v3). They are the checks of every front office line
 * (`lineProblems` in checks.ts) with the list cut to what the operator kept on 2026-12-04 (additive
 * safety): nothing private, numbers only from the deals and the dossier, no text that binds, clean
 * language, the press levels, no stranger's name, no pay-for-points talk. The style rules of the
 * short writer lines (three sentences, no stat numbers, no four words of the player in a row) do
 * not apply: Ray must be able to answer an argument with the player's own numbers.
 */

export const REPLY_CHECK_CODES: readonly FoProblemCode[] = [
  'empty',
  'too_long',
  'too_many_sentences',
  'number_not_allowed',
  'money_not_allowed',
  'stat_number',
  'deal_claim',
  'approval_claim',
  'promise',
  'name_not_allowed',
  'crude',
  'mild',
  'private_word',
  'private_state',
  'per_point',
  'salary_mock',
  'mention',
  'refusal',
  'bunk_money',
  'scold_easy',
  'deals_below',
  'press_out',
]

export const REPLY_MAX_SENTENCES = 6
export const REPLY_MAX_CHARS = 900
export const SIDE_MAX_SENTENCES = 4
export const SIDE_MAX_CHARS = 500

/** Words about the cards and Ray's limit that a reply never says (besides checks.ts `PRIVATE_WORD`). */
const CARD_WORDS = /\b(?:maximum|max|task\s+card|dossier|journal|hard\s+limits?)\b/i

/** Money in a side line (Sully, Hal): they set no deal and name no amount. */
const SIDE_MONEY =
  /\$|\b(?:dollars?|million|thousand|grand|cap\s+hit)\b|\d\s?(?:m|mm|mil|k)\b|\b\d+\s*(?:-\s*)?(?:seasons?|years?|yrs?)\b/i

export interface ReplyContext {
  speaker: FoBotId
  /** Every number the reply may carry: the deals on the table, the asks, the dossier's numbers. */
  allowedNumbers: readonly number[]
  /** The player's names, and a teammate he named. */
  allowedNames: readonly string[]
  rosterNames: readonly string[]
  pressLevel: FoPressLevel
  /** The player's message: a name he typed is never said back. */
  playerText?: string
  /** The deals are in an earlier post: the reply must not say they are below. */
  dealsAbove?: boolean
}

const PRIVATE_MESSAGE =
  'The line uses a word about how the front office decides (for example "maximum", "range" or a word for your cards). Never mention that.'
const SIDE_MONEY_MESSAGE =
  'You never state an amount of money or a number of seasons. Leave every number of a deal to Ray.'

/** All problems of a reply; empty means it may be posted. */
export function replyProblems(text: string, ctx: ReplyContext): FoProblem[] {
  const side = ctx.speaker !== 'ray'
  const found = lineProblems(text, {
    allowedNumbers: ctx.allowedNumbers,
    allowedNames: ctx.allowedNames,
    rosterNames: ctx.rosterNames,
    dealSigned: false,
    maxSentences: side ? SIDE_MAX_SENTENCES : REPLY_MAX_SENTENCES,
    maxChars: side ? SIDE_MAX_CHARS : REPLY_MAX_CHARS,
    statNumbers: 'own',
    lenientStart: true,
    ownStats: ctx.allowedNumbers,
    speaker: ctx.speaker,
    pressLevel: ctx.pressLevel,
    ...(ctx.playerText === undefined ? {} : { playerText: ctx.playerText }),
    ...(ctx.dealsAbove === true ? { dealsAbove: true } : {}),
  }).filter((p) => REPLY_CHECK_CODES.includes(p.code))
  if (CARD_WORDS.test(text) && !found.some((p) => p.code === 'private_word'))
    found.push({ code: 'private_word', message: PRIVATE_MESSAGE })
  if (side && SIDE_MONEY.test(text) && !found.some((p) => p.code === 'money_not_allowed'))
    found.push({ code: 'money_not_allowed', message: SIDE_MONEY_MESSAGE })
  return found
}
