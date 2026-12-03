import type { ContractRow } from '@eanhl/db/queries'
import { formatCapHit, termLong, typeDetail, type ContractTypeId } from './format.ts'
import { knownGames, type Proposal, type ProposalInput } from './proposal.ts'
import {
  firstSeasonOfTitle,
  lastSeasonIndex,
  seasonAt,
  seasonIndexById,
  seasonsLeft,
} from './seasons.ts'
import { contractState, type ContractState } from './years.ts'
import type { SeasonClock } from './view.ts'

/**
 * The admin page's rows (/admin/contracts): every member and AI player with a deal (and every
 * current member) with the proposal, the current deal and a short history. Pure; the page loads
 * the inputs. This is the only place that reads a proposal's "why" or the GM note: the public
 * pages never get a `ContractRow`.
 */

export interface DealSummary {
  id: number
  contractType: ContractTypeId
  capHit: number
  lengthYears: number
  capText: string
  typeText: string
  termText: string
  /** "Season 3, NHL 26". */
  signedLabel: string
  /** "Season 4, NHL 28". */
  endsLabel: string | null
  /** 'office' = a front office deal (migration 0093). */
  proposedBy: 'site' | 'gm' | 'office'
  why: string | null
  /** The in-depth explanation (admin page only). */
  explanation: string | null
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
  signedLabel: string | null
  endsLabel: string | null
  why: string
  /** The in-depth explanation (admin page only); empty when none. */
  explanation: string
  /** True when it is stored (a backfill, a "Propose again" or an earlier look); false when only computed now. */
  saved: boolean
  /** False for an AI skater with no stored proposal (nothing to show). */
  exists: boolean
}

export type AdminStatus = 'waiting' | 'free-agent' | 'proposal-open' | 'approved'

export interface AdminRow {
  /** Null for an AI skater with no `players` row: the per-row buttons do not apply. */
  playerId: number | null
  gamertag: string
  jerseyNumber: number | null
  position: string | null
  isAi: boolean
  knownGames: number
  current: CurrentDeal | null
  proposal: ShownProposal
  status: AdminStatus
  /** Replaced deals, newest first (at most `HISTORY_LIMIT`). */
  history: DealSummary[]
  /** All replaced deals with an approval date (the length of the chain). */
  historyTotal: number
}

export const HISTORY_LIMIT = 4

export interface AdminMember {
  playerId: number | null
  /** Gamertag, or an AI skater's name. */
  name: string
  jerseyNumber: number | null
  position?: string | null
  isAi?: boolean
}

function seasonWords(row: ContractRow, clock: SeasonClock) {
  const idx =
    seasonIndexById(clock.calendar, row.signedSeasonId) ??
    (row.signedTitleOrder === null
      ? null
      : firstSeasonOfTitle(clock.calendar, row.signedTitleOrder)) ??
    0
  return {
    index: idx,
    signed: seasonAt(clock.calendar, idx)?.label ?? row.signedTitleName,
    ends: seasonAt(clock.calendar, lastSeasonIndex(row.lengthYears, idx))?.label ?? null,
  }
}

function summary(r: ContractRow, clock: SeasonClock): DealSummary {
  const w = seasonWords(r, clock)
  return {
    id: r.id,
    contractType: r.contractType,
    capHit: r.capHit,
    lengthYears: r.lengthYears,
    capText: formatCapHit(r.capHit),
    typeText: typeDetail(r.contractType),
    termText: termLong(r.lengthYears),
    signedLabel: w.signed,
    endsLabel: w.ends,
    proposedBy: r.proposedBy,
    why: r.why,
    explanation: r.explanation,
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

const ownedBy = (d: ContractRow, m: AdminMember): boolean =>
  m.playerId !== null
    ? d.playerId === m.playerId
    : d.playerId === null && (d.aiName ?? '').toLowerCase() === m.name.toLowerCase()

export function buildAdminRows(args: {
  members: readonly AdminMember[]
  /** Every deal row of these members, any status. */
  deals: readonly ContractRow[]
  inputs: readonly ProposalInput[]
  proposals: ReadonlyMap<number, Proposal>
  clock: SeasonClock
}): AdminRow[] {
  return args.members.map((m) => {
    const mine = args.deals.filter((d) => ownedBy(d, m))
    const approved = mine.find((d) => d.status === 'approved') ?? null
    const stored = mine.find((d) => d.status === 'proposed') ?? null
    const fresh = m.playerId === null ? undefined : args.proposals.get(m.playerId)
    const input =
      m.playerId === null ? undefined : args.inputs.find((i) => i.playerId === m.playerId)

    let current: CurrentDeal | null = null
    if (approved !== null) {
      const w = seasonWords(approved, args.clock)
      const left = seasonsLeft(approved.lengthYears, w.index, args.clock.currentIndex)
      current = { ...summary(approved, args.clock), yearsLeft: left, state: contractState(left) }
    }

    // The stored proposal wins (it is what "Approve" acts on); with none, show the rule's output now.
    let proposal: ShownProposal
    if (stored !== null) {
      const w = seasonWords(stored, args.clock)
      proposal = {
        contractType: stored.contractType,
        capHit: stored.capHit,
        lengthYears: stored.lengthYears,
        capText: formatCapHit(stored.capHit),
        typeText: typeDetail(stored.contractType),
        termText: termLong(stored.lengthYears),
        signedLabel: w.signed,
        endsLabel: w.ends,
        why: stored.why ?? '',
        explanation: stored.explanation ?? '',
        saved: true,
        exists: true,
      }
    } else {
      const contractType = fresh?.contractType ?? ('one-way' as const)
      const capHit = fresh?.capHit ?? 0
      const lengthYears = fresh?.lengthYears ?? 1
      const startsNow = seasonAt(args.clock.calendar, args.clock.currentIndex)
      proposal = {
        contractType,
        capHit,
        lengthYears,
        capText: formatCapHit(capHit),
        typeText: typeDetail(contractType),
        termText: termLong(lengthYears),
        signedLabel: startsNow?.label ?? null,
        endsLabel:
          seasonAt(args.clock.calendar, lastSeasonIndex(lengthYears, args.clock.currentIndex))
            ?.label ?? null,
        why: fresh?.why ?? '',
        explanation: fresh?.explanation ?? '',
        saved: false,
        exists: fresh !== undefined,
      }
    }

    const status: AdminStatus =
      current === null
        ? 'waiting'
        : current.state === 'free-agent'
          ? stored !== null
            ? 'proposal-open'
            : 'free-agent'
          : stored !== null
            ? 'proposal-open'
            : 'approved'

    const replaced = mine.filter((d) => d.status === 'replaced' && d.approvedAt !== null)
    return {
      playerId: m.playerId,
      gamertag: m.name,
      jerseyNumber: m.jerseyNumber,
      position: m.position ?? null,
      isAi: m.isAi ?? false,
      knownGames: input === undefined ? 0 : knownGames(input.lines),
      current,
      proposal,
      status,
      history: replaced.slice(0, HISTORY_LIMIT).map((d) => summary(d, args.clock)),
      historyTotal: replaced.length,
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

/** How many open proposals wait for "Approve all" (stored proposals, any owner). */
export function openProposalCount(rows: readonly AdminRow[]): number {
  return rows.filter((r) => r.proposal.saved && r.proposal.exists).length
}
