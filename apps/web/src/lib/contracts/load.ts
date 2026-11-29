import {
  getApprovedContract,
  getEASkaterStats,
  isContractPlayer,
  listApprovedContracts,
  listClubSeasons,
  listContractHistory,
  listNewsProfiles,
  listPlayerPreferredPositions,
} from '@eanhl/db/queries'
import {
  buildBreakdown,
  buildCapSummary,
  groupOfView,
  type CapBreakdown,
  type CapEntry,
  type CapSummary,
} from './cap.ts'
import { mergeHistory } from './history.ts'
import { proposeAll, type Proposal, type ProposalClock, type ProposalInput } from './proposal.ts'
import { currentSeasonIndex, makeCalendar, seasonAt, type CalendarSeason } from './seasons.ts'
import {
  contractView,
  type ContractView,
  type PlayerContractState,
  type SeasonClock,
} from './view.ts'

/**
 * Server-side loaders for the contract pages. The public ones fail soft: before migration 0089 is
 * applied (or when the read fails) they return no deals and the pages show nothing, never an error.
 */

/** The running season and the calendar around it, or null when the calendar has no season yet. */
export async function loadSeasonClock(
  now: Date = new Date(),
): Promise<(SeasonClock & { currentSeasonId: number; currentTitleId: number }) | null> {
  const rows = await listClubSeasons()
  const seasons = rows.map(
    (r): CalendarSeason => ({
      id: r.id,
      titleId: r.gameTitleId,
      titleName: r.titleName,
      titleOrder: r.titleOrder,
      number: r.number,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      estimated: r.estimated,
    }),
  )
  const calendar = makeCalendar(seasons)
  const currentIndex = currentSeasonIndex(calendar, now)
  if (currentIndex === null) return null
  const current = calendar.seasons[currentIndex]
  const label = seasonAt(calendar, currentIndex)?.label
  if (current?.id == null || label === undefined) return null
  return {
    calendar,
    currentIndex,
    currentLabel: label,
    currentSeasonId: current.id,
    currentTitleId: current.titleId,
  }
}

/**
 * The site name of each member (`player_profiles.player_name`), by player id. A failed read leaves
 * the map empty: the pages then show the gamertag, never an error.
 */
async function loadSiteNames(playerIds: readonly number[]): Promise<Map<number, string | null>> {
  try {
    const profiles = await listNewsProfiles([...playerIds])
    return new Map([...profiles].map(([id, p]) => [id, p.name] as const))
  } catch {
    return new Map()
  }
}

/** Every approved deal (members and AI players), as page views. */
export async function loadPublicContracts(): Promise<{
  views: ContractView[]
  clock: (SeasonClock & { currentTitleId: number }) | null
}> {
  try {
    const [rows, clock] = await Promise.all([listApprovedContracts(), loadSeasonClock()])
    if (clock === null) return { views: [], clock: null }
    const ids = rows.flatMap((r) => (r.playerId === null ? [] : [r.playerId]))
    const names = await loadSiteNames(ids)
    return {
      views: rows.map((r) =>
        contractView(r, clock, r.playerId === null ? null : (names.get(r.playerId) ?? null)),
      ),
      clock,
    }
  } catch {
    return { views: [], clock: null }
  }
}

/**
 * Each deal with its position and this title's points. A failed read leaves members in the unknown
 * group and out of the value pick; it never blanks the page.
 */
async function loadCapEntries(
  views: readonly ContractView[],
  clock: SeasonClock & { currentTitleId: number },
): Promise<CapEntry[]> {
  const [preferred, skaters] = await Promise.all([
    listPlayerPreferredPositions().catch(() => new Map<number, string>()),
    getEASkaterStats(clock.currentTitleId).catch(() => []),
  ])
  const eaPosition = new Map(skaters.map((s) => [s.playerId, s.position] as const))
  const points = new Map(skaters.map((s) => [s.playerId, s.points] as const))
  const positionOf = (id: number) => preferred.get(id) ?? eaPosition.get(id) ?? null
  return views.map((view) => ({
    view,
    group: groupOfView(view, positionOf),
    points: view.playerId === null ? null : (points.get(view.playerId) ?? null),
    position: view.position ?? (view.playerId === null ? null : positionOf(view.playerId)),
  }))
}

/**
 * The payroll breakdown of these deals: positions (the profile's preferred position, else the
 * position EA reports) and this title's points.
 */
export async function loadCapBreakdown(
  views: readonly ContractView[],
  clock: SeasonClock & { currentTitleId: number },
): Promise<CapBreakdown> {
  return buildBreakdown(await loadCapEntries(views, clock), clock)
}

/** The roster cap summary (tiles, share bar, panels) of these deals. */
export async function loadCapSummary(
  views: readonly ContractView[],
  clock: SeasonClock & { currentTitleId: number },
): Promise<CapSummary> {
  return buildCapSummary(await loadCapEntries(views, clock), clock)
}

export async function loadPlayerContract(playerId: number): Promise<PlayerContractState> {
  try {
    const [eligible, row, clock] = await Promise.all([
      isContractPlayer(playerId),
      getApprovedContract(playerId),
      loadSeasonClock(),
    ])
    if (!eligible || clock === null) return { kind: 'hidden' }
    return row === null ? { kind: 'none' } : { kind: 'deal', view: contractView(row, clock) }
  } catch {
    return { kind: 'hidden' }
  }
}

function nameOf(
  names: ReadonlyMap<number, string> | undefined,
  playerId: number,
): { name: string } | Record<string, never> {
  const name = names?.get(playerId)
  return name === undefined ? {} : { name }
}

/** The rule's inputs and proposals for these players. Admin only. */
export async function loadProposals(
  playerIds: readonly number[],
  clock?: ProposalClock,
  names?: ReadonlyMap<number, string>,
): Promise<{
  inputs: ProposalInput[]
  proposals: Map<number, Proposal>
}> {
  const [rows, preferred] = await Promise.all([
    listContractHistory(),
    listPlayerPreferredPositions(),
  ])
  const histories = mergeHistory(rows)
  const inputs = playerIds.map((playerId) => ({
    playerId,
    lines: histories.get(playerId) ?? [],
    preferredPosition: preferred.get(playerId) ?? null,
    ...nameOf(names, playerId),
  }))
  return { inputs, proposals: proposeAll(inputs, clock) }
}
