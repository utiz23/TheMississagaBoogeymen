import {
  getApprovedContract,
  getContractStatInputs,
  isContractPlayer,
  listAllGameTitles,
  listApprovedContracts,
  listContractMembers,
} from '@eanhl/db/queries'
import { pickDefaultTitle } from '@/lib/title-resolver'
import { proposeAll, type Proposal, type ProposalInput } from './proposal'
import { buildProposalInputs } from './stats'
import { contractView, type ContractView, type PlayerContractState, type TitleClock } from './view'

/**
 * Server-side loaders for the contract pages. The public ones fail soft: before migration 0088 is
 * applied (or when the read fails) they return no deals and the pages show nothing, never an error.
 */

/** The default title and every title's release order: where "now" is for years left. */
export async function loadTitleClock(): Promise<(TitleClock & { currentTitleId: number }) | null> {
  const titles = await listAllGameTitles()
  const current = pickDefaultTitle(titles)
  if (current === null) return null
  if (current.releaseOrder === null) return null
  return {
    titleOrders: titles.flatMap((t) => (t.releaseOrder === null ? [] : [t.releaseOrder])),
    currentOrder: current.releaseOrder,
    currentName: current.name,
    currentTitleId: current.id,
  }
}

/** Every approved deal of a current or past member (no guests, no AI goalies), as page views. */
export async function loadPublicContracts(): Promise<{
  views: ContractView[]
  clock: TitleClock | null
}> {
  try {
    const [rows, clock] = await Promise.all([listApprovedContracts(), loadTitleClock()])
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
      loadTitleClock(),
    ])
    if (!eligible || clock === null) return { kind: 'hidden' }
    return row === null ? { kind: 'none' } : { kind: 'deal', view: contractView(row, clock) }
  } catch {
    return { kind: 'hidden' }
  }
}

/** The rule's inputs and proposals for every current member of the default title. Admin only. */
export async function loadProposals(titleId: number, titleName: string) {
  const members = await listContractMembers(titleId)
  const stats = await getContractStatInputs(
    members.map((m) => m.id),
    titleId,
  )
  const inputs: ProposalInput[] = buildProposalInputs(
    members.map((m) => m.id),
    stats,
  )
  const proposals: Map<number, Proposal> = proposeAll(inputs, titleName)
  return { members, inputs, proposals }
}
