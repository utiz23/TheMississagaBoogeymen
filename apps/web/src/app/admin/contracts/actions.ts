'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  approveContractProposal,
  listContractMembers,
  saveContractProposal,
  saveGmContract,
} from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import { loadProposals, loadTitleClock } from '@/lib/contracts/load'
import {
  approveBox,
  editApproveBox,
  proposeAgainBox,
  type ContractActionDeps,
  type ContractNotice,
} from './contract-actions'

/** GM actions of /admin/contracts. The rules live in `contract-actions.ts` (tested with fakes). */

const deps: ContractActionDeps = {
  requireAdmin,
  now: () => new Date(),
  currentTitle: async () => {
    const clock = await loadTitleClock()
    return clock === null ? null : { id: clock.currentTitleId, name: clock.currentName }
  },
  isMember: async (playerId, titleId) =>
    (await listContractMembers(titleId)).some((m) => m.id === playerId),
  freshProposal: async (playerId, title) =>
    (await loadProposals(title.id, title.name)).proposals.get(playerId) ?? null,
  saveProposal: saveContractProposal,
  approveProposal: approveContractProposal,
  saveGmDeal: saveGmContract,
}

function back(notice: ContractNotice): never {
  if (notice.ok) {
    // A deal changed: the roster, the player pages, the cards and /contracts all show it.
    revalidatePath('/roster', 'layout')
    revalidatePath('/contracts')
    redirect(`/admin/contracts?result=${notice.code}`)
  }
  if (notice.code === 'bad_input') {
    redirect(`/admin/contracts?error=${encodeURIComponent(notice.message)}`)
  }
  redirect(`/admin/contracts?result=${notice.code}`)
}

export async function approveContractAction(formData: FormData): Promise<void> {
  back(await approveBox(formData, deps))
}

export async function editApproveContractAction(formData: FormData): Promise<void> {
  back(await editApproveBox(formData, deps))
}

export async function proposeAgainAction(formData: FormData): Promise<void> {
  back(await proposeAgainBox(formData, deps))
}
