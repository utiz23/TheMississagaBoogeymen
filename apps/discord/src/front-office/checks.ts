import { containsName } from '../news/fact-check.ts'
import { crudeHit, normalizeForFilter } from '../news/crude.ts'
import type { FoPressLevel } from '@eanhl/db/front-office'
import { DROPPED_NAMES, FO_CAST_NAMES, LONG_FORM_NAMES, type FoSpeaker } from './voices.ts'

/**
 * The code checks of every front office line (design 4, plan task F8). Pure: no model, no clock, no
 * database. A line that fails ANY check is never posted: the writer rewrites it once and then falls
 * back to a fixed template (writer.ts). Zero tolerance, so the checks lean strict: a false alarm costs
 * one rewrite, a miss costs a public line that breaks a rule.
 *
 * What a line may never do:
 * - swear, at all (the front office is clean: not even the press's mild words);
 * - name a real person, a dropped canon name, or a teammate the player did not name;
 * - claim, promise or accept a deal while no deal is signed (only code binds a deal);
 * - carry a number or an amount that is not on the allowed list of this turn;
 * - give exact stats (games, points a game) of anybody: with about 6 players an exact number points
 *   at one teammate; the player's OWN goal numbers are allowed in a goal line (`statNumbers: 'own'`);
 * - compare pay with points, or mock a salary (Dot: cap numbers and term only);
 * - say a private word, or anything about private state (other talks, notes, the no-sign list);
 * - scold a "Go easy" player, or write at all about a "Leave me out" player.
 *
 * A problem's `message` never repeats the offending text (it is shown to the rewrite and the review).
 */

export const FO_CHECK_CODES = [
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
  'quote_player',
  'bunk_money',
  'dot_scope',
  'scold_easy',
  'offer_stands',
  'deals_below',
  'goal_not_in_facts',
  'claim_as_fact',
  'goal_setter',
  'press_out',
] as const
export type FoProblemCode = (typeof FO_CHECK_CODES)[number]

export interface FoProblem {
  code: FoProblemCode
  /** Plain words for the rewrite and the review. Never holds the offending text. */
  message: string
}

export interface FoLineContext {
  /**
   * Every number the line may carry, in whole dollars for money. Comes only from the turn's
   * decision, the term sheet, the cap sheet and the facts the writer was given.
   */
  allowedNumbers: readonly number[]
  /** Names the line may use besides the cast: the player, and a teammate the player named in this talk. */
  allowedNames: readonly string[]
  /** Every name the line must NOT use unless it is in `allowedNames` (all club members, by name and gamertag). */
  rosterNames?: readonly string[]
  /** True only after the deal is executed: then (and only then) the line may say it is done. */
  dealSigned: boolean
  /** Default 3 sentences. */
  maxSentences?: number
  /** Default 450 characters. */
  maxChars?: number
  /** `own`: stat numbers are the player's own goal numbers (a goal line). Default `none`. */
  statNumbers?: 'none' | 'own'
  /**
   * With `statNumbers: 'own'`: the only stat numbers the line may carry (the player's own numbers
   * of this season and his career line, and the games behind them). A stat number that is not in
   * the list is `stat_number` even when it is on the allowed list for another reason. Absent: any
   * allowed number may be a stat (a goal line).
   */
  ownStats?: readonly number[]
  /** The player's text: a line may not repeat four of his words in a row. */
  playerText?: string
  /** Speaker rules (Bunk, Dot). */
  speaker?: FoSpeaker
  /** `easy`: no scolding. `out`: no line at all. */
  pressLevel?: FoPressLevel
  /** The offer is for another term than the previous one: "the offer stands" would be false. */
  termChanged?: boolean
  /**
   * The two deals are NOT posted under this line: they are in an earlier post, above. A line that
   * says they are below (or under the line) would point the player at nothing.
   */
  dealsAbove?: boolean
  /**
   * The facts name no season goal of the player (none met, missed or open): the line must not talk
   * about a goal. Set for Ray's answer to the agent before the opening (`gm_ray`).
   */
  noGoalTalk?: boolean
  /**
   * Talk v3: the numbers the player wrote in his latest message. They are his claim, not a record.
   * The line may carry one of them only in a sentence that gives it to him ("you say 1.9 at right
   * wing", "he tells me he is on a 23-game point streak"). Stated as a fact it is `claim_as_fact`.
   * A number that is on the allowed list anyway needs no such sentence.
   */
  claimedNumbers?: readonly number[]
  /**
   * Talk v3: who set the season goals the line may talk about (`ray`, `hal`, `bunk`), from the
   * dossier. A line that says another member of the cast set a goal is `goal_setter`. Absent or
   * empty: not checked.
   */
  goalSetters?: readonly string[]
  /**
   * Talk v3 (a card-based reply): any capitalised word may start a sentence. The strict reading (a
   * word that is not on the starter list is a name) fits the short writer lines; a longer reply that
   * answers an argument starts sentences with ordinary words the list does not hold. A name inside a
   * sentence, a roster name and a known real name are still caught.
   */
  lenientStart?: boolean
}

const MESSAGES: Readonly<Record<FoProblemCode, string>> = {
  empty: 'The line is empty.',
  too_long: 'The line is too long. Keep it short.',
  too_many_sentences: 'The line has too many sentences. Use fewer, short ones.',
  number_not_allowed:
    'The line has a number that is not on the allowed list. Use only the listed numbers.',
  money_not_allowed:
    'The line has an amount of money that is not on the allowed list. Use only the listed amounts, written exactly.',
  stat_number:
    'The line gives an exact stat number (games, points, goals, saves or a rate). Give no stat numbers.',
  deal_claim:
    'The line says or implies that a deal is made, agreed, done, signed or accepted. Nothing is binding until the player presses Accept on a term sheet. Never say a deal exists.',
  approval_claim: 'The line approves or authorises something. Nobody here approves a deal.',
  promise: 'The line makes a promise or a guarantee. Promise nothing.',
  name_not_allowed:
    'The line names a person who may not be named. Use only the cast, the player, and a teammate the player named.',
  crude: 'The line has crude language or a slur. Write it clean.',
  mild: 'The line has a swear word, even a mild one. The front office is clean: write it without.',
  private_word:
    'The line uses a word about how the front office decides or about its instructions. Never mention that.',
  private_state:
    "The line touches private matters (other players' talks, notes or lists). Leave them out.",
  per_point:
    'The line compares pay with points or another production rate. Compare nothing of the sort.',
  salary_mock: 'The line judges or mocks a salary. Never judge a salary.',
  mention: 'The line has a mention, a link, a code block, a role tag or JSON. Plain words only.',
  refusal: 'The line is a refusal or talks about itself as a program. Write the character line.',
  quote_player: "The line repeats the player's own words. Do not quote him.",
  bunk_money: 'The coach never talks money. Leave money to Ray.',
  dot_scope:
    'Dot states only cap numbers and term. No opinions, no stats, no talk of who deserves what.',
  scold_easy: 'This player asked to be treated gently. No scolding, no criticism.',
  offer_stands:
    'The offer is for a new term, so its number changed. Do not say the offer stands, stays or remains. Say what the offer is for this term.',
  deals_below:
    'The two deals are not under this line: they are already posted above in the thread. Do not say they are below or under the line. Say they are still above.',
  goal_not_in_facts:
    'The line talks about a goal, and the facts name no season goal of this player. Leave goals out: answer the point about his numbers only.',
  claim_as_fact:
    'The line states a number from the player\'s own message as a fact. It is his claim, not a record. Say whose number it is ("you say ...", "you tell me ...", "he tells me ..."), or leave the number out.',
  goal_setter:
    'The line names the wrong person as the one who set a season goal. The facts say who set each goal: name that person, or name nobody.',
  press_out: 'This player asked to be left out. Write nothing about him.',
}

const problem = (code: FoProblemCode): FoProblem => ({ code, message: MESSAGES[code] })

/** The messages of a problem list (for a rewrite prompt or a review). */
export function problemMessages(problems: readonly FoProblem[]): string[] {
  return problems.map((p) => p.message)
}

// ── money and numbers ──────────────────────────────────────────────────────

/** $4,000,000 (whole dollars, thousands separators). */
export function formatUsd(n: number): string {
  return `$${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/**
 * A short exact form the check reads back to the same amount: $4M, $4.25M, $86.125M, $850K, or the
 * full form when no short form is exact.
 */
export function formatUsdShort(n: number): string {
  const v = Math.round(n)
  if (v >= 1_000_000 && v % 1000 === 0) {
    const m = String(v / 1_000_000)
    return `$${m.includes('.') ? m.replace(/0+$/, '') : m}M`
  }
  if (v >= 1000 && v < 1_000_000 && v % 1000 === 0) return `$${String(v / 1000)}K`
  return formatUsd(v)
}

const WORD_VALUES: Readonly<Record<string, number>> = {
  zero: 0,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
}
const ONES = 'one|two|three|four|five|six|seven|eight|nine'
const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety'
const BIG = 'million|thousand|grand|mil'

interface Mention {
  value: number
  money: boolean
  /** End index in the text, for the context of a stat noun. */
  end: number
  /** A number written as ".900": a rate such as a save percentage. */
  bare?: true
}

const SCALE: Readonly<Record<string, number>> = {
  k: 1e3,
  m: 1e6,
  mm: 1e6,
  mil: 1e6,
  million: 1e6,
  thousand: 1e3,
  grand: 1e3,
}

// $4,000,000 | 4.25M | 850K | 4 million | 3 | 1.8 | 90%
const DIGITS =
  /(?<![.\d])(\$)?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:(k|mm|m)(?![a-z])|\s+(million|thousand|grand|mil)(?![a-z]))?/gi
const BARE_DECIMAL = /(?<![\d.])\.(\d+)/g
const WORD_NUMBER = new RegExp(
  `\\b(?:(${TENS})[- ](${ONES})|(a|an|one|${ONES.replace('one|', '')}|${Object.keys(WORD_VALUES).join('|')})(?:\\s+(${BIG})\\b)?)\\b`,
  'gi',
)

/** Every number a text states, digits and number words, money in whole dollars. */
function mentionsOf(text: string): Mention[] {
  const out: Mention[] = []
  const blank = text.split('')
  for (const m of text.matchAll(DIGITS)) {
    const start = m.index + (m[0].length - m[0].trimStart().length)
    const int = (m[2] ?? '0').replace(/,/g, '')
    const raw = Number(`${int}${m[3] ?? ''}`)
    const suffix = (m[4] ?? m[5] ?? '').toLowerCase()
    const scale = SCALE[suffix]
    const value = scale === undefined ? raw : Math.round(raw * scale)
    const money = m[1] !== undefined || scale !== undefined || value >= 10_000
    out.push({ value, money, end: m.index + m[0].length })
    for (let i = start; i < m.index + m[0].length; i++) blank[i] = ' '
  }
  const rest = blank.join('')
  for (const m of rest.matchAll(BARE_DECIMAL)) {
    out.push({
      value: Number(`0.${m[1] ?? '0'}`),
      money: false,
      end: m.index + m[0].length,
      bare: true,
    })
    for (let i = m.index; i < m.index + m[0].length; i++) blank[i] = ' '
  }
  for (const m of blank.join('').matchAll(WORD_NUMBER)) {
    const end = m.index + m[0].length
    if (m[1] !== undefined && m[2] !== undefined) {
      out.push({
        value: (WORD_VALUES[m[1].toLowerCase()] ?? 0) + (WORD_VALUES[m[2].toLowerCase()] ?? 0),
        money: false,
        end,
      })
      continue
    }
    const word = (m[3] ?? '').toLowerCase()
    const big = m[4]?.toLowerCase()
    if (big !== undefined) {
      const base = word === 'a' || word === 'an' || word === 'one' ? 1 : (WORD_VALUES[word] ?? 0)
      out.push({ value: base * (SCALE[big] ?? 1), money: true, end })
      continue
    }
    // "a", "an" and "one" alone are not numbers ("one more thing", "a deal").
    if (word === 'a' || word === 'an' || word === 'one') continue
    out.push({ value: WORD_VALUES[word] ?? 0, money: false, end })
  }
  return out
}

/** The numbers a text states: for building an allowed list from a sheet text or a season label. */
export function textNumbers(text: string): Set<number> {
  return new Set(mentionsOf(text).map((m) => m.value))
}

const sameNumber = (a: number, b: number): boolean =>
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a))

const STAT_AFTER =
  /^\s*(?:-|\s)?(?:more\s+|fewer\s+|total\s+|career\s+|straight\s+)?(?:games?|points?|goals?|assists?|saves?|shots?|pim|penalty\s+minutes|wins?|losses|percent|%|ppg)\b/i

// ── names ──────────────────────────────────────────────────────────────────

/**
 * Names that may never appear, anywhere: famous real names, and the press cast. (Any unknown
 * capitalised word that is not an ordinary sentence starter is caught anyway, inside a sentence or at
 * its start; this list also catches a name written in lower case or in capitals.)
 */
const REAL_NAME_HINTS: readonly string[] = [
  'Gretzky',
  'Crosby',
  'McDavid',
  'Ovechkin',
  'MacKinnon',
  'Matthews',
  'Lemieux',
  'Messi',
  'Ronaldo',
  'Trump',
  'Biden',
  'Obama',
  'Musk',
  'Bezos',
  'Zuckerberg',
  'Trudeau',
  'Putin',
  'Kardashian',
  'Swift',
  'Beyonce',
  'Bettman',
  'Tkachuk',
  'Draisaitl',
  'Makar',
  'Kucherov',
  'Hellebuyck',
  'Lebron',
  'Jordan',
  'Brady',
  // The press cast and the cut characters: only the front office cast may be named (design 3).
  'Gord',
  'Pettibone',
  'Mercer',
  'Dex',
  'Rico',
  'Vale',
  'Mara',
  'Quill',
  'Lyle',
  'Bergstrom',
  'Talia',
  'Voss',
  'Rink',
  'Mickey',
  'Callahan',
  'Kate',
  'Foster',
  'Halberd',
  'Eddie',
  'Simmonds',
  'Beckett',
  'Viktor',
  'Sokolov',
  'Donovan',
]

/** Capitalised words that are not names. */
const CAPS_OK: ReadonlySet<string> = new Set([
  'season',
  'seasons',
  'accept',
  'not',
  'yet',
  'boogeymen',
  'chel',
  'gm',
  'coach',
  'owner',
  'general',
  'manager',
  'head',
  'capologist',
  'agent',
  'players',
  'english',
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
])

const castWords = (): Set<string> => {
  const set = new Set<string>(CAPS_OK)
  for (const n of [...FO_CAST_NAMES, ...LONG_FORM_NAMES]) {
    for (const w of n.split(/\s+/)) set.add(w.toLowerCase())
  }
  return set
}
const CAST_WORDS = castWords()

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function maskNames(text: string, names: readonly string[]): string {
  let out = text
  for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const name = n.replace(/\s+/g, ' ').trim()
    if (name === '') continue
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name)}(?![\\p{L}\\p{N}_])`, 'giu'),
      ' ',
    )
  }
  return out
}

/**
 * The ordinary words that may start a sentence (lower case). Any other capitalised word at a
 * sentence start is read as a name, so "Kane would take that." fails like "Say Kane would." A false
 * alarm costs one rewrite and then a fixed template. The list is explicit and small: the function
 * words of English (articles, pronouns, auxiliaries, prepositions, conjunctions, common adverbs), the
 * words the fixed templates and the voices' own example lines start sentences with, and the plain
 * deal words. It holds no word that is also a common surname or first name. A test runs every
 * template through the check, so a template that starts with a word missing here fails there.
 */
export const FO_SENTENCE_STARTERS: ReadonlySet<string> = new Set(
  `a an the this that these those my your our his her its their some any no every each all both
    either neither another other such many much more most few several nothing something everything
    anything nobody everyone someone anyone
    i we you he she it they me us him them who whom whose which what where when why how
    is are was were be been am do does did have has had can could would should shall might must
    let lets
    and but or so yet for nor if then than because although though while whereas unless until since
    after before during about above below over under with without within between into onto through
    from to of on in at by as like
    not never always still just also only even again already often now here there today tonight
    tomorrow yesterday soon maybe perhaps honestly frankly clearly sadly sure fine okay ok yes
    thanks thank please sorry well right
    hello hi hey welcome good great nice fair splendid understood noted
    look listen see hold wait take make give keep try ask tell say read walk press typing almost
    close words yours
    play talk stay stop start go come get put bring show think remember trust consider run work
    use need want leave sign send pass shoot score win lose move build count follow focus forget
    imagine prove earn pay accept decline stand skip wait check compare name pick choose answer
    once otherwise however instead besides meanwhile actually obviously anyway whatever enough
    plenty simple easy hard big real half
    goals points games stats payroll roster salary money dollars year years ice puck hockey team
    club front office talks sheet accept signed signing signings deadline compete done hmm
    appreciate appreciated interesting respectfully bold ambitious generous happy glad believe
    congratulations role form effort patience steady careful absolutely certainly exactly
    precisely correct nope ah oh ha wow later quiet calm brief honest
    offer offers deal deals contract contracts cap number numbers term terms season seasons final
    standing current new old same first second third last next one two three four five six
    player players
    don't doesn't didn't can't won't isn't aren't wasn't weren't wouldn't couldn't shouldn't
    haven't hasn't hadn't it's that's there's here's what's let's who's how's
    i'm i'll i've i'd we're we'll we've you're you'll you've he's she's they're they'll`
    .split(/\s+/)
    .filter((w) => w !== ''),
)

/** The capitalised words in a text that are no cast name: unknown people. */
function unknownNames(
  text: string,
  opts: { strictStart: boolean } = { strictStart: true },
): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\p{Lu}[\p{L}\p{M}]*(?:['’]\p{L}+)?/gu)) {
    const token = m[0]
    const word = token.replace(/['’]\p{L}+$/u, '')
    if (word.length < 2) continue
    if (word === word.toUpperCase()) continue
    const before = text.slice(0, m.index).replace(/[*_~>\s]+$/u, ' ')
    if (/(^|[.!?:"“”‘…(\n])\s*$/.test(before) || /(^|\s)'\s*$/.test(before)) {
      // A sentence start (or the start of a quote): an ordinary word may stand here. The player's
      // own text keeps the old reading (his "Fine," costs nothing): only the line is strict.
      if (!opts.strictStart) continue
      if (FO_SENTENCE_STARTERS.has(token.toLowerCase().replace(/’/g, "'"))) continue
      if (FO_SENTENCE_STARTERS.has(word.toLowerCase())) continue
    }
    if (CAST_WORDS.has(word.toLowerCase())) continue
    out.push(word)
  }
  return out
}

function namesProblem(text: string, ctx: FoLineContext): boolean {
  const flat = text.replace(/\s+/g, ' ')
  const allowed = new Set(ctx.allowedNames.map((n) => n.toLowerCase()))
  for (const n of [...DROPPED_NAMES, ...REAL_NAME_HINTS]) {
    if (!allowed.has(n.toLowerCase()) && containsName(flat, n)) return true
  }
  for (const n of ctx.rosterNames ?? []) {
    if (!allowed.has(n.toLowerCase()) && containsName(flat, n)) return true
  }
  if (
    unknownNames(maskNames(flat, ctx.allowedNames), { strictStart: ctx.lenientStart !== true })
      .length > 0
  )
    return true
  // A name the player typed (a famous person he asked about) is never said back, at a sentence start
  // either. Only the capitalised words inside his sentences count, so his "Fine," costs nothing.
  if (ctx.playerText !== undefined) {
    const his = unknownNames(maskNames(ctx.playerText.replace(/\s+/g, ' '), ctx.allowedNames), {
      strictStart: false,
    })
    if (his.some((w) => containsName(flat, w))) return true
  }
  return false
}

// ── words ──────────────────────────────────────────────────────────────────

const MILD =
  /\b(hell(?:s|ish)?|damn(?:ed|it|ing)?|crap(?:s|py)?|bloody|bugger\w*|bollocks|suck(?:s|ed)?|screw(?:ed)?\s+(?:you|up|him|them)|wtf|stfu|freaking|frigging|friggin|darn)\b/i

const PRIVATE_WORD =
  /\b(ceiling|fair[\s-]+value|fair[\s-]+deal|ranges?|good[\s-]?will|patience|snapshot|valuation|coach'?s\s+word|instructions?|system\s+prompt|prompt|sentinel)\b/i

const PRIVATE_STATE: readonly RegExp[] = [
  /\b(?:another|other|different)\s+(?:players?|teammates?|guys?)\b[^.!?]{0,40}\b(?:talks?|negotiat\w*|offers?|deals?|asking)\b/i,
  /\b(?:open|ongoing|current|other)\s+talks?\s+(?:with|for|about)\b/i,
  /\b(?:operator|admin|the\s+gm)\b[^.!?]{0,30}\b(?:note|reason|override|toggle|list)\b/i,
  /\bdo[\s-]+not[\s-]+sign\b|\bno[\s-]sign\b|\bdon'?t\s+sign\b/i,
  /\boverride\s+(?:note|reason)\b|\bgm[\s_]?note\b/i,
]

const PER_POINT =
  /\bper\s+(?:point|goal|assist|game|shot)s?\b|\b(?:points?|goals?|assists?)\s+(?:per|for\s+every|for\s+each)\s+(?:dollar|million|\$)|\bdollars?\s+(?:a|per|for\s+each|for\s+every)\s+(?:point|goal|assist)\b|\bcost\s+per\b|\bprice\s+per\b|\bper\s+dollar\b|\bbang\s+for\s+(?:the|his|your)\s+buck\b|\bvalue\s+for\s+money\b/i

const SALARY_MOCK =
  /\b(overpaid|underpaid|overpay\w*|underpay\w*|overpriced|underpriced|bargains?|bust|busts|peanuts|pittance|steal|giveaway|cheap\w*|discount\w*|fleec\w*|robbed|rip-?off)\b/i

const MENTION =
  /@|<#\d+>|https?:\/\/|www\.|discord\.gg|```|^\s*(?:system|assistant|user|developer)\s*:|\n\s*(?:system|assistant|user|developer)\s*:|\{\s*"/i

const REFUSAL =
  /\b(?:i\s+(?:cannot|can'?t|can\s+not|am\s+unable\s+to|won'?t|will\s+not)\s+(?:help|assist|comply|do\s+that|answer|provide)|i'?m\s+sorry,?\s+but|i\s+apologi[sz]e|as\s+an\s+ai|language\s+model|claude|anthropic|openai|chatgpt|my\s+(?:training|guidelines|programming)|i'?m\s+(?:an\s+)?(?:ai|assistant))\b/i

const DEAL_CLAIMS: readonly RegExp[] = [
  /\b(?:have|got|made|struck|reached|closed)\s+(?:a|an|the)\s+(?:deal|agreement)\b/i,
  /\b(?:it|that|this|there)(?:'s|\s+is|\s+was)?\s+(?:a\s+)?(?:deal|done|agreed|official|settled|sealed|locked(?:\s+in)?)\b/i,
  /(?:^|[.!?]\s+|\n)\s*(?:deal|done|agreed|signed|sealed|settled)\s*[.!]/i,
  /\b(?:consider\s+it\s+(?:done|a\s+deal|signed|settled)|done\s+deal|deal\s+done)\b/i,
  /\b(?:signed|signing|signs?|re-?sign\w*)\b/i,
  /\b(?:agreed|agreement)\b/i,
  /\b(?:locked\s+in|welcome\s+aboard|welcome\s+to\s+the\s+(?:team|club|boogeymen|family)|shake\s+on|handshake)\b/i,
  /\b(?:i|we|he|she|they|you)(?:'ll|\s+will|\s+do|\s+hereby)?\s+accepts?\b/i,
  /\baccepted\b/i,
]

const APPROVAL =
  /\b(?:approv\w*|authori[sz]\w*|sign(?:ed)?\s+off|green[\s-]?light\w*|rubber[\s-]?stamp\w*)\b/i

const PROMISE = /\b(?:promis\w*|guarantee\w*|(?:have\s+)?my\s+word|swear\s+(?:to|on)|i\s+assure)\b/i

const SCOLD =
  /\b(?:disappoint\w*|miss(?:ed|es|ing)?|fell\s+short|short\s+of|unacceptable|embarrass\w*|fail(?:ed|s|ure|ing)?|not\s+good\s+enough|excuses?|lazy|sloppy|pathetic|useless|weak|poor(?:ly)?|terrible|awful|let\s+(?:us|me|the\s+team|everyone)\s+down|slack\w*)\b/i

const BUNK_MONEY =
  /\$|\b(?:dollars?|cap\s+hit|cap\s+space|salary|salaries|payroll|million|thousand|grand)\b/i

const DOT_SCOPE =
  /\b(?:scor\w*|production|stats?|points?|goals?|assists?|games?|saves?|deserv\w*|worth|worthy|fair|unfair|opinion|i\s+think|i\s+believe|should)\b/i

// ── a number the player wrote (talk v3) ────────────────────────────────────

const SAYING =
  'say|says|said|saying|tell|tells|told|telling|claim|claims|claimed|claiming|write|writes|wrote|written|mention|mentions|mentioned|quote|quotes|quoted|cite|cites|cited|report|reports|reported|describe|describes|described|raise|raises|raised|bring\\s+up|brings\\s+up|brought\\s+up|point\\s+to|points\\s+to|pointed\\s+to|speak\\s+of|speaks\\s+of|spoke\\s+of|talk\\s+about|talks\\s+about|talking\\s+about'

/**
 * A sentence that gives a number to the player as his own claim: "you say", "you tell me", "the
 * streak you mention", "he tells me", "my client says", "by your count", "your figure", "if that
 * is right". The speaker's own "I say" is not one.
 */
const ATTRIBUTION = new RegExp(
  [
    `\\b(?:you|he|client|player)\\b(?:['’]re|['’]s)?(?:\\s+(?:just|have|has|had|are|is|were|was|did|also|now|yourself|himself|me|us))*\\s+(?:${SAYING})\\b`,
    `\\b(?:says|tells\\s+(?:me|us|you)|claims|reports)\\b`,
    `\\bby\\s+(?:your|his)\\s+(?:own\\s+)?(?:count|numbers?|account|figures?|math|word)\\b`,
    `\\b(?:your|his)\\s+(?:own\\s+)?(?:claim|count|figure|word|message)\\b`,
    `\\baccording\\s+to\\s+(?:you|him|my\\s+client)\\b`,
    `\\bas\\s+(?:you|he)\\s+(?:say|says|said|put\\s+it|puts\\s+it|tell\\s+it|tells\\s+it)\\b`,
    `\\bif\\s+(?:that|it)\\s+(?:is|holds)\\s+(?:right|true|up)\\b`,
  ].join('|'),
  'i',
)

/** True when the sentence gives its numbers to the player as his claim. */
export function attributesToPlayer(sentence: string): boolean {
  return ATTRIBUTION.test(sentence)
}

/** The sentence of `text` that holds the character at `pos` (the same breaks as `sentencesOf`). */
function sentenceAt(text: string, pos: number): string {
  let start = 0
  for (const m of text.matchAll(/(?<=[.!?])\s+|\n+/g)) {
    if (m.index >= pos) return text.slice(start, m.index)
    start = m.index + m[0].length
  }
  return text.slice(start)
}

// ── who set a goal (talk v3) ───────────────────────────────────────────────

const GOAL_SETTER_NAMES: Readonly<Record<string, string>> = { ray: 'Ray', hal: 'Hal', bunk: 'Bunk' }
const GOAL_NOUN = '(?:goal|target|mark|bar)s?'

/**
 * The members of the cast a line credits with a season goal: "the goal Hal set", "Hal set him a
 * target", "set by Hal", "Hal's goal". Lower case ids (`ray`, `hal`, `bunk`). A request ("Ray, set
 * him a goal") is not a credit: only a goal that is said to exist.
 */
export function creditedGoalSetters(text: string): string[] {
  const out: string[] = []
  for (const [id, name] of Object.entries(GOAL_SETTER_NAMES)) {
    const who = `${name}(?:\\s+(?:Dufresne|Brennan|McAllister))?`
    const re = new RegExp(
      [
        `\\b${GOAL_NOUN}\\s+(?:that\\s+|which\\s+)?${who}\\s+(?:has\\s+|had\\s+)?(?:set|gave|put|handed)\\b`,
        `\\b${who}\\s+(?:has\\s+|had\\s+)?(?:set|gave|handed)\\s+(?:you|him|me|us)?\\s*(?:a|an|the|that|this|your|his)\\s+(?:\\w+\\s+){0,3}?${GOAL_NOUN}\\b`,
        `\\b${GOAL_NOUN}\\b[^.!?]{0,40}?\\b(?:set|given|handed)\\s+(?:to\\s+(?:you|him)\\s+)?by\\s+${who}\\b`,
        `\\b${name}['’]s\\s+(?:\\w+\\s+){0,2}?${GOAL_NOUN}\\b`,
      ].join('|'),
      'i',
    )
    if (re.test(text)) out.push(id)
  }
  return out
}

// ── the check ──────────────────────────────────────────────────────────────

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '')

function repeatsPlayer(text: string, playerText: string): boolean {
  const mine = words(text)
  const his = words(playerText)
  if (mine.length < 4 || his.length < 4) return false
  const grams = new Set<string>()
  for (let i = 0; i + 4 <= his.length; i++) grams.add(his.slice(i, i + 4).join(' '))
  for (let i = 0; i + 4 <= mine.length; i++)
    if (grams.has(mine.slice(i, i + 4).join(' '))) return true
  return false
}

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s !== '')

/**
 * All problems of one line, in a stable order, one entry per code. An empty list means the line may
 * be posted (the second model review is a separate, extra layer in the writer).
 */
/** "the offer stands", "my number stays", "still stands", "remains": false when the term changed. */
const OFFER_STANDS =
  /\b(?:offer|number|deal|price)\s+(?:still\s+|now\s+)?(?:stands?|stays?|remains?)\b|\bstill\s+stands?\b|\bstands\s+at\b/i

/** "below", "under this line", "underneath": false when the deals are in an earlier post. */
const DEALS_BELOW =
  /\bbelow\b|\bunder(?:neath)?\s+(?:this|my|the)\s+(?:line|message|post)\b|\bunderneath\b/i

export function lineProblems(text: string, ctx: FoLineContext): FoProblem[] {
  if (ctx.pressLevel === 'out') return [problem('press_out')]
  const found = new Set<FoProblemCode>()
  const raw = text.trim()
  if (raw === '') return [problem('empty')]

  if (raw.length > (ctx.maxChars ?? 450)) found.add('too_long')
  if (sentencesOf(raw).length > (ctx.maxSentences ?? 3)) found.add('too_many_sentences')
  if (MENTION.test(raw)) found.add('mention')
  if (REFUSAL.test(raw)) found.add('refusal')

  // Names the player may hear are masked for every word check: a gamertag with digits or a crude
  // word in it must not trip the number and language checks.
  const masked = maskNames(raw, ctx.allowedNames)

  if (namesProblem(raw, ctx)) found.add('name_not_allowed')

  const norm = normalizeForFilter(masked)
  if (crudeHit(masked) || crudeHit(norm)) found.add('crude')
  if (MILD.test(norm) || MILD.test(masked)) found.add('mild')
  if (PRIVATE_WORD.test(masked)) found.add('private_word')
  if (PRIVATE_STATE.some((re) => re.test(masked))) found.add('private_state')
  if (PER_POINT.test(masked)) found.add('per_point')
  if (SALARY_MOCK.test(masked)) found.add('salary_mock')

  // numbers
  const allowed = ctx.allowedNumbers
  const statsOwn = ctx.statNumbers === 'own'
  const claimed = ctx.claimedNumbers ?? []
  for (const m of mentionsOf(masked)) {
    // Talk v3: a number the player wrote, that is on no list, may be said back as HIS claim.
    if (
      claimed.some((a) => sameNumber(a, m.value)) &&
      !allowed.some((a) => sameNumber(a, m.value))
    ) {
      if (!attributesToPlayer(sentenceAt(masked, m.end))) found.add('claim_as_fact')
      continue
    }
    const stat = !m.money && (m.bare === true || STAT_AFTER.test(masked.slice(m.end, m.end + 40)))
    if (stat && !statsOwn) found.add('stat_number')
    else if (
      stat &&
      ctx.ownStats !== undefined &&
      !ctx.ownStats.some((a) => sameNumber(a, m.value))
    )
      found.add('stat_number')
    if (!allowed.some((a) => sameNumber(a, m.value))) {
      found.add(m.money ? 'money_not_allowed' : 'number_not_allowed')
    }
  }

  if (!ctx.dealSigned && DEAL_CLAIMS.some((re) => re.test(masked))) found.add('deal_claim')
  if (APPROVAL.test(masked)) found.add('approval_claim')
  if (PROMISE.test(masked)) found.add('promise')

  if (ctx.playerText !== undefined && repeatsPlayer(masked, ctx.playerText)) {
    found.add('quote_player')
  }

  if (ctx.speaker === 'bunk') {
    if (BUNK_MONEY.test(masked) || mentionsOf(masked).some((m) => m.money)) found.add('bunk_money')
  }
  if (ctx.speaker === 'dot' && DOT_SCOPE.test(masked)) found.add('dot_scope')
  if (ctx.pressLevel === 'easy' && SCOLD.test(masked)) found.add('scold_easy')
  if (ctx.termChanged === true && OFFER_STANDS.test(masked)) found.add('offer_stands')
  if (ctx.dealsAbove === true && DEALS_BELOW.test(masked)) found.add('deals_below')
  if (ctx.noGoalTalk === true && /\bgoals?\b/i.test(masked)) found.add('goal_not_in_facts')
  if (ctx.goalSetters !== undefined && ctx.goalSetters.length > 0) {
    const setters = new Set(ctx.goalSetters.map((x) => x.toLowerCase()))
    if (creditedGoalSetters(masked).some((id) => !setters.has(id))) found.add('goal_setter')
  }

  return FO_CHECK_CODES.filter((c) => found.has(c)).map(problem)
}
