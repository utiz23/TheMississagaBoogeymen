'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  listPinCandidates,
  revokeAllSessionsExcept,
  setPlayerDiscordUserId,
  setPlayerPinned,
} from '@eanhl/db/queries'
import { getCurrentSessionId, requireAdmin } from '@/lib/auth'
import { parseDiscordIdForm } from '@/lib/discord-id-form'

/**
 * Admin hub actions (release C1). Each re-checks the caller is a signed-in
 * admin: a Server Action is reachable by its id whatever the page rendered.
 */

function playerIdFrom(formData: FormData): number | null {
  const id = Number(formData.get('playerId'))
  return Number.isInteger(id) && id > 0 ? id : null
}

/** Pin a player to the roster: they become a team member (player page, roster, carousel). */
export async function pinPlayerAction(formData: FormData): Promise<void> {
  await requireAdmin()
  const id = playerIdFrom(formData)
  // Only offered candidates: not an AI goalie, not already a member.
  if (id !== null && (await listPinCandidates()).some((p) => p.id === id)) {
    await setPlayerPinned(id, true)
    revalidatePath('/', 'layout')
  }
  redirect('/admin/players#roster-pins')
}

export async function unpinPlayerAction(formData: FormData): Promise<void> {
  await requireAdmin()
  const id = playerIdFrom(formData)
  if (id !== null) {
    await setPlayerPinned(id, false)
    revalidatePath('/', 'layout')
  }
  redirect('/admin/players#roster-pins')
}

/** End every session but the caller's own. Needs the confirm box ticked. */
export async function signOutEveryoneAction(formData: FormData): Promise<void> {
  await requireAdmin()
  if (formData.get('confirm') !== 'yes') redirect('/admin?signout=unconfirmed#sessions')
  const keep = await getCurrentSessionId()
  if (keep === null) redirect('/login')
  const ended = await revokeAllSessionsExcept(keep)
  redirect(`/admin?signout=${String(ended)}#sessions`)
}

/** Save or clear a player's manual Discord user ID (new-card unlock pings). */
export async function saveDiscordIdAction(formData: FormData): Promise<void> {
  await requireAdmin()
  const parsed = parseDiscordIdForm(formData)
  if ('error' in parsed) redirect('/admin/players?discord=invalid#discord-pings')
  await setPlayerDiscordUserId(parsed.playerId, parsed.id)
  redirect('/admin/players?discord=saved#discord-pings')
}
