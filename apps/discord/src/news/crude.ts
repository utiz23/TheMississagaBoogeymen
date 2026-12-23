import type { NewsFacts } from '@eanhl/db/news'
import { STRONG_WORDS, withoutSheetNames } from './fact-check.ts'

/**
 * Crude language in code (T5): the hard line (slurs) and rule C (no crude
 * quotes). Two lists, both short on purpose: the AI judge covers what a word
 * list cannot ("a bunch of slaves"); this is the cheap code layer that runs
 * first and that never needs a model call.
 *
 * - `slurHit`: a slur. This is a hard line: a message with a slur gets no
 *   reaction at all (press/hard-lines.ts).
 * - `crudeHit`: a slur, a strong word (`STRONG_WORDS` of the desk) or another
 *   crude word. Mild words (hell, damn, crap) are not crude: the reporters
 *   who swear mildly use them, and a player's mild word was always allowed in
 *   a quote (ruling 56).
 */

/** Letters a person swaps in to dodge a filter: 4 -> a, 0 -> o, and so on. */
const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '@': 'a',
  $: 's',
}

/**
 * Lower case, no accents, look-alike characters mapped, runs of one letter cut
 * to two. A look-alike is mapped only inside a word that also has a letter, so
 * a plain number ("455") never turns into a word.
 */
export function normalizeForFilter(text: string): string {
  const base = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\p{L}\p{N}@$]+/gu, (token) =>
      /[a-z]/.test(token) ? token.replace(/[01345@$]/g, (c) => LEET[c] ?? c) : token,
    )
  return base.replace(/([a-z])\1{2,}/g, '$1$1')
}

/** The same text with only letters (so "n.i.g.g.e.r" and "n i g g e r" become one run). */
function lettersOnly(text: string): string {
  return normalizeForFilter(text).replace(/[^a-z]/g, '')
}

/**
 * Obvious slurs, as word patterns on the normalised text. Kept compact:
 * the AI check covers the rest. Word-bounded, so a name that merely contains
 * the letters is not hit.
 */
const SLUR_WORDS =
  /\b(n+i+g+(?:e+r+|a+h?|u+h)s?|f+a+g+(?:o+t+)?s?|k+i+k+e+s?|s+p+i+c+k?s?|c+h+i+n+k+s?|w+e+t+b+a+c+k+s?|t+r+a+n+n+(?:y|ie)s?|r+e+t+a+r+d+(?:e+d+)?s?|d+y+k+e+s?|g+o+o+k+s?|c+o+o+n+s?|b+e+a+n+e+r+s?)\b/

/** The n-word and its stem, also with the letters spread out ("n i g g e r"). */
const SPREAD_SLUR = /nigg(?:er|a)/

/** True when `text` holds a slur (also leet speak and spread-out letters for the n-word). */
export function slurHit(text: string): boolean {
  const norm = normalizeForFilter(text)
  return SLUR_WORDS.test(norm) || SPREAD_SLUR.test(lettersOnly(text))
}

/** Crude words beyond the desk's strong words (STRONG_WORDS). */
const CRUDE_EXTRA =
  /\b(ass|asses|arse|arsehole|dumbass|jackass|dick|dicks|cock|cocks|piss\w*|slut\w*|whore\w*|douche\w*|cum|jizz\w*|tits?|boobs?|porn\w*|rape\w*|raping|molest\w*)\b/i

/** True when `text` has a slur, a strong word or another crude word. */
export function crudeHit(text: string): boolean {
  if (slurHit(text)) return true
  const norm = normalizeForFilter(text)
  return STRONG_WORDS.test(text) || STRONG_WORDS.test(norm) || CRUDE_EXTRA.test(norm)
}

/** Same, for a text that may print sheet names: a teammate's name that holds a crude word never counts. */
export function crudeHitOutsideNames(text: string, facts: NewsFacts): boolean {
  return crudeHit(withoutSheetNames(text, facts))
}

export const CRUDE_PROBLEM =
  'The text has crude language, a swear word or a slur. Rewrite it clean; never quote or hint at such words.'

// ── Crude quotes from #chel (story editor, Task 4) ──────────────────────────────────────────────
// A Discord writer (a wire reply) may quote a member's own #chel chat line as written, crude words
// included. Only a quote counts, only of a line the writer got, and only for crude words: a slur
// fails everywhere, also inside such a quote. Site writers never pass chat lines.

/** Text inside straight ("...") or curly (“...”) double quotes, on one line. */
const QUOTE_SPAN = /"([^"\n]*)"|\u201c([^\u201d\n]*)\u201d/g

/** The words of a text, lower case, with single spaces and a space at each end ("" when none). */
function wordRun(text: string): string {
  const words =
    text
      .replace(/\u2019/g, "'")
      .toLowerCase()
      .match(/[\p{L}\p{N}']+/gu) ?? []
  return words.length === 0 ? '' : ` ${words.join(' ')} `
}

/** A quote shorter than this many words counts only when it is a whole stored line. */
export const MIN_CHAT_QUOTE_WORDS = 4

/** The chat lines that have at least one word (empty and punctuation-only lines dropped). */
export function usableChatQuotes(chatQuotes: readonly string[]): string[] {
  return chatQuotes.filter((q) => wordRun(q) !== '')
}

/** True when `quote` (a word run) is a whole line, or at least 4 whole words of one line. */
function isChatQuote(quote: string, lines: readonly string[]): boolean {
  if (quote === '') return false
  const words = quote.trim().split(' ').length
  return lines.some((l) => l === quote || (words >= MIN_CHAT_QUOTE_WORDS && l.includes(quote)))
}

/**
 * The text with every quote of a stored chat line cut out. A quote counts when its words are the
 * whole line, or a run of at least 4 whole words of one line (case, spacing and punctuation
 * ignored). So one crude word lifted from a line ("fucking") is not a chat quote, and "ass" is never
 * a quote of "class". A quote of no stored line stays in the text.
 */
export function withoutChatQuotes(text: string, chatQuotes: readonly string[]): string {
  const lines = chatQuotes.map(wordRun).filter((l) => l !== '')
  if (lines.length === 0) return text
  return text.replace(QUOTE_SPAN, (span, straight?: string, curly?: string) =>
    isChatQuote(wordRun(straight ?? curly ?? ''), lines) ? ' X ' : span,
  )
}

/**
 * True when the text has a crude word outside every quote of a stored #chel chat line, or a slur
 * anywhere (a slur fails even inside such a quote). With no chat lines it is `crudeHit`.
 */
export function crudeOutsideChatQuotes(text: string, chatQuotes: readonly string[]): boolean {
  return slurHit(text) || crudeHit(withoutChatQuotes(text, chatQuotes))
}

/** `crudeOutsideChatQuotes` for a text that may print sheet names (as `crudeHitOutsideNames`). */
export function crudeOutsideNamesAndChatQuotes(
  text: string,
  facts: NewsFacts,
  chatQuotes: readonly string[],
): boolean {
  return (
    slurHit(withoutSheetNames(text, facts)) ||
    crudeHit(withoutSheetNames(withoutChatQuotes(text, chatQuotes), facts))
  )
}

/** The crude problem when the writer got chat lines: the word is outside a quote of one. */
export const CRUDE_CHAT_PROBLEM =
  'The text has crude language, a swear word or a slur outside a word-for-word quote of a #chel chat line (the whole line, or at least 4 words of it). Rewrite it clean; quote a #chel chat line only word for word, and never a slur.'
