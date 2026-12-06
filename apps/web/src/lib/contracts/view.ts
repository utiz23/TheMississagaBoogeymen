import type { PublicContractRow } from '@eanhl/db/queries'
import { headingName } from '../format.ts'
import {
  formatCapHit,
  termCompact,
  termShort,
  typeDetail,
  typeLabel,
  type ContractTypeId,
} from './format.ts'
import {
  firstSeasonOfTitle,
  lastSeasonIndex,
  seasonAt,
  seasonIndexById,
  seasonsLeft,
  type SeasonCalendar,
} from './seasons.ts'
import { CAP_LIMIT } from './size.ts'
import { contractState, type ContractState } from './years.ts'

/**
 * One approved deal as the pages show it. Plain data (no Date), safe to pass to a client
 * component. Built only from a `PublicContractRow`, which has no GM note and no proposal text.
 */
export interface ContractView {
  /** Null for an AI skater (no player page, never a link). */
  playerId: number | null
  gamertag: string
  /**
   * The name the pages show: the site name the player page heading uses (profile name, else the
   * gamertag, shortened the same way). An AI player keeps the AI name as stored.
   */
  name: string
  jerseyNumber: number | null
  /** AI skater position from the GM (LD, RD, RW), when known. */
  position: string | null
  isAi: boolean
  /** An AI skater (a call-up from the Oregon Outlaws): no player page, no link. */
  callUp: boolean
  /** The page may link to the player page (a member who is not a call-up). */
  linkable: boolean
  contractType: ContractTypeId
  typeText: string
  /** The type with the entry-level rule spelled out ("Entry-level (2-way)"). */
  typeDetail: string
  capHit: number
  capText: string
  /** Length in club seasons (name kept from part A: the table reads `lengthYears`). */
  lengthYears: number
  termText: string
  /** Narrow term for the player card ("3 szn"). */
  termCompact: string
  /** Title of the signing season ("NHL 26"). */
  signedTitleName: string
  /** "Season 3, NHL 26". */
  signedLabel: string
  /** "S3 NHL 26" (cards). */
  signedShort: string
  /** Seasons left, now (0 = free agent). Name kept from part A: the table reads `yearsLeft`. */
  yearsLeft: number
  state: ContractState
  /** "contract year", "3 seasons left", "free agent". */
  leftText: string
  /** The last season of the deal ("Season 4, NHL 28"), or null when it cannot be named. */
  runsThrough: string | null
  /** The last season of the deal in the short form ("S4 NHL 28"), for the narrow places. */
  runsThroughShort: string | null
  /** "Expires end of Season 4, NHL 28", or "Expired end of ..." for a free agent. */
  expiresText: string | null
}

/** Where "now" is: the season calendar and the running season. */
export interface SeasonClock {
  calendar: SeasonCalendar
  currentIndex: number
  /** "Season 2, NHL 27". */
  currentLabel: string
}

export function leftText(state: ContractState, left: number): string {
  if (state === 'free-agent') return 'free agent'
  if (state === 'contract-year') return 'contract year'
  return `${String(left)} seasons left`
}

/** Where the season of a deal sits in the line (by id; the first season of its title as a fallback). */
function signedIndexOf(row: PublicContractRow, cal: SeasonCalendar): number {
  const byId = seasonIndexById(cal, row.signedSeasonId)
  if (byId !== null) return byId
  return (row.signedTitleOrder === null ? null : firstSeasonOfTitle(cal, row.signedTitleOrder)) ?? 0
}

/**
 * The name a contract page shows. A member: what the player page heading shows (`headingName` of
 * the profile name, else the gamertag). An AI player: the stored AI name, unchanged.
 */
export function displayNameOf(row: PublicContractRow, profileName: string | null): string {
  if (row.isAi) return row.gamertag
  const site = profileName?.trim() ?? ''
  return headingName(site === '' ? row.gamertag : site)
}

export function contractView(
  row: PublicContractRow,
  clock: SeasonClock,
  profileName: string | null = null,
): ContractView {
  const signedIndex = signedIndexOf(row, clock.calendar)
  const left = seasonsLeft(row.lengthYears, signedIndex, clock.currentIndex)
  const state = contractState(left)
  const signed = seasonAt(clock.calendar, signedIndex)
  const end = seasonAt(clock.calendar, lastSeasonIndex(row.lengthYears, signedIndex))
  const callUp = row.isAi && row.aiGoalieSide === null
  return {
    playerId: row.playerId,
    gamertag: row.gamertag,
    name: displayNameOf(row, profileName),
    jerseyNumber: row.jerseyNumber,
    position: row.aiPosition,
    isAi: row.isAi,
    callUp,
    linkable: row.playerId !== null && !callUp,
    contractType: row.contractType,
    typeText: typeLabel(row.contractType),
    typeDetail: typeDetail(row.contractType),
    capHit: row.capHit,
    capText: formatCapHit(row.capHit),
    lengthYears: row.lengthYears,
    termText: termShort(row.lengthYears),
    termCompact: termCompact(row.lengthYears),
    signedTitleName: signed?.titleName ?? row.signedTitleName,
    signedLabel: signed?.label ?? row.signedTitleName,
    signedShort: signed?.short ?? row.signedTitleName,
    yearsLeft: left,
    state,
    leftText: leftText(state, left),
    runsThrough: end?.label ?? null,
    runsThroughShort: end?.short ?? null,
    expiresText:
      end === null ? null : `${state === 'free-agent' ? 'Expired' : 'Expires'} end of ${end.label}`,
  }
}

/** The payroll and the counts the /contracts page leads with. Free agents add no cap hit. */
export interface ContractSummary {
  /** Cap hits of the deals that are running now. */
  payroll: number
  capLimit: number
  /** Room under the cap (negative when over). */
  capSpace: number
  signed: number
  freeAgents: number
  /** Deals in their last season (contract year, still signed). */
  expiring: number
  top: ContractView | null
}

export function summarize(views: readonly ContractView[]): ContractSummary {
  const live = views.filter((v) => v.state !== 'free-agent')
  const top = live.reduce<ContractView | null>(
    (best, v) => (best === null || v.capHit > best.capHit ? v : best),
    null,
  )
  const payroll = live.reduce((s, v) => s + v.capHit, 0)
  return {
    payroll,
    capLimit: CAP_LIMIT,
    capSpace: CAP_LIMIT - payroll,
    signed: live.length,
    freeAgents: views.length - live.length,
    expiring: live.filter((v) => v.state === 'contract-year').length,
    top,
  }
}

/**
 * What a player's page shows: `deal` (an approved deal), `none` (a member with no approved deal:
 * "no approved deal"), or `hidden` (not a member, or the read failed: show nothing at all).
 */
export type PlayerContractState =
  | { kind: 'deal'; view: ContractView }
  | { kind: 'none' }
  | { kind: 'hidden' }

/** One deal as the skater table's CONTRACTS tab reads it (same shape as `TableContract` there). */
export interface TableContractInput {
  /** The site name of the player (the CONTRACTS tab shows it instead of the gamertag). */
  name: string
  capHit: number
  capText: string
  contractType: ContractTypeId
  typeText: string
  lengthYears: number
  termText: string
  yearsLeft: number
  state: ContractState
}

/**
 * The table's deals keyed by player id. A free agent has no current cap hit, so a free agent is
 * left out (the cells then read "—"). An AI skater has no player id and is left out too.
 */
export function toTableContracts(
  views: readonly ContractView[],
): Record<number, TableContractInput> {
  const out: Record<number, TableContractInput> = {}
  for (const v of views) {
    if (v.state === 'free-agent' || v.playerId === null || v.callUp) continue
    out[v.playerId] = {
      name: v.name,
      capHit: v.capHit,
      capText: v.capText,
      contractType: v.contractType,
      typeText: v.typeText,
      lengthYears: v.lengthYears,
      termText: v.termText,
      yearsLeft: v.yearsLeft,
      state: v.state,
    }
  }
  return out
}
