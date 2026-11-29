/**
 * The in-depth explanation of a pretend deal (task contracts-v2, "why" section). Built by the pure
 * rules at sizing time from the very numbers they used, and stored with the deal (`explanation`).
 * Plain English, short sentences, paragraphs split by a blank line. PRIVATE: only the admin page
 * reads it; no public page shows it.
 *
 * It says: the stat history used, the position group and how he compares inside it, the value
 * score and the band it maps to, why this cap hit inside the band, why this term, the chain of
 * earlier deals and why each ended, and the special rules that applied (entry-level, Beev's
 * final-season entry-level deal, AI call-up, AI goalie band, jersey change, the expired rule).
 */

import type { ChainDeal } from './chain.ts'
import { formatCapHit, typeLabel } from './format.ts'
import type { PositionGroup, TitleLine } from './history.ts'
import { seasonAt, type SeasonCalendar } from './seasons.ts'
import {
  AI_GOALIE_CAP_MAX,
  AI_GOALIE_CAP_MIN,
  CURVE_POWER,
  ELC_MAX_CAP_HIT,
  ELC_SEASONS,
  GOALIE_STAR_CAP_HIT,
  MAX_SEASONS,
  MAX_VALUE,
  MIN_CAP_HIT,
  PPG_SCALE,
  RECENCY,
  STAR_CAP_HIT,
  TWO_WAY_BELOW,
} from './size.ts'

/** The longest explanation the table allows. */
export const EXPLANATION_MAX = 4000

/** Cap hit bands, from the NHL picture: depth, solid regulars, the top tier. */
export const BANDS = [
  { name: 'league minimum', upTo: MIN_CAP_HIT, text: '$850K, the NHL league minimum' },
  { name: 'depth', upTo: 2_000_000, text: '$850K to $2M' },
  { name: 'solid regular', upTo: 9_000_000, text: '$2M to $9M' },
  { name: 'top tier', upTo: Infinity, text: '$9M and up; the club best is about $13M to $14.5M' },
] as const

export function bandOf(capHit: number): (typeof BANDS)[number] {
  return BANDS.find((b) => capHit <= b.upTo) ?? BANDS[3]
}

/** Where a player stands among the roster's players of his group. */
export interface RankInfo {
  /** 1 = best. */
  rank: number
  of: number
  /** "defencemen", "forwards" or "goalies". */
  label: string
  /** Rank among all skaters (or all goalies) on the roster. */
  overall: { rank: number; of: number } | null
}

export interface ExplainContext {
  name: string
  kind: 'real' | 'ai-goalie' | 'ai-skater'
  calendar: SeasonCalendar
  currentIndex: number
  group: PositionGroup
  aiGoalie: boolean
  /** Expired player: season index of his last known season. */
  lastIndex: number | null
  elcThroughCurrent: boolean
  /** Rank among the roster, for the final deal only. */
  rank: RankInfo | null
  /** A jersey moved by the member-priority rule. */
  jersey: { from: number; to: number } | null
  /** Known AI details (position, side). */
  aiPosition: string | null
  aiSide: 'home' | 'away' | null
  /** The site's proposal for a new deal (not a backfilled deal): a shorter header, no chain. */
  proposal?: boolean
}

const label = (cal: SeasonCalendar, i: number): string => seasonAt(cal, i)?.label ?? '?'
const n1 = (x: number) => x.toFixed(2)
const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const thousands = (n: number) => Math.round(n).toLocaleString('en-US')

const groupWord = (g: PositionGroup) => (g === 'D' ? 'defenceman' : 'forward')

function statLine(l: TitleLine, goalie: boolean): string {
  const title = `NHL ${String(l.titleOrder)}`
  if (goalie) {
    const wins = l.goalieWins === null ? 'wins not known' : `${String(l.goalieWins)} wins`
    const sv = l.savePct === null ? 'saves not known' : `${n1(l.savePct)}% saves`
    return `${title}: ${plural(l.goalieGp, 'game')}, ${wins}, ${sv}.`
  }
  const ppg = l.skaterGp > 0 ? n1(l.points / l.skaterGp) : '0.00'
  return `${title}: ${plural(l.skaterGp, 'game')}, ${plural(l.points, 'point')} (${ppg} per game).`
}

/** The stat history paragraph for the lines a deal was sized on. */
function historyParagraph(deal: ChainDeal, scopeText: string): string {
  const f = deal.facts
  const goalie = f.role === 'goalie'
  const used = deal.lines.filter((l) => (goalie ? l.goalieGp > 0 : l.skaterGp > 0))
  const parts: string[] = [`What was used. ${scopeText}`]
  parts.push(used.map((l) => statLine(l, goalie)).join(' '))
  if (goalie) {
    parts.push(
      `In all: ${plural(f.games, 'goalie game')} in ${plural(f.titles, 'title')}. ` +
        `Newer titles count more: each title back counts ${String(RECENCY)} of the one after it. ` +
        `Weighted, that is ${f.savePct === null ? 'no save % known' : `${n1(f.savePct)}% saves`}` +
        `${f.winRate === null ? '' : ` and ${String(Math.round(f.winRate * 100))}% wins`} over ` +
        `${thousands(f.weightedGames)} weighted games.`,
    )
  } else {
    const points = used.reduce((s, l) => s + l.points, 0)
    parts.push(
      `In all: ${plural(f.games, 'game')}, ${plural(points, 'point')} in ${plural(f.titles, 'title')}. ` +
        `Newer titles count more: each title back counts ${String(RECENCY)} of the one after it. ` +
        `Weighted, that is ${n1(f.ppg ?? 0)} points per game over ${thousands(f.weightedGames)} weighted games.`,
    )
  }
  return parts.join(' ')
}

function qualityParagraph(deal: ChainDeal, ctx: ExplainContext, final: boolean): string {
  const f = deal.facts
  if (f.role === 'goalie') {
    const rankText = final && ctx.rank !== null ? ` ${rankSentence(ctx.rank)}` : ''
    return (
      `Goalie score. A goalie is scored on saves and wins. 65% saves score 0 and 81% score 1; ` +
      `a 30% win rate scores 0 and 70% scores 1. Saves count 70% and wins 30%. ` +
      `His quality is ${n1(f.quality)}.${rankText}`
    )
  }
  const { lo, hi } = PPG_SCALE[f.group]
  const rankText = final && ctx.rank !== null ? ` ${rankSentence(ctx.rank)}` : ''
  return (
    `Position. His main position is ${groupWord(f.group)} (the position with his most games). ` +
    `A ${groupWord(f.group)} is judged against ${f.group === 'D' ? 'defencemen' : 'forwards'}: ` +
    `${n1(lo)} points per game scores 0 and ${n1(hi)} scores 1. ` +
    `${n1(f.ppg ?? 0)} points per game scores ${n1(f.quality)}.${rankText}`
  )
}

function rankSentence(r: RankInfo): string {
  const beaten = r.of > 1 ? Math.round(((r.of - r.rank) / (r.of - 1)) * 100) : null
  const group =
    `On this roster he ranks ${String(r.rank)} of ${String(r.of)} ${r.label}` +
    (beaten === null ? '.' : ` (ahead of ${String(beaten)}% of them).`)
  const overall =
    r.overall === null || r.overall.of === r.of
      ? ''
      : ` Among all ${String(r.overall.of)} on the roster he ranks ${String(r.overall.rank)}.`
  return group + overall
}

function valueParagraph(deal: ChainDeal): string {
  const f = deal.facts
  const need = f.role === 'goalie' ? '150' : '800'
  return (
    `Value. A small sample counts for less. His sample weight is ${n1(f.sample)} ` +
    `(${need} or more weighted games count in full). ` +
    `Value = quality x sample weight = ${n1(f.quality)} x ${n1(f.sample)} = ${n1(f.quality * f.sample)}.` +
    (f.capped ? ` Nobody is rated a perfect 1, so the value stops at ${n1(MAX_VALUE)}.` : '') +
    ` His value is ${n1(f.value)} out of 1.`
  )
}

function capParagraph(deal: ChainDeal, ctx: ExplainContext): string {
  const f = deal.facts
  const v = f.value
  const curve = v ** CURVE_POWER
  if (ctx.aiGoalie && deal.kind !== 'entry') {
    return (
      `Cap hit. AI goalies are not teammates, so their deals stay in a ` +
      `${formatCapHit(AI_GOALIE_CAP_MIN)} to ${formatCapHit(AI_GOALIE_CAP_MAX)} band. ` +
      `Inside the band his own goalie stats decide: ${formatCapHit(AI_GOALIE_CAP_MIN)} + ` +
      `${formatCapHit(AI_GOALIE_CAP_MAX - AI_GOALIE_CAP_MIN)} x ${n1(v)}^${String(CURVE_POWER)} ` +
      `(${n1(curve)}) = ${formatCapHit(deal.capHit)}, in steps of $25K. ` +
      `A human goalie with these stats would be paid more.`
    )
  }
  const star = f.role === 'goalie' ? GOALIE_STAR_CAP_HIT : STAR_CAP_HIT
  const band = bandOf(deal.capHit)
  return (
    `Band and cap hit. This value puts him in the ${band.name} band: ${band.text}. ` +
    `Inside the cap range the curve is ${formatCapHit(MIN_CAP_HIT)} + (${formatCapHit(star)} - ` +
    `${formatCapHit(MIN_CAP_HIT)}) x ${n1(v)}^${String(CURVE_POWER)}. ` +
    `${n1(v)}^${String(CURVE_POWER)} is ${n1(curve)}, so he is ${String(Math.round(curve * 100))}% of the ` +
    `way up the range. That is ${formatCapHit(deal.capHit)} after rounding to $25K. ` +
    `The cap hit is never below the league minimum or above $20.8M.`
  )
}

function typeParagraph(deal: ChainDeal): string {
  const v = deal.facts.value
  return deal.contractType === 'two-way'
    ? `Type. His value ${n1(v)} is below ${String(TWO_WAY_BELOW)}, so this is a two-way deal (depth players sign two-way).`
    : `Type. His value ${n1(v)} is ${String(TWO_WAY_BELOW)} or more, so this is a one-way deal.`
}

function termParagraph(deal: ChainDeal, ctx: ExplainContext, final: boolean): string {
  const v = deal.facts.value
  const base =
    `Term. 1 + 6 x ${n1(v)} = ${n1(1 + 6 * v)}, rounded to ${plural(deal.wanted, 'season')} ` +
    `(a normal deal is 1 to ${String(MAX_SEASONS)} seasons).`
  if (!final || deal.kind !== 'last') return base
  if (ctx.lastIndex !== null) {
    return (
      base +
      (deal.seasons === deal.wanted
        ? ''
        : ` The deal had to end with his last known season, so it is ${plural(deal.seasons, 'season')}.`) +
      ` It ends with ${label(ctx.calendar, ctx.lastIndex)}.`
    )
  }
  return deal.seasons > deal.wanted
    ? `${base} The deal must still run in the current season (${label(ctx.calendar, ctx.currentIndex)}), so it was lengthened to ${plural(deal.seasons, 'season')}.`
    : base
}

function entryParagraphs(deal: ChainDeal, ctx: ExplainContext, index: number): string[] {
  const f = deal.facts
  const out: string[] = []
  const noHistory = deal.lines.length === 0
  out.push(
    `Entry-level deal. Every player starts on one: ${plural(ELC_SEASONS, 'season')}, two-way, ` +
      `${formatCapHit(MIN_CAP_HIT)} to ${formatCapHit(ELC_MAX_CAP_HIT)}. ` +
      `It starts in his first season with the club, ${label(ctx.calendar, deal.signedIndex)}.`,
  )
  if (noHistory) {
    out.push(
      `He has no known game in any title, so his value is 0 and the cap hit is the league minimum, ${formatCapHit(deal.capHit)}. ` +
        `He starts as a rookie in the current season.`,
    )
  } else {
    out.push(
      historyParagraph(
        deal,
        `His first title only, because an entry-level deal is signed before he has a record.`,
      ),
    )
    out.push(qualityParagraph(deal, ctx, false))
    out.push(valueParagraph(deal))
    const steps = Math.floor(Math.min(1, Math.max(0, f.value)) * 6)
    out.push(
      `Cap hit. An entry-level deal is ${formatCapHit(MIN_CAP_HIT)} plus $25K for each sixth of the value. ` +
        `${n1(f.value)} x 6 = ${n1(f.value * 6)}, so ${String(steps)} ${steps === 1 ? 'step' : 'steps'}: ` +
        `${formatCapHit(deal.capHit)}. It cannot pass ${formatCapHit(ELC_MAX_CAP_HIT)}.`,
    )
  }
  if (ctx.elcThroughCurrent) {
    out.push(
      `Special rule. This is a final-year entry-level deal. It runs from his first season, ` +
        `${label(ctx.calendar, deal.signedIndex)}, to the end of the current season, ` +
        `${label(ctx.calendar, ctx.currentIndex)}. That is ${plural(deal.seasons, 'season')}, ` +
        `longer than the normal ${String(ELC_SEASONS)}. It is the one deal allowed to run past ` +
        `${String(MAX_SEASONS)} seasons. This is his last season on it. His later titles do not change ` +
        `an entry-level deal: it is sized on his first title only. A new deal, sized on his whole record, comes after it.`,
    )
  } else if (deal.seasons < ELC_SEASONS) {
    out.push(
      `Term. A normal entry-level deal is ${plural(ELC_SEASONS, 'season')}. His is ${plural(deal.seasons, 'season')} ` +
        `because his last known season is ${ctx.lastIndex === null ? 'near' : label(ctx.calendar, ctx.lastIndex)}.`,
    )
  } else {
    out.push(`Term. ${plural(deal.seasons, 'season')}, the normal entry-level length.`)
  }
  void index
  return out
}

function chainParagraph(
  chain: readonly ChainDeal[],
  upTo: number,
  ctx: ExplainContext,
  compact = false,
): string | null {
  if (upTo === 0) return null
  if (compact) {
    return (
      `Earlier deals. He had ${plural(upTo, 'earlier deal')} before this one, from ` +
      `${label(ctx.calendar, chain[0]?.signedIndex ?? 0)}. Each ended when its term ran out.`
    )
  }
  const items = chain.slice(0, upTo).map((d, i) => {
    const end = label(ctx.calendar, d.signedIndex + d.seasons - 1)
    return `${String(i + 1)}. ${typeLabel(d.contractType)} ${formatCapHit(d.capHit)}, ${plural(d.seasons, 'season')}, ${label(ctx.calendar, d.signedIndex)} to ${end}.`
  })
  const shown =
    items.length > 12
      ? [...items.slice(0, 3), `... ${String(items.length - 6)} more deals ...`, ...items.slice(-3)]
      : items
  return (
    `Earlier deals (${plural(upTo, 'deal')}). ${shown.join(' ')} ` +
    `Each one ended when its term ran out. The next deal was signed in the next season, ` +
    `sized on the history before that title.`
  )
}

function jerseyParagraph(ctx: ExplainContext): string | null {
  if (ctx.jersey === null) return null
  return (
    `Jersey. In the game he wears #${String(ctx.jersey.from)}, but a club member has that number. ` +
    `Members have priority, so he shows #${String(ctx.jersey.to)}, the nearest free number.`
  )
}

function callUpParagraphs(deal: ChainDeal, ctx: ExplainContext): string[] {
  const where = [
    ctx.aiPosition === null ? null : `position ${ctx.aiPosition}`,
    ctx.aiSide === null ? null : `${ctx.aiSide} bench set`,
  ].filter((x): x is string => x !== null)
  return [
    `Why the league minimum. ${ctx.name} is an AI skater: a computer player from the bench, not a teammate. ` +
      `In the club story he is an Oregon Outlaws call-up (the Outlaws are the club's farm team).` +
      (where.length > 0 ? ` What the GM knows: ${where.join(', ')}.` : ''),
    `No stats. An AI skater has no games, points or ratings in the data, and no player page. ` +
      `There is nothing to size him on, so his value is 0.`,
    `Cap hit and type. With value 0 he gets the NHL league minimum, ${formatCapHit(deal.capHit)}. ` +
      `It is a two-way deal, so he can go back down to the farm team.`,
    `Term. One season, ${label(ctx.calendar, deal.signedIndex)}. A call-up is renewed when the club needs him.`,
  ]
}

/**
 * The explanation of the deal at `index` of `chain`. `final` is the deal that covers the current
 * season (or the last deal of an expired player): it also gets the rank, the chain and the
 * special rules.
 */
export function explainChainDeal(
  chain: readonly ChainDeal[],
  index: number,
  ctx: ExplainContext,
): string {
  const deal = chain[index]
  if (deal === undefined) return ''
  const final = index === chain.length - 1
  const start = label(ctx.calendar, deal.signedIndex)
  const end = label(ctx.calendar, deal.signedIndex + deal.seasons - 1)
  const paras: string[] = []
  paras.push(
    `${ctx.name}: ${ctx.proposal === true ? "the site's proposal for a new deal" : `deal ${String(index + 1)} of ${String(chain.length)}`}. ${typeLabel(deal.contractType)}, ` +
      `${formatCapHit(deal.capHit)}, ${plural(deal.seasons, 'season')}, from ${start} to the end of ${end}.`,
  )
  if (final && ctx.proposal !== true) {
    paras.push(
      ctx.lastIndex !== null
        ? `This was his last deal. He has no known game after ${label(ctx.calendar, ctx.lastIndex)}, so he is a free agent now. ` +
            `The archive has no dates inside a title, so his last season is the last season of his last title.`
        : `This is his running deal.`,
    )
  }
  if (deal.kind === 'call-up') {
    paras.push(...callUpParagraphs(deal, ctx))
  } else if (deal.kind === 'entry') {
    paras.push(...entryParagraphs(deal, ctx, index))
  } else {
    const scope =
      deal.kind === 'last'
        ? 'The whole known history, every title.'
        : `The history before his signing title, ${start}. (Only titles before it count.)`
    paras.push(historyParagraph(deal, scope))
    paras.push(qualityParagraph(deal, ctx, final))
    paras.push(valueParagraph(deal))
    paras.push(capParagraph(deal, ctx))
    paras.push(typeParagraph(deal))
    paras.push(termParagraph(deal, ctx, final))
  }
  if (!final) {
    const next = chain[index + 1]
    paras.push(
      `How it ended. It ran its ${plural(deal.seasons, 'season')} to the end of ${end}.` +
        (next === undefined
          ? ''
          : ` His next deal started in ${label(ctx.calendar, next.signedIndex)}.`),
    )
  } else {
    const chainText = chainParagraph(chain, index, ctx)
    if (chainText !== null) paras.push(chainText)
    if (ctx.aiGoalie) {
      paras.push(
        `Special rule. AI goalie. He is a computer goalie, not a teammate, so his standard deals stay in the ` +
          `${formatCapHit(AI_GOALIE_CAP_MIN)} to ${formatCapHit(AI_GOALIE_CAP_MAX)} band. His entry-level deal is the same as anyone's.`,
      )
    }
  }
  const jersey = jerseyParagraph(ctx)
  if (jersey !== null && final) paras.push(jersey)
  return fit(
    paras.filter((p) => p !== ''),
    final ? chainParagraph(chain, index, ctx, true) : null,
  )
}

/**
 * Join the paragraphs and keep the text inside the table limit. A long chain list is cut to a
 * count first; only then is the text cut.
 */
function fit(paras: string[], compactChain: string | null): string {
  let text = paras.join('\n\n')
  if (text.length <= EXPLANATION_MAX) return text
  if (compactChain !== null) {
    text = paras.map((p) => (p.startsWith('Earlier deals') ? compactChain : p)).join('\n\n')
  }
  return text.length <= EXPLANATION_MAX ? text : `${text.slice(0, EXPLANATION_MAX - 3)}...`
}

/** Rank info for every roster skater and goalie, by value (ties: more weighted games, then name). */
export function rankRoster(
  players: readonly {
    key: string
    name: string
    role: 'skater' | 'goalie'
    group: PositionGroup
    value: number
    weighted: number
    hasHistory: boolean
  }[],
): Map<string, RankInfo> {
  const out = new Map<string, RankInfo>()
  const byValue = (a: (typeof players)[number], b: (typeof players)[number]) =>
    b.value - a.value || b.weighted - a.weighted || a.name.localeCompare(b.name)
  const pool = players.filter((p) => p.hasHistory)
  for (const role of ['skater', 'goalie'] as const) {
    const all = pool.filter((p) => p.role === role).sort(byValue)
    const groups = role === 'goalie' ? (['F'] as const) : (['F', 'D'] as const)
    for (const g of groups) {
      const peers = role === 'goalie' ? all : all.filter((p) => p.group === g)
      const word = role === 'goalie' ? 'goalies' : g === 'D' ? 'defencemen' : 'forwards'
      peers.forEach((p, i) => {
        out.set(p.key, {
          rank: i + 1,
          of: peers.length,
          label: word,
          overall: role === 'goalie' ? null : { rank: all.indexOf(p) + 1, of: all.length },
        })
      })
    }
  }
  return out
}
