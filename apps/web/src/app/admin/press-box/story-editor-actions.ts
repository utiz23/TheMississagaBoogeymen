'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  expireMemoryEventWithAudit,
  getEditorState,
  saveEditorState,
  setPlayerDiscordUserId,
  withEditorRunLock,
} from '@eanhl/db/queries'
import { requireAdmin } from '@/lib/auth'
import {
  confirmDiscordLinkBox,
  undoEditorItemBox,
  type StoryEditorActionDeps,
} from './memory/story-editor-box'

/** The Story editor deps: the real admin check first, then the real queries. */
const deps: StoryEditorActionDeps = {
  requireAdmin: async () => {
    const user = await requireAdmin()
    return { playerId: user.playerId, name: user.gamertag ?? user.name }
  },
  now: () => new Date(),
  expireMemoryEventWithAudit: (eventId, actor, now) =>
    expireMemoryEventWithAudit(eventId, actor, now),
  withEditorRunLock: (fn) => withEditorRunLock(fn),
  getEditorState: () => getEditorState(),
  saveEditorState: (s) => saveEditorState(s),
  setPlayerDiscordUserId: (playerId, id) => setPlayerDiscordUserId(playerId, id),
}

function done(code: string): never {
  revalidatePath('/admin/press-box', 'layout')
  redirect(`/admin/press-box/memory?notice=${code}`)
}

/** Undo one story editor item (it expires now). Admin only, logged. */
export async function undoEditorItemAction(formData: FormData): Promise<void> {
  done((await undoEditorItemBox(formData, deps)).code)
}

/** Confirm one proposed Discord link: save it and drop the proposal. Admin only. */
export async function confirmDiscordLinkAction(formData: FormData): Promise<void> {
  done((await confirmDiscordLinkBox(formData, deps)).code)
}
