'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  abortTalk,
  clearNoSign,
  freezeTalk,
  getClubSeason,
  listNegotiationsAdmin,
  listPressRoster,
  reopenTalk,
  resumeTalk,
  setFoLimits,
  setFoSwitch,
  setNoSign,
  undoOfficeDeal,
} from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import {
  abortTalkBox,
  addNoSignBox,
  clearNoSignBox,
  freezeTalkBox,
  reopenTalkBox,
  resumeTalkBox,
  setLimitsBox,
  setSwitchBox,
  undoTalkBox,
  type FoBoxDeps,
  type FoNotice,
} from './box-actions'

/** The real admin check and the real logged queries. The rules live in `box-actions.ts` (tested with fakes). */
const deps: FoBoxDeps = {
  requireAdmin: async () => {
    const user = await requireAdmin()
    return { playerId: user.playerId, name: user.gamertag ?? user.name }
  },
  now: () => new Date(),
  setSwitch: (a) => setFoSwitch(a),
  setLimits: (a) => setFoLimits(a),
  findTalk: async (talkId) => {
    const row = (await listNegotiationsAdmin(500)).find((t) => t.id === talkId)
    return row === undefined
      ? null
      : { playerId: row.playerId, gamertag: row.gamertag, name: row.name, state: row.state }
  },
  freezeTalk: (a) => freezeTalk(a),
  resumeTalk: (a) => resumeTalk(a),
  abortTalk: (a) => abortTalk(a),
  undoTalk: (a, now) => undoOfficeDeal(a, now),
  reopenTalk: (a) => reopenTalk(a),
  currentSeasonId: async (now) => (await getClubSeason(now))?.id ?? null,
  isRosterMember: async (playerId) =>
    (await listPressRoster()).some((p) => p.playerId === playerId),
  setNoSign: (a) => setNoSign(a),
  clearNoSign: (a) => clearNoSign(a),
}

function done(notice: FoNotice): never {
  revalidatePath('/admin/front-office')
  redirect(`/admin/front-office?notice=${notice.code}`)
}

export async function setSwitchAction(formData: FormData): Promise<void> {
  done(await setSwitchBox(formData, deps))
}

export async function setLimitsAction(formData: FormData): Promise<void> {
  done(await setLimitsBox(formData, deps))
}

export async function freezeTalkAction(formData: FormData): Promise<void> {
  done(await freezeTalkBox(formData, deps))
}

export async function resumeTalkAction(formData: FormData): Promise<void> {
  done(await resumeTalkBox(formData, deps))
}

export async function abortTalkAction(formData: FormData): Promise<void> {
  done(await abortTalkBox(formData, deps))
}

export async function undoTalkAction(formData: FormData): Promise<void> {
  const notice = await undoTalkBox(formData, deps)
  // an undone deal changes the roster, the player pages, the cards and /contracts
  if (notice.ok) {
    revalidatePath('/roster', 'layout')
    revalidatePath('/contracts')
  }
  done(notice)
}

export async function reopenTalkAction(formData: FormData): Promise<void> {
  done(await reopenTalkBox(formData, deps))
}

export async function addNoSignAction(formData: FormData): Promise<void> {
  done(await addNoSignBox(formData, deps))
}

export async function clearNoSignAction(formData: FormData): Promise<void> {
  done(await clearNoSignBox(formData, deps))
}
