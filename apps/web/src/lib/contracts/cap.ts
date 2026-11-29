/**
 * The payroll breakdown on /contracts (task cap-breakdown). Pure: it reads `ContractView`s (approved
 * deals only, no GM note, no proposal text) plus a position and the points of each player, and
 * splits the payroll four ways. Every split adds up to the payroll, which is what the cap block
 * shows. A free agent has no cap hit now, so it is never part of any split.
 */
import { seasonAt } from './seasons.ts'
import { CAP_LIMIT, MIN_CAP_HIT } from './size.ts'
import type { ContractView, SeasonClock } from './view.ts'

/** Forwards, defence, goalies, and `U` for a skater whose position nobody knows. */
export type CapGroup = 'F' | 'D' | 'G' | 'U'

export const CAP_GROUP_LABEL: Readonly<Record<CapGroup, string>> = {
  F: 'Forwards',
  D: 'Defence',
  G: 'Goalies',
  U: 'Position not set',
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
  /** The position text the site knows (EA name or GM code); only used to label a block. */
  position?: string | null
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

/* ------------------------------------------------------------------------------------------ */
/* The roster cap summary (task cap-r3): number tiles, the labelled share bar, three panels.   */
/* Every number comes from the same live deals as the payroll, so each panel adds up to it.   */
/* ------------------------------------------------------------------------------------------ */

const POSITION_CODES: Readonly<Record<string, string>> = {
  leftwing: 'LW',
  rightwing: 'RW',
  center: 'C',
  centre: 'C',
  defensemen: 'D',
  defenseman: 'D',
  defense: 'D',
  defence: 'D',
  leftdefense: 'LD',
  rightdefense: 'RD',
  goalie: 'G',
}

/** A short position code for a block: "LW", "D", "G". Empty when nobody knows the position. */
export function positionCode(position: string | null | undefined, group: CapGroup): string {
  const p = position?.trim() ?? ''
  if (p !== '') {
    const known = POSITION_CODES[p.toLowerCase()]
    if (known !== undefined) return known
    if (p.length <= 3) return p.toUpperCase()
  }
  return group === 'F' ? 'F' : group === 'U' ? '' : group
}

/** One deal as a block of the share bar. */
export interface ShareSegment {
  key: string
  name: string
  /** "LW", "AI G", "AI skater", "C · entry-level". */
  positionText: string
  capHit: number
  capText: string
  /** Share of the payroll, one decimal (17.2). */
  sharePct: number
  /** "ends after Season 2, NHL 27 · contract year". */
  endsText: string
  contractYear: boolean
  isAi: boolean
  playerId: number | null
  linkable: boolean
}

export interface PayrollStep {
  /** 0 = now; k = after k seasons from now. */
  endsIn: number
  /** "Now", "After S2", "After S3 NHL 28" (the title shows only when it differs from now). */
  when: string
  /** Full name of the season the step follows ("Season 2, NHL 27"); null for now. */
  seasonLabel: string | null
  /** What comes off the books at this step (0 for now). */
  off: number
  /** Payroll left after this step. */
  left: number
  /** Cap space after this step, if the cap stays the same. */
  space: number
}

export interface TopEarners {
  top: ShareSegment[]
  otherCount: number
  otherTotal: number
}

export interface CapSummary {
  payroll: number
  capLimit: number
  capSpace: number
  /** Whole percent of the cap used. */
  usedPct: number
  deals: number
  /** How many league-minimum deals the space would still fit. */
  minimumDealsLeft: number
  minimumDeal: number
  /** Payroll when the deals in their last season have come off. */
  nextSeason: PayrollStep
  /** Biggest first, ties by name. Sum of cap hits = payroll. */
  segments: ShareSegment[]
  topEarners: TopEarners
  /** The deals in their last season. */
  contractYear: { count: number; total: number; label: string | null }
  byGroup: GroupSlice[]
  real: CapSlice
  ai: CapSlice
  steps: PayrollStep[]
  biggest: ShareSegment | null
  bestValue: { segment: ShareSegment; perPoint: number; points: number; leftText: string } | null
}

const TOP_COUNT = 5

function pct1(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0
}

function keyOf(v: ContractView): string {
  return `${String(v.playerId ?? 'ai')}-${v.gamertag}`
}

function segmentOf(e: CapEntry, payroll: number): ShareSegment {
  const v = e.view
  const code = positionCode(e.position ?? v.position, e.group)
  const positionText = v.isAi
    ? `AI ${v.callUp ? (code === '' ? 'skater' : code) : 'G'}`
    : v.contractType === 'entry-level'
      ? `${code === '' ? 'Entry-level' : code} · entry-level`
      : code
  const contractYear = v.state === 'contract-year'
  const ends = v.runsThrough === null ? v.leftText : `ends after ${v.runsThrough}`
  return {
    key: keyOf(v),
    name: v.name,
    positionText,
    capHit: v.capHit,
    capText: v.capText,
    sharePct: pct1(v.capHit, payroll),
    endsText: contractYear && v.runsThrough !== null ? `${ends} · contract year` : ends,
    contractYear,
    isAi: v.isAi,
    playerId: v.playerId,
    linkable: v.linkable,
  }
}

export function buildCapSummary(
  entries: readonly CapEntry[],
  clock: SeasonClock,
  capLimit: number = CAP_LIMIT,
  coming: number = COMING_SEASONS,
): CapSummary {
  const live = entries
    .filter((e) => e.view.state !== 'free-agent')
    .sort((a, b) => byCapThenName(a.view, b.view))
  const b = buildBreakdown(live, clock, coming)
  const payroll = b.payroll
  const capSpace = capLimit - payroll

  const segments = live.map((e) => segmentOf(e, payroll))
  const topN = segments.slice(0, TOP_COUNT)
  const rest = segments.slice(TOP_COUNT)

  const nowRef = seasonAt(clock.calendar, clock.currentIndex)
  const now: PayrollStep = {
    endsIn: 0,
    when: 'Now',
    seasonLabel: null,
    off: 0,
    left: payroll,
    space: capSpace,
  }
  const steps: PayrollStep[] = [now]
  let left = payroll
  b.comingOff
    .filter((s) => s.endsIn >= 1)
    .forEach((s) => {
      left -= s.total
      const ref = seasonAt(clock.calendar, clock.currentIndex + s.endsIn - 1)
      const title = ref !== null && ref.titleName !== nowRef?.titleName ? ` ${ref.titleName}` : ''
      steps.push({
        endsIn: s.endsIn,
        when: ref === null ? `After +${String(s.endsIn)}` : `After S${String(ref.number)}${title}`,
        seasonLabel: ref?.label ?? null,
        off: s.total,
        left,
        space: capLimit - left,
      })
    })

  const firstOff = b.comingOff.find((s) => s.endsIn === 1)
  const contractYear = {
    count: firstOff?.count ?? 0,
    total: firstOff?.total ?? 0,
    label: firstOff?.label ?? null,
  }

  const biggest = segments[0] ?? null
  let bestValue: CapSummary['bestValue'] = null
  if (b.bestValue !== null) {
    const best = b.bestValue
    const seg = segments.find((s) => s.key === keyOf(best.view))
    if (seg !== undefined) {
      bestValue = {
        segment: seg,
        perPoint: best.perPoint,
        points: best.points,
        leftText: best.view.leftText,
      }
    }
  }

  return {
    payroll,
    capLimit,
    capSpace,
    usedPct: capLimit > 0 ? Math.round((payroll / capLimit) * 100) : 0,
    deals: live.length,
    minimumDealsLeft: capSpace > 0 ? Math.floor(capSpace / MIN_CAP_HIT) : 0,
    minimumDeal: MIN_CAP_HIT,
    nextSeason: steps[1] ?? now,
    segments,
    topEarners: {
      top: topN,
      otherCount: rest.length,
      otherTotal: rest.reduce((s, x) => s + x.capHit, 0),
    },
    contractYear,
    byGroup: b.byGroup,
    real: b.real,
    ai: b.ai,
    steps,
    biggest,
    bestValue,
  }
}
