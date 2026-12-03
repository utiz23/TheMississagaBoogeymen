import { REPORTERS, emptyContractNews, type NewsDealLine, type NewsFacts } from '@eanhl/db/news'
import { contractTextProblems } from '../news/fact-check.ts'
import { reporterVoice, sheet } from '../news/prompts.ts'
import { writeChecked, type ModelCall } from '../news/writer.ts'
import { lineProblems, problemMessages } from './checks.ts'
import type { FoCall, SpendVerdict } from './spend.ts'

/**
 * Wade Barlow writes up a signed front office deal (design 8.5, plan task F12). He is a news
 * reporter, so the write-up goes through the news desk code: the deal is a `NewsDealLine` in the
 * `contractNews.signings` of a TINY fact sheet (nothing else on it), Barlow's own character and the
 * locked rules are his prompt, `writeChecked` runs the write, the program check and the review (the
 * review prompt holds rule 15, the contract claims), and the contract text check of the desk
 * (`contractTextProblems`) runs on every post. The "four or more deals collapse into the front
 * office set the roster" rule belongs to game sheets: this sheet always has `frontOffice` false, so
 * a roundup names every deal.
 *
 * The sheet holds the deal row (type, cap hit, seasons) and the player's name, and nothing else: no
 * talk, no reason, no range, no good will. A model failure, a spend stop or two bad posts give a
 * fixed template that passes the same checks. The post never carries a number that is not on a deal.
 */

/** A deal as the announcement knows it (the executed contract of a talk). */
export interface BarlowDeal {
  name: string
  contractType: string
  /** Whole dollars. */
  capHit: number
  /** Length in club seasons. */
  lengthYears: number
}

// The words of the site (`apps/web/src/lib/contracts/format.ts`): the same type text, cap text and
// term text a game sheet carries, so the desk writes one way about a deal everywhere.
const typeText = (t: string): string =>
  t === 'entry-level' ? 'Entry-level (2-way)' : t === 'two-way' ? '2-way deal' : 'One-way'
const capText = (dollars: number): string => {
  if (dollars < 1_000_000) return `$${String(Math.round(dollars / 1000))}K`
  const trimmed = (dollars / 1_000_000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `$${trimmed}M`
}
const termText = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`

/** One deal as a line of the sheet. `status` is `signed`: the deal runs now. */
export function dealLineOf(d: BarlowDeal): NewsDealLine {
  return {
    name: d.name,
    kind: 'member',
    typeText: typeText(d.contractType),
    capText: capText(d.capHit),
    seasons: d.lengthYears,
    termText: termText(d.lengthYears),
    status: 'signed',
  }
}

/**
 * The tiny sheet: a night sheet with no games, no people and no stats, and the deals under
 * `contractNews.signings`. `key` is empty so no date digit is on the sheet.
 */
export function tinyDealSheet(deals: readonly BarlowDeal[]): NewsFacts {
  return {
    kind: 'night',
    key: '',
    gameTitleName: '',
    games: [],
    nightTotals: {
      goalsFor: 0,
      goalsAgainst: 0,
      shotsFor: 0,
      shotsAgainst: 0,
      wins: 0,
      losses: 0,
      otl: 0,
    },
    record: { wins: 0, losses: 0, otl: 0 },
    streak: null,
    unlocks: [],
    milestones: [],
    recentNights: [],
    people: [],
    history: [],
    weekPlayers: [],
    aiGoalieWeek: [],
    lore: [],
    norms: { '3s': null, '6s': null },
    records: [],
    threads: [],
    stances: [],
    scorecards: [],
    contractNews: {
      ...emptyContractNews(),
      signings: [...deals].sort((a, b) => b.capHit - a.capHit).map(dealLineOf),
      frontOffice: false,
    },
    topFacts: [],
  }
}

export type BarlowKind = 'signing' | 'roundup'

export const BARLOW_POST_SCHEMA = {
  type: 'object',
  properties: { post: { type: 'string' } },
  required: ['post'],
  additionalProperties: false,
} as const

/** Reads the JSON of a post; throws a short message that never holds the model's text. */
export function parseBarlowPost(v: unknown): { post: string } {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw new Error('the answer is not an object')
  const o = v as Record<string, unknown>
  const keys = Object.keys(o)
  if (keys.length !== 1 || keys[0] !== 'post')
    throw new Error('the answer has fields other than "post"')
  if (typeof o['post'] !== 'string' || o['post'].trim() === '')
    throw new Error('"post" is not text')
  return { post: o['post'].trim() }
}

export const BARLOW_RULES: readonly string[] = [
  '1. Write as Wade Barlow, in his voice: one short news post about the signing on the fact sheet. Plain text. No @ mentions, no links, no hashtags, no emoji, no markdown.',
  '2. Take every fact from the fact sheet ("contractNews.signings") and from nowhere else. Name each player exactly as written there. Use a deal\'s words exactly: the type ("typeText"), the cap hit ("capText"), the length in club seasons ("termText"). Never write another dollar amount or number, never round or convert one, and never write a date.',
  '3. You may say that the front office negotiated the deal and that the player accepted it. Say nothing more about how it was reached: never why a deal was made, never what was asked or offered in the talks, never a range, a ceiling, a limit, a note or a list of the front office, and never who said what.',
  '4. Never judge a deal: no "overpaid", "underpaid", "bargain" or "bust", no pay against production, and a low salary is never mocked. The deals are a pretend game inside the club: never real money, a real owner or a real agent.',
  '5. You are outside media: never write "we", "us", "our" or "ours"; write "the Boogeymen" or "the club". Clean language, no swearing.',
  '6. Never name any person but the players on the sheet and the desk and front office cast.',
]

/** The system prompt: the desk's purpose, the write-up rules, then Barlow's character and the locked rules. */
export function barlowSystemPrompt(): string {
  return [
    "You are a reporter of the Boogeymen News Desk. The Boogeymen are a small club of friends who play EA NHL Pro Clubs together. The desk's reporters are fictional; the players are real teammates. You write one short post about a signing the front office made. Answer only in the JSON format you are given.",
    'SIGNING WRITE-UP RULES',
    ...BARLOW_RULES,
    'YOUR VOICE',
    reporterVoice(REPORTERS.barlow),
  ].join('\n\n')
}

export function buildBarlowUserPrompt(facts: NewsFacts, kind: BarlowKind): string {
  const n = facts.contractNews.signings.length
  return [
    kind === 'signing'
      ? 'Write ONE post as Wade Barlow about the signing on the fact sheet: one to three short sentences. Give the type, the cap hit and the length of the deal, exactly as written.'
      : `Write ONE post as Wade Barlow about the deadline signings: the front office signed ${String(n)} players at the deadline. Name EVERY player on the sheet, each with the type, the cap hit and the length of his deal, exactly as written. Do not collapse them into one line about "the roster".`,
    '',
    'Fact sheet (JSON):',
    sheet(facts),
    '',
    'Answer with the post in "post".',
  ].join('\n')
}

/** The post's limits: one signing is short; a roundup grows with its deals. */
const maxChars = (kind: BarlowKind, n: number): number =>
  kind === 'signing' ? 400 : Math.min(1800, 200 + 140 * n)
const maxSentences = (kind: BarlowKind, n: number): number => (kind === 'signing' ? 4 : n + 3)

const OUR_PRONOUNS = /\b(we|us|our|ours)\b/i

/** The code check of a post: the front office line check (names, numbers, language, private words, salary mocking) and the desk's contract text check. */
export function barlowPostProblems(
  text: string,
  facts: NewsFacts,
  kind: BarlowKind,
  opts: { pressLevel?: 'full' | 'easy'; rosterNames?: readonly string[] } = {},
): string[] {
  const deals = facts.contractNews.signings
  const numbers = deals.flatMap((d) => [d.seasons, ...numbersOfCap(d.capText)])
  const found = lineProblems(text, {
    allowedNumbers: [...new Set([1, 2, ...numbers, ...deals.map((d) => capDollars(d.capText))])],
    allowedNames: [...deals.map((d) => d.name), 'Wade Barlow'],
    rosterNames: opts.rosterNames ?? [],
    dealSigned: true,
    maxChars: maxChars(kind, deals.length),
    maxSentences: maxSentences(kind, deals.length),
    pressLevel: opts.pressLevel ?? 'full',
  })
  const problems = [...problemMessages(found), ...contractTextProblems(text, facts)]
  if (OUR_PRONOUNS.test(text)) {
    problems.push('Barlow is outside media: never write "we", "us" or "our". Write "the club".')
  }
  for (const d of deals) {
    if (!text.toLowerCase().includes(d.name.toLowerCase()) && kind === 'roundup') {
      problems.push('The roundup must name every player on the sheet.')
      break
    }
  }
  return [...new Set(problems)]
}

/** "$4.25M" to its parts (4 and 25), as `allowedNumbers` of the desk reads digits. */
function numbersOfCap(text: string): number[] {
  return [...text.matchAll(/\d+/g)].map((m) => Number(m[0]))
}

/** "$4.25M" / "$850K" back to whole dollars. */
function capDollars(text: string): number {
  const m = /^\$(\d+(?:\.\d+)?)([MK])$/.exec(text)
  if (m === null) return Number.NaN
  return Math.round(Number(m[1]) * (m[2] === 'M' ? 1_000_000 : 1_000))
}

/** The fixed post: used when the model cannot be called or writes two bad posts. Passes the same check. */
export function barlowTemplate(facts: NewsFacts, kind: BarlowKind): string {
  const deals = facts.contractNews.signings
  const one = (d: NewsDealLine): string =>
    `${d.name}: ${d.typeText}, ${d.capText} a season, ${d.termText}.`
  if (kind === 'signing') {
    const d = deals[0]
    return d === undefined ? '' : `Signed by the front office: ${one(d)}`
  }
  return `Deadline day signings by the front office. ${deals.map(one).join(' ')}`
}

export type BarlowResult =
  | { source: 'model'; text: string; usd: number }
  | { source: 'template'; text: string; usd: number; why: string }
  | { source: 'silent'; text: null; usd: number; why: string }

class SpendStopped extends Error {}

/**
 * One post. The spend gate is asked before EVERY call (a stop is not an error: the post becomes the
 * template); every finished call is recorded (`record`: the front office row and the usage row).
 * Never throws. Returns `silent` only when there is no deal to write about.
 */
export async function writeBarlowPost(args: {
  deals: readonly BarlowDeal[]
  kind: BarlowKind
  call: ModelCall
  record: (call: FoCall) => Promise<number>
  gate: (estimateUsd: number) => Promise<SpendVerdict>
  pressLevel?: 'full' | 'easy'
  rosterNames?: readonly string[]
}): Promise<BarlowResult> {
  if (args.deals.length === 0) return { source: 'silent', text: null, usd: 0, why: 'no_deals' }
  const facts = tinyDealSheet(args.deals)
  const opts = {
    ...(args.pressLevel === undefined ? {} : { pressLevel: args.pressLevel }),
    ...(args.rosterNames === undefined ? {} : { rosterNames: args.rosterNames }),
  }
  let usd = 0
  const fallback = (why: string): BarlowResult => {
    const text = barlowTemplate(facts, args.kind)
    return barlowPostProblems(text, facts, args.kind, opts).length === 0
      ? { source: 'template', text, usd, why }
      : { source: 'silent', text: null, usd, why: 'no_template' }
  }

  const gated: ModelCall = async (req) => {
    const verdict = await args
      .gate(req.purpose === 'write' ? 0.03 : 0.01)
      .catch((): SpendVerdict => ({ ok: false, reason: 'unreadable' }))
    if (!verdict.ok) throw new SpendStopped()
    return args.call(req)
  }

  try {
    const r = await writeChecked({
      call: gated,
      system: barlowSystemPrompt(),
      user: buildBarlowUserPrompt(facts, args.kind),
      schema: BARLOW_POST_SCHEMA,
      parse: parseBarlowPost,
      check: (out) => {
        const problems = barlowPostProblems(out.post, facts, args.kind, opts)
        return problems.length === 0 ? { ok: true } : { ok: false, problems }
      },
      textForReview: (out) => `Wade Barlow: ${out.post}`,
      criticizedForReview: () => [],
      takesForReview: [],
      reviewRules: [
        'This is a short write-up of signed deals, made from the sheet\'s "contractNews.signings". It is not about a game, so do not judge it for missing game facts. It may say the front office negotiated the deal and the player accepted it. Anything about how the deal was reached (why, what was asked or offered, a range, a limit) is a problem.',
      ],
      maxWrites: 2,
      facts,
      record: async (purpose, model, usage) => {
        usd += await args.record({ kind: 'announce', refId: null, purpose, model, usage })
      },
    })
    if (r.ok) return { source: 'model', text: r.out.post, usd }
    return fallback('bad_post')
  } catch (err: unknown) {
    return fallback(err instanceof SpendStopped ? 'spend_stop' : 'model_error')
  }
}
