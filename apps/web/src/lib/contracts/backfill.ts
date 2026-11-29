import type { BackfillDeal } from '@eanhl/db/queries'
import { buildChain, dealEnd, finalDeal, type ChainDeal } from './chain.ts'
import { explainChainDeal, rankRoster, type ExplainContext } from './explain.ts'
import { formatCapHit, typeLabel } from './format.ts'
import { mainPositionGroup, type PositionGroup, type TitleLine } from './history.ts'
import { assignAiJerseys } from './jersey.ts'
import { CONTRACT_ROSTER, type RosterEntry } from './roster.ts'
import {
  currentSeasonIndex,
  firstSeasonOfTitle,
  lastSeasonOfTitle,
  seasonAt,
  seasonsLeft,
  type SeasonCalendar,
} from './seasons.ts'
import {
  CAP_LIMIT,
  MAX_CAP_HIT,
  MIN_CAP_HIT,
  MAX_SEASONS,
  ELC_MAX_CAP_HIT,
  NO_HISTORY,
} from './size.ts'

/**
 * The backfill plan (task contracts-v2): the chain of deals for every roster entry, backdated to
 * the player's first season, sized on his whole known stat history. Pure: the CLI loads the
 * inputs (a database read, or JSON from a read-only query) and prints or writes the result.
 */

export const BACKFILL_BATCH = 'contracts-v2-2026-11-29'
export const AI_CALL_UP_LABEL = 'Oregon Outlaws call-up'

export interface BackfillInputs {
  calendar: SeasonCalendar
  now: Date
  /** Merged history by `players.id`. */
  histories: ReadonlyMap<number, readonly TitleLine[]>
  /** Jersey numbers of members (`player_profiles.jersey_number`), by `players.id`. */
  memberJerseys: ReadonlyMap<number, number | null>
  /** `player_profiles.preferred_position` by `players.id` (fallback for the position group). */
  preferredPositions?: ReadonlyMap<number, string>
  roster?: readonly RosterEntry[]
}

export interface PlannedPlayer {
  entry: RosterEntry
  chain: ChainDeal[]
  final: ChainDeal
  /** Seasons left on the final deal now (0 = expired / free agent). */
  left: number
  running: boolean
  /** The position group the skater was judged against (D = defenceman, F = forward). */
  group: PositionGroup
  /** The jersey an AI skater shows after the member-priority rule. */
  aiJersey: number | null
  jerseyMovedFrom: number | null
  /** Expired player: season index of his last known season. */
  lastIndex: number | null
  /** The in-depth explanation of each deal of the chain (private; stored as `explanation`). */
  explanations: string[]
  /** Rule violations found while planning (empty when all is well). */
  problems: string[]
}

export interface BackfillPlan {
  players: PlannedPlayer[]
  currentIndex: number
  payroll: number
  running: number
  expired: number
  problems: string[]
}

const leagueMinimumDeal = (currentIndex: number): ChainDeal => ({
  contractType: 'two-way',
  capHit: MIN_CAP_HIT,
  seasons: 1,
  signedIndex: currentIndex,
  why: `${AI_CALL_UP_LABEL}: an AI skater has no stat history, so the league minimum, ${formatCapHit(MIN_CAP_HIT)}, on a two-way deal for 1 season.`,
  facts: NO_HISTORY,
  kind: 'call-up',
  lines: [],
  wanted: 1,
})

export function planBackfill(inputs: BackfillInputs): BackfillPlan {
  const { calendar, now } = inputs
  const roster = inputs.roster ?? CONTRACT_ROSTER
  const currentIndex = currentSeasonIndex(calendar, now)
  if (currentIndex === null) throw new Error('the season calendar has no season that has started')

  // Taken numbers: every real player on the roster (running or expired), and the AI players that
  // have a player row (AI goalies, Jimmy Cap): their numbers come from the game and cannot move.
  const memberNumbers = new Set<number>()
  for (const e of roster) {
    if (e.playerId !== null) {
      const n = inputs.memberJerseys.get(e.playerId)
      if (n !== null && n !== undefined) memberNumbers.add(n)
    }
  }
  const jerseys = new Map(
    assignAiJerseys(
      roster
        .filter((e) => e.kind === 'ai-skater')
        .map((e) => ({ key: e.key, preferred: e.aiJersey })),
      memberNumbers,
    ).map((r) => [r.key, r] as const),
  )

  const players = roster.map((entry): PlannedPlayer => {
    const problems: string[] = []
    const lines = entry.playerId === null ? [] : [...(inputs.histories.get(entry.playerId) ?? [])]
    const preferred =
      entry.playerId === null ? null : (inputs.preferredPositions?.get(entry.playerId) ?? null)
    const group = mainPositionGroup(lines, preferred)
    let chain: ChainDeal[]
    let lastIndex: number | null = null
    if (entry.kind === 'ai-skater') {
      chain = [leagueMinimumDeal(currentIndex)]
    } else {
      const first = lines[0]
      const last = lines[lines.length - 1]
      let startIndex = currentIndex
      if (first !== undefined) {
        startIndex =
          firstSeasonOfTitle(calendar, first.titleOrder) ??
          Math.max(
            0,
            calendar.seasons.findIndex((s) => s.titleOrder >= first.titleOrder),
          )
      }
      if (entry.expired) {
        if (last === undefined) {
          problems.push('expired but no known game')
        } else {
          lastIndex = lastSeasonOfTitle(calendar, last.titleOrder)
        }
      }
      chain = buildChain({
        lines,
        group,
        ...(entry.kind === 'ai-goalie' ? { aiGoalie: true } : {}),
        calendar,
        startIndex,
        currentIndex,
        lastIndex,
        ...(entry.elcThroughCurrent === true ? { elcThroughCurrent: true } : {}),
      })
    }
    const final = finalDeal(chain)
    if (final === null) throw new Error(`no deal for ${entry.name}`)
    const left = seasonsLeft(final.seasons, final.signedIndex, currentIndex)
    const running = left > 0
    if (entry.expired && running) problems.push('expired player has a running deal')
    if (!entry.expired && !running) problems.push('running player has no running deal')
    for (const d of chain) {
      if (d.capHit < MIN_CAP_HIT || d.capHit > MAX_CAP_HIT)
        problems.push(`cap hit out of range: ${String(d.capHit)}`)
      if (d.contractType === 'entry-level' && d.capHit > ELC_MAX_CAP_HIT)
        problems.push('entry-level above $1M')
      const elcException = d.contractType === 'entry-level' && entry.elcThroughCurrent === true
      if (d.seasons < 1 || (d.seasons > MAX_SEASONS && !elcException))
        problems.push(`term out of range: ${String(d.seasons)}`)
    }
    if (entry.elcThroughCurrent === true) {
      const elc = chain[0]
      if (elc?.contractType !== 'entry-level' || chain.length !== 1 || left !== 1) {
        problems.push('Beev must be on one entry-level deal in its final season')
      }
    }
    const j = jerseys.get(entry.key)
    return {
      entry,
      chain,
      final,
      left,
      running,
      group,
      aiJersey: j?.number ?? null,
      jerseyMovedFrom: j?.movedFrom ?? null,
      lastIndex,
      explanations: [],
      problems,
    }
  })

  // Explanations need the whole roster (the rank), so they come after every chain is built.
  const ranks = rankRoster(
    players.map((p) => ({
      key: p.entry.key,
      name: p.entry.name,
      role: p.final.facts.role,
      group: p.group,
      value: p.final.facts.value,
      weighted: p.final.facts.weightedGames,
      hasHistory:
        p.final.facts.titles > 0 && p.entry.kind !== 'ai-skater' && p.final.kind !== 'entry',
    })),
  )
  for (const p of players) {
    const ctx: ExplainContext = {
      name: p.entry.name,
      kind: p.entry.kind,
      calendar,
      currentIndex,
      group: p.group,
      aiGoalie: p.entry.kind === 'ai-goalie',
      lastIndex: p.lastIndex,
      elcThroughCurrent: p.entry.elcThroughCurrent === true,
      rank: ranks.get(p.entry.key) ?? null,
      jersey:
        p.jerseyMovedFrom !== null && p.aiJersey !== null
          ? { from: p.jerseyMovedFrom, to: p.aiJersey }
          : null,
      aiPosition: p.entry.aiPosition,
      aiSide: p.entry.aiSide,
    }
    p.explanations = p.chain.map((_, i) => explainChainDeal(p.chain, i, ctx))
  }

  const live = players.filter((p) => p.running)
  const payroll = live.reduce((s, p) => s + p.final.capHit, 0)
  const problems = players.flatMap((p) => p.problems.map((m) => `${p.entry.name}: ${m}`))
  if (payroll > CAP_LIMIT)
    problems.push(`payroll ${String(payroll)} is above the cap ${String(CAP_LIMIT)}`)
  return {
    players,
    currentIndex,
    payroll,
    running: live.length,
    expired: players.length - live.length,
    problems,
  }
}

const seasonLabel = (cal: SeasonCalendar, i: number): string => seasonAt(cal, i)?.label ?? '?'

/** One line per player for the evidence table. */
export function formatPlan(
  plan: BackfillPlan,
  calendar: SeasonCalendar,
  options: { explain?: boolean } = {},
): string {
  const out: string[] = []
  out.push(
    `Season now: ${seasonLabel(calendar, plan.currentIndex)} | running ${String(plan.running)}, expired ${String(plan.expired)} | payroll ${formatCapHit(plan.payroll)} of ${formatCapHit(CAP_LIMIT)}`,
  )
  for (const p of plan.players) {
    const f = p.final
    const history = p.chain
      .map(
        (d) =>
          `${typeLabel(d.contractType)} ${formatCapHit(d.capHit)} x${String(d.seasons)} from ${seasonAt(calendar, d.signedIndex)?.short ?? '?'}`,
      )
      .join(' > ')
    out.push(
      [
        `${p.entry.name}${p.entry.kind === 'real' ? '' : ' [AI]'}${p.final.facts.role === 'skater' && p.final.facts.titles > 0 ? ` (${p.group})` : ''}`,
        p.running ? 'RUNNING' : 'EXPIRED',
        `${typeLabel(f.contractType)} ${formatCapHit(f.capHit)}, ${String(f.seasons)} ${f.seasons === 1 ? 'season' : 'seasons'}, signed ${seasonLabel(calendar, f.signedIndex)}, ends ${seasonLabel(calendar, dealEnd(f))}, left ${String(p.left)}`,
        ...(p.entry.kind === 'ai-skater'
          ? [
              `jersey ${p.aiJersey === null ? '-' : String(p.aiJersey)}${p.jerseyMovedFrom === null ? '' : ` (moved from ${String(p.jerseyMovedFrom)}, a member has it)`}`,
              `position ${p.entry.aiPosition ?? '-'}`,
            ]
          : []),
        `history: ${history}`,
        `why: ${f.why}`,
      ].join(' | '),
    )
    if (options.explain === true) {
      const text = p.explanations[p.explanations.length - 1] ?? ''
      out.push(
        `${text
          .split('\n')
          .map((l) => (l === '' ? '' : `    ${l}`))
          .join('\n')}\n`,
      )
    }
  }
  if (plan.problems.length > 0) out.push(`PROBLEMS: ${plan.problems.join('; ')}`)
  return out.join('\n')
}

/**
 * The rows to write: every deal of a chain in order; the last is `proposed`, earlier ones are
 * `replaced` (history). Needs season ids, so the calendar must come from the database.
 */
export function toBackfillDeals(plan: BackfillPlan, calendar: SeasonCalendar): BackfillDeal[] {
  const out: BackfillDeal[] = []
  for (const p of plan.players) {
    p.chain.forEach((d, i) => {
      const season = calendar.seasons[d.signedIndex]
      if (season?.id === null || season === undefined) {
        throw new Error(`season ${String(d.signedIndex)} has no table id (apply 0089 first)`)
      }
      const nextDeal = p.chain[i + 1]
      const isLast = nextDeal === undefined
      const nextSeason = nextDeal === undefined ? undefined : calendar.seasons[nextDeal.signedIndex]
      const isAiRow = p.entry.kind === 'ai-skater' && p.entry.playerId === null
      out.push({
        playerId: p.entry.playerId,
        aiName: isAiRow ? p.entry.name : null,
        aiJersey: isAiRow ? p.aiJersey : null,
        aiSide: isAiRow ? p.entry.aiSide : null,
        aiPosition: isAiRow ? p.entry.aiPosition : null,
        isAi: p.entry.kind !== 'real',
        contractType: d.contractType,
        capHit: d.capHit,
        lengthYears: d.seasons,
        signedTitleId: season.titleId,
        signedSeasonId: season.id,
        status: isLast ? 'proposed' : 'replaced',
        why: d.why,
        explanation: p.explanations[i] ?? null,
        approvedAt: isLast ? null : season.startsAt,
        replacedAt: isLast ? null : (nextSeason?.startsAt ?? season.startsAt),
      })
    })
  }
  return out
}
