'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { setMemoryToWritersWithAudit } from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import { setMemoryBox } from './memory-box-actions'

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
