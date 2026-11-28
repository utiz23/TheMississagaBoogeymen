import type { ContractRow } from '@eanhl/db/queries'
import { formatCapHit, termLong, typeLabel, type ContractTypeId } from './format.ts'
import type { Proposal, ProposalInput } from './proposal.ts'
import { contractState, yearsLeft, type ContractState } from './years.ts'
import type { TitleClock } from './view.ts'

/**
 * The admin page's rows (/admin/contracts): every current member with the proposal, the current
 * deal and a short history. Pure; the page loads the inputs. This is the only place that reads a
 * proposal's "why" or the GM note: the public pages never get a `ContractRow`.
 */

export interface DealSummary {
  id: number
  contractType: ContractTypeId
  capHit: number
  lengthYears: number
  capText: string
  typeText: string
  termText: string
  signedTitleName: string
  proposedBy: 'site' | 'gm'
  why: string | null
  gmNote: string | null
}

export interface CurrentDeal extends DealSummary {
  yearsLeft: number
  state: ContractState
}

/** The proposal the page shows: the stored one, or a fresh one from the rule not saved yet. */
export interface ShownProposal {
  contractType: ContractTypeId
  capHit: number
  lengthYears: number
  capText: string
  typeText: string
  termText: string
  why: string
  /** True when it is stored (a "Propose again" or an earlier look); false when only computed now. */
  saved: boolean
}

export type AdminStatus = 'waiting' | 'free-agent' | 'proposal-open' | 'approved'

export interface AdminRow {
  playerId: number
  gamertag: string
  jerseyNumber: number | null
  titleGames: number
  totalGames: number
  current: CurrentDeal | null
  proposal: ShownProposal
  status: AdminStatus
  /** Replaced deals, newest first (at most `HISTORY_LIMIT`). */
  history: DealSummary[]
}

export const HISTORY_LIMIT = 3

export interface AdminMember {
  id: number
  gamertag: string
  jerseyNumber: number | null
}

function summary(r: ContractRow): DealSummary {
  return {
    id: r.id,
    contractType: r.contractType,
    capHit: r.capHit,
    lengthYears: r.lengthYears,
    capText: formatCapHit(r.capHit),
    typeText: typeLabel(r.contractType),
    termText: termLong(r.lengthYears),
    signedTitleName: r.signedTitleName,
    proposedBy: r.proposedBy,
    why: r.why,
    gmNote: r.gmNote,
  }
}

/** True when the stored proposal still equals what the rule says now (so the page can say so). */
export function sameDeal(
  a: { contractType: string; capHit: number; lengthYears: number },
  b: { contractType: string; capHit: number; lengthYears: number },
): boolean {
  return (
    a.contractType === b.contractType && a.capHit === b.capHit && a.lengthYears === b.lengthYears
  )
}

export function buildAdminRows(args: {
  members: readonly AdminMember[]
  /** Every deal row of these members, any status. */
  deals: readonly ContractRow[]
  inputs: readonly ProposalInput[]
  proposals: ReadonlyMap<number, Proposal>
  clock: TitleClock
}): AdminRow[] {
  return args.members.map((m) => {
    const mine = args.deals.filter((d) => d.playerId === m.id)
    const approved = mine.find((d) => d.status === 'approved') ?? null
    const stored = mine.find((d) => d.status === 'proposed') ?? null
    const fresh = args.proposals.get(m.id)
    const input = args.inputs.find((i) => i.playerId === m.id)

    let current: CurrentDeal | null = null
    if (approved !== null) {
      const left = yearsLeft(approved, args.clock.titleOrders, args.clock.currentOrder)
      current = { ...summary(approved), yearsLeft: left, state: contractState(left) }
    }

    // The stored proposal wins (it is what "Approve" acts on); with none, show the rule's output now.
    const shownSource =
      stored !== null
        ? {
            contractType: stored.contractType,
            capHit: stored.capHit,
            lengthYears: stored.lengthYears,
            why: stored.why ?? '',
            saved: true,
          }
        : {
            contractType: fresh?.contractType ?? ('one-way' as const),
            capHit: fresh?.capHit ?? 0,
            lengthYears: fresh?.lengthYears ?? 1,
            why: fresh?.why ?? '',
            saved: false,
          }
    const proposal: ShownProposal = {
      ...shownSource,
      capText: formatCapHit(shownSource.capHit),
      typeText: typeLabel(shownSource.contractType),
      termText: termLong(shownSource.lengthYears),
    }

    const status: AdminStatus =
      current === null
        ? 'waiting'
        : current.state === 'free-agent'
          ? 'free-agent'
          : stored !== null
            ? 'proposal-open'
            : 'approved'

    return {
      playerId: m.id,
      gamertag: m.gamertag,
      jerseyNumber: m.jerseyNumber,
      titleGames: input?.titleGames ?? 0,
      totalGames: input?.totalGames ?? 0,
      current,
      proposal,
      status,
      history: mine
        .filter((d) => d.status === 'replaced' && d.approvedAt !== null)
        .slice(0, HISTORY_LIMIT)
        .map(summary),
    }
  })
}

/** Rows that need the GM first, then the rest; each group A to Z by gamertag. */
export function sortAdminRows(rows: readonly AdminRow[]): AdminRow[] {
  const rank = (s: AdminStatus) => (s === 'approved' ? 1 : 0)
  return [...rows].sort(
    (a, b) =>
      rank(a.status) - rank(b.status) ||
      a.gamertag.toLowerCase().localeCompare(b.gamertag.toLowerCase()),
  )
}
