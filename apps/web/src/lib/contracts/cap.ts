/**
 * The payroll breakdown on /contracts (task cap-breakdown). Pure: it reads `ContractView`s (approved
 * deals only, no GM note, no proposal text) plus a position and the points of each player, and
 * splits the payroll four ways. Every split adds up to the payroll, which is what the cap block
 * shows. A free agent has no cap hit now, so it is never part of any split.
 */
import { seasonAt } from './seasons.ts'
import type { ContractView, SeasonClock } from './view.ts'

/** Forwards, defence, goalies, and `U` for a skater whose position nobody knows. */
export type CapGroup = 'F' | 'D' | 'G' | 'U'

export const CAP_GROUP_LABEL: Readonly<Record<CapGroup, string>> = {
  F: 'Forwards',
  D: 'Defence',
  G: 'Goalies',
  U: 'Position unknown',
}

/** The groups in the order the page lists them. */
export const CAP_GROUP_ORDER: readonly CapGroup[] = ['F', 'D', 'G', 'U']

/** How many coming seasons the "off the books" list covers. */
export const COMING_SEASONS = 4

/**
 * The group of a position text: EA names ("leftWing", "defenseMen", "goalie") and the GM's short
 * codes (LD, RD, RW, W, C, G). Null or empty = unknown.
 */
export function capGroupOf(position: string | null | undefined): CapGroup {
  const p = position?.trim() ?? ''
  if (p === '') return 'U'
  if (/goal/i.test(p) || /^g$/i.test(p)) return 'G'
  if (/defen[cs]e/i.test(p) || /^[lr]?d$/i.test(p)) return 'D'
  return 'F'
}

/** One deal with what the split needs besides the deal itself. */
export interface CapEntry {
  view: ContractView
  group: CapGroup
  /** Points this title (real players only); null = none known. Never 0 for "unknown". */
  points: number | null
}

/**
 * The group of one deal. An AI goalie is a goalie; an AI skater uses the position the GM gave;
 * a member uses the position the site knows (`positionOf`, by player id).
 */
export function groupOfView(
  view: ContractView,
  positionOf: (playerId: number) => string | null | undefined,
): CapGroup {
  if (view.isAi && !view.callUp) return 'G'
  if (view.position !== null) return capGroupOf(view.position)
  return view.playerId === null ? 'U' : capGroupOf(positionOf(view.playerId))
}

export interface CapSlice {
  count: number
  total: number
}

export interface GroupSlice extends CapSlice {
  group: CapGroup
  label: string
}

export interface SeasonSlice extends CapSlice {
  /** "Season 2, NHL 27", or "Later" for deals that run past the listed seasons. */
  label: string
  /** Seasons from now (1 = ends this season); 0 for the "later" slice. */
  endsIn: number
  /** The players whose deals end then, biggest cap hit first. */
  names: string[]
}

export interface ValueFact {
  view: ContractView
  points: number
  /** Dollars per point. */
  perPoint: number
}

export interface CapBreakdown {
  payroll: number
  /** Forwards, defence, goalies (and unknown, only when someone is in it). Sum = payroll. */
  byGroup: GroupSlice[]
  /** Members vs AI players. Sum = payroll. */
  real: CapSlice
  ai: CapSlice
  /** The next seasons in order, then "later" when some deal runs longer. Sum = payroll. */
  comingOff: SeasonSlice[]
  biggest: ContractView | null
  /** The cheapest point: a member with points, lowest cap hit per point. Null when none. */
  bestValue: ValueFact | null
}

function slice(entries: readonly CapEntry[]): CapSlice {
  return { count: entries.length, total: entries.reduce((s, e) => s + e.view.capHit, 0) }
}

const byCapThenName = (a: ContractView, b: ContractView) =>
  b.capHit - a.capHit || a.name.localeCompare(b.name)

export function buildBreakdown(
  entries: readonly CapEntry[],
  clock: SeasonClock,
  coming: number = COMING_SEASONS,
): CapBreakdown {
  const live = entries.filter((e) => e.view.state !== 'free-agent')
  const payroll = live.reduce((s, e) => s + e.view.capHit, 0)

  const byGroup = CAP_GROUP_ORDER.map((group): GroupSlice => {
    const part = slice(live.filter((e) => e.group === group))
    return { group, label: CAP_GROUP_LABEL[group], ...part }
  }).filter((g) => g.group !== 'U' || g.count > 0)

  const comingOff: SeasonSlice[] = []
  for (let k = 1; k <= coming; k++) {
    const ending = live.filter((e) => e.view.yearsLeft === k)
    const label =
      seasonAt(clock.calendar, clock.currentIndex + k - 1)?.label ?? `Season +${String(k)}`
    comingOff.push({
      label,
      endsIn: k,
      ...slice(ending),
      names: ending
        .map((e) => e.view)
        .sort(byCapThenName)
        .map((v) => v.name),
    })
  }
  const later = live.filter((e) => e.view.yearsLeft > coming)
  if (later.length > 0) {
    comingOff.push({
      label: 'Later',
      endsIn: 0,
      ...slice(later),
      names: later
        .map((e) => e.view)
        .sort(byCapThenName)
        .map((v) => v.name),
    })
  }

  let best: ValueFact | null = null
  for (const e of live) {
    if (e.view.isAi || e.points === null || e.points <= 0) continue
    const perPoint = e.view.capHit / e.points
    if (best === null || perPoint < best.perPoint) {
      best = { view: e.view, points: e.points, perPoint }
    }
  }

  return {
    payroll,
    byGroup,
    real: slice(live.filter((e) => !e.view.isAi)),
    ai: slice(live.filter((e) => e.view.isAi)),
    comingOff,
    biggest: live.map((e) => e.view).sort(byCapThenName)[0] ?? null,
    bestValue: best,
  }
}
