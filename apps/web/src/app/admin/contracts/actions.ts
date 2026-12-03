'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  approveAllContractProposals,
  approveContractProposal,
  isContractPlayer,
  saveContractProposal,
  saveGmContract,
  setClubSeasonEnd,
  startNextClubSeason,
} from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import { loadProposals, loadSeasonClock } from '@/lib/contracts/load'
import {
  approveAllBox,
  approveBox,
  editApproveBox,
  proposeAgainBox,
  setSeasonEndBox,
  startSeasonBox,
  type ContractActionDeps,
  type ContractNotice,
} from './contract-actions'

/** GM actions of /admin/contracts. The rules live in `contract-actions.ts` (tested with fakes). */

const deps: ContractActionDeps = {
  requireAdmin: async () => {
    const user = await requireAdmin()
    return { playerId: user.playerId, name: user.gamertag ?? user.name }
  },
  now: () => new Date(),
  currentSeason: async () => {
    const clock = await loadSeasonClock()
    return clock === null
      ? null
      : {
          titleId: clock.currentTitleId,
          seasonId: clock.currentSeasonId,
          label: clock.currentLabel,
        }
  },
  isMember: isContractPlayer,
  freshProposal: async (playerId) => {
    const clock = await loadSeasonClock()
    const { proposals } = await loadProposals(
      [playerId],
      clock === null ? undefined : { calendar: clock.calendar, currentIndex: clock.currentIndex },
    )
    return proposals.get(playerId) ?? null
  },
  saveProposal: saveContractProposal,
  approveProposal: approveContractProposal,
  saveGmDeal: saveGmContract,
  approveAll: approveAllContractProposals,
  setSeasonEnd: setClubSeasonEnd,
  startSeason: startNextClubSeason,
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

export async function approveAllContractsAction(): Promise<void> {
  back(await approveAllBox(deps))
}

export async function setSeasonEndAction(formData: FormData): Promise<void> {
  back(await setSeasonEndBox(formData, deps))
}

export async function startSeasonAction(formData: FormData): Promise<void> {
  back(await startSeasonBox(formData, deps))
}
