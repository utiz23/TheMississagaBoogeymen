'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  addMemoryEventWithAudit,
  decideClaimWithAudit,
  setClaimSwitchWithAudit,
  setMemoryToWritersWithAudit,
} from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import { setMemoryBox } from './memory-box-actions'
import {
  addEventBox,
  decideClaimBox,
  setClaimSwitchBox,
  type ClaimBoxDeps,
} from './memory-claim-box-actions'

/** The memory switch (bot memory, step 1): admin only, logged, default off. */
export async function setMemoryAction(formData: FormData): Promise<void> {
  const notice = await setMemoryBox(formData, {
    requireAdmin: async () => {
      const user = await requireAdmin()
      return { playerId: user.playerId, name: user.gamertag ?? user.name }
    },
    now: () => new Date(),
    setMemoryToWritersWithAudit,
  })
  revalidatePath('/admin/press-box', 'layout')
  redirect(`/admin/press-box/memory?notice=${notice.code}`)
}

/** The claim deps: the real admin check first, then the real logged queries (bot memory, step 2). */
const claimDeps: ClaimBoxDeps = {
  requireAdmin: async () => {
    const user = await requireAdmin()
    return { playerId: user.playerId, name: user.gamertag ?? user.name }
  },
  now: () => new Date(),
  decideClaimWithAudit,
  addMemoryEventWithAudit,
  setClaimSwitchWithAudit,
}

function done(code: string): never {
  revalidatePath('/admin/press-box', 'layout')
  redirect(`/admin/press-box/memory?notice=${code}`)
}

/** Confirm or reject one stored claim. Admin only, logged. */
export async function decideClaimAction(formData: FormData): Promise<void> {
  done((await decideClaimBox(formData, claimDeps)).code)
}

/** Add one event the GM typed to the journal. Admin only, logged. */
export async function addEventAction(formData: FormData): Promise<void> {
  done((await addEventBox(formData, claimDeps)).code)
}

/** One of the two claim switches (extract, to writers). Admin only, logged, default off. */
export async function setClaimSwitchAction(formData: FormData): Promise<void> {
  done((await setClaimSwitchBox(formData, claimDeps)).code)
}
