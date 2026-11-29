import {
  getApprovedContract,
  isContractPlayer,
  listApprovedContracts,
  listClubSeasons,
  listContractHistory,
  listPlayerPreferredPositions,
} from '@eanhl/db/queries'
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

/** Every approved deal (members and AI players), as page views. */
export async function loadPublicContracts(): Promise<{
  views: ContractView[]
  clock: SeasonClock | null
}> {
  try {
    const [rows, clock] = await Promise.all([listApprovedContracts(), loadSeasonClock()])
    if (clock === null) return { views: [], clock: null }
    return { views: rows.map((r) => contractView(r, clock)), clock }
  } catch {
    return { views: [], clock: null }
  }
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
