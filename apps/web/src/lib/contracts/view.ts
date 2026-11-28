import type { PublicContractRow } from '@eanhl/db/queries'
import {
  formatCapHit,
  termShort,
  titleNameOffset,
  typeLabel,
  type ContractTypeId,
} from './format.ts'
import { contractState, yearsLeft, type ContractState } from './years.ts'

/**
 * One approved deal as the pages show it. Plain data (no Date), safe to pass to a client
 * component. Built only from a `PublicContractRow`, which has no GM note and no proposal text.
 */
export interface ContractView {
  playerId: number
  gamertag: string
  jerseyNumber: number | null
  contractType: ContractTypeId
  typeText: string
  capHit: number
  capText: string
  lengthYears: number
  termText: string
  signedTitleName: string
  yearsLeft: number
  state: ContractState
  /** "contract year", "3 left", "free agent". */
  leftText: string
  /** Last title of the deal ("NHL 28"), or null when the title name has no number. */
  runsThrough: string | null
}

/** Where "now" is: every title's release order and the current (default) title. */
export interface TitleClock {
  titleOrders: readonly number[]
  currentOrder: number
  currentName: string
}

export function leftText(state: ContractState, left: number): string {
  if (state === 'free-agent') return 'free agent'
  if (state === 'contract-year') return 'contract year'
  return `${String(left)} left`
}

export function contractView(row: PublicContractRow, clock: TitleClock): ContractView {
  const left = yearsLeft(row, clock.titleOrders, clock.currentOrder)
  const state = contractState(left)
  return {
    playerId: row.playerId,
    gamertag: row.gamertag,
    jerseyNumber: row.jerseyNumber,
    contractType: row.contractType,
    typeText: typeLabel(row.contractType),
    capHit: row.capHit,
    capText: formatCapHit(row.capHit),
    lengthYears: row.lengthYears,
    termText: termShort(row.lengthYears),
    signedTitleName: row.signedTitleName,
    yearsLeft: left,
    state,
    leftText: leftText(state, left),
    runsThrough: titleNameOffset(row.signedTitleName, row.lengthYears - 1),
  }
}

/** The team total and the counts the /contracts page leads with. Free agents add no cap hit. */
export interface ContractSummary {
  totalCap: number
  signed: number
  freeAgents: number
  /** Deals in their last year (contract year, still signed). */
  expiring: number
  top: ContractView | null
}

export function summarize(views: readonly ContractView[]): ContractSummary {
  const live = views.filter((v) => v.state !== 'free-agent')
  const top = live.reduce<ContractView | null>(
    (best, v) => (best === null || v.capHit > best.capHit ? v : best),
    null,
  )
  return {
    totalCap: live.reduce((s, v) => s + v.capHit, 0),
    signed: live.length,
    freeAgents: views.length - live.length,
    expiring: live.filter((v) => v.state === 'contract-year').length,
    top,
  }
}

/**
 * What a player's page shows: `deal` (an approved deal), `none` (a member with no approved deal:
 * "no approved deal"), or `hidden` (an AI goalie, or the read failed: show nothing at all).
 */
export type PlayerContractState =
  | { kind: 'deal'; view: ContractView }
  | { kind: 'none' }
  | { kind: 'hidden' }

/** One deal as the skater table's CONTRACTS tab reads it (same shape as `TableContract` there). */
export interface TableContractInput {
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
 * left out (the cells then read "—").
 */
export function toTableContracts(
  views: readonly ContractView[],
): Record<number, TableContractInput> {
  const out: Record<number, TableContractInput> = {}
  for (const v of views) {
    if (v.state === 'free-agent') continue
    out[v.playerId] = {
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
