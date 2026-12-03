import type { PublicContractRow } from '@eanhl/db/queries'
import { buildCapSummary, type CapEntry } from '../contracts/cap.ts'
import { firstSeasonOfTitle, seasonAt, seasonIndexById } from '../contracts/seasons.ts'
import { CAP_LIMIT, MAX_SEASONS } from '../contracts/size.ts'
import { contractView, type ContractView, type SeasonClock } from '../contracts/view.ts'
import { isAuthorized, jsonNoStore, notFound, unavailable, type InternalAuth } from './http.ts'

/**
 * The cap sheet Dot reads (front office design 8.2): payroll, cap, space, payroll in each coming
 * season, and every running approved deal. All of it is already public on /contracts. It holds no
 * GM note, no proposal text and no stat. The response is built field by field, so a private
 * column can never ride along by a spread.
 */

/** One running approved deal, in the shape `capCheck` (F4) takes. */
export interface CapSheetDeal {
  /** `p<player id>` for a member (an AI goalie too), `ai:<name>` for an AI skater. */
  ownerKey: string
  playerId: number | null
  /** The name the contracts page shows. */
  name: string
  isAi: boolean
  contractType: ContractView['contractType']
  capHit: number
  lengthYears: number
  /** Place of the signing season in the club season line. */
  signedIndex: number
  /** Seasons left now, at least 1 (a free agent is not listed). */
  yearsLeft: number
}

export interface CapSheetSeason {
  /** 0 = this season, 1 = the next one, and so on. */
  k: number
  /** "Season 2, NHL 27", or null when the table cannot name it. */
  label: string | null
  /** Payroll of the deals still running in that season. */
  payroll: number
  /** The cap minus that payroll (negative when over). */
  space: number
}

export interface CapSheet {
  /** Place of the running season in the club season line (the `currentIndex` of `capCheck`). */
  currentIndex: number
  currentLabel: string
  cap: number
  payroll: number
  capSpace: number
  /** Seasons 0 to 7 from now. */
  payrollBySeason: CapSheetSeason[]
  /** Biggest cap hit first, ties by name. */
  deals: CapSheetDeal[]
}

/** What the loader reads: the approved deal rows, the clock, the site names. */
export interface CapSheetInput {
  rows: readonly PublicContractRow[]
  clock: SeasonClock
  /** Site name by player id; a missing name falls back to the gamertag. */
  names: ReadonlyMap<number, string | null>
}

export const ownerKeyOf = (row: Pick<PublicContractRow, 'playerId' | 'gamertag'>): string =>
  row.playerId === null ? `ai:${row.gamertag.trim().toLowerCase()}` : `p${String(row.playerId)}`

/** Where the signing season sits in the line: by id, else the first season of its title. */
function signedIndexOf(row: PublicContractRow, clock: SeasonClock): number {
  const byId = seasonIndexById(clock.calendar, row.signedSeasonId)
  if (byId !== null) return byId
  return (
    (row.signedTitleOrder === null
      ? null
      : firstSeasonOfTitle(clock.calendar, row.signedTitleOrder)) ?? 0
  )
}

export function buildCapSheet(input: CapSheetInput): CapSheet {
  const { rows, clock, names } = input
  const live = rows
    .map((row) => ({
      row,
      view: contractView(
        row,
        clock,
        row.playerId === null ? null : (names.get(row.playerId) ?? null),
      ),
    }))
    .filter((x) => x.view.state !== 'free-agent')
  const entries: CapEntry[] = live.map(({ view }) => ({ view, group: 'U', points: null }))
  const summary = buildCapSummary(entries, clock, CAP_LIMIT, MAX_SEASONS)
  const deals = live
    .map(
      ({ row, view }): CapSheetDeal => ({
        ownerKey: ownerKeyOf(row),
        playerId: row.playerId,
        name: view.name,
        isAi: view.isAi,
        contractType: view.contractType,
        capHit: view.capHit,
        lengthYears: view.lengthYears,
        signedIndex: signedIndexOf(row, clock),
        yearsLeft: view.yearsLeft,
      }),
    )
    .sort((a, b) => b.capHit - a.capHit || a.name.localeCompare(b.name))
  return {
    currentIndex: clock.currentIndex,
    currentLabel: clock.currentLabel,
    cap: summary.capLimit,
    payroll: summary.payroll,
    capSpace: summary.capSpace,
    payrollBySeason: summary.steps.map((s) => ({
      k: s.endsIn,
      label: seasonAt(clock.calendar, clock.currentIndex + s.endsIn)?.label ?? null,
      payroll: s.left,
      space: s.space,
    })),
    deals,
  }
}

export interface CapSheetDeps {
  /** Null when there is no running season yet. */
  load: () => Promise<CapSheetInput | null>
}

export async function handleCapSheet(auth: InternalAuth, deps: CapSheetDeps): Promise<Response> {
  if (!isAuthorized(auth)) return notFound()
  let input: CapSheetInput | null
  try {
    input = await deps.load()
  } catch {
    return unavailable()
  }
  // A failed read or a missing season is never "payroll 0": Dot would state a false cap space.
  if (input === null) return unavailable()
  return jsonNoStore(buildCapSheet(input))
}
