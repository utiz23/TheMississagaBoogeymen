import type { LinkProposal } from '@eanhl/db/news'
import type { PressBoxActor } from '@eanhl/db/queries'
import { parseId } from '../box-actions.ts'

/**
 * The two Story editor buttons of the Press Box memory page (Undo an item, Confirm a Discord
 * link), written so a test can drive them (the server actions in `../story-editor-actions.ts`
 * pass the real admin check and the real queries). The rule that matters, as in the other Press
 * Box actions: `requireAdmin` runs first, before anything else. A request with a bad field
 * changes nothing.
 */

/** The editor state row (the shape of `EditorState` in `@eanhl/db/queries`). */
export interface StoryEditorStateLike {
  cursorMessageId: string | null
  knownMemberIds: number[]
  nightKey: string | null
  nightSpendUsd: number
  linkProposals: LinkProposal[]
}

export interface StoryEditorActionDeps {
  /** The admin check: throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<PressBoxActor>
  now(): Date
  /** Sets `expires_at = now` on a not-expired editor item and logs it; false = nothing changed. */
  expireMemoryEventWithAudit(eventId: number, actor: string, now: Date): Promise<boolean>
  /** Runs `fn` while holding the editor's run lock; `{ ran: false }` when a run holds it. */
  withEditorRunLock<T>(fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }>
  getEditorState(): Promise<StoryEditorStateLike>
  saveEditorState(s: StoryEditorStateLike): Promise<void>
  setPlayerDiscordUserId(playerId: number, id: string | null): Promise<void>
}

export type StoryEditorNotice =
  | { ok: true; code: 'se_undone' | 'se_linked' }
  | { ok: false; code: 'bad_input' | 'se_undo_gone' | 'se_link_gone' | 'se_busy' }

/** A Discord user id (a snowflake): 17 to 20 digits. Same rule as `DISCORD_USER_ID_RE`. */
const SNOWFLAKE_RE = /^[0-9]{17,20}$/

const str = (v: FormDataEntryValue | null): string | null => (typeof v === 'string' ? v : null)

/** Undo one editor item: it expires now (its storyline resolves on the next pass). Logged. */
export async function undoEditorItemBox(
  form: FormData,
  deps: StoryEditorActionDeps,
): Promise<StoryEditorNotice> {
  const actor = await deps.requireAdmin()
  const id = parseId(str(form.get('id')))
  if (id === null) return { ok: false, code: 'bad_input' }
  const changed = await deps.expireMemoryEventWithAudit(id, actor.name, deps.now())
  return changed ? { ok: true, code: 'se_undone' } : { ok: false, code: 'se_undo_gone' }
}

/**
 * Confirm one proposed Discord link: save the link on the player, then take the proposal (and
 * any other proposal for the same player or the same Discord user) out of the editor state. Only
 * a link that is in the state is saved. The state is read and written under the editor's run
 * lock, so an editor run can not overwrite it in between; while a run holds the lock nothing
 * changes and the page says "try again".
 */
export async function confirmDiscordLinkBox(
  form: FormData,
  deps: StoryEditorActionDeps,
): Promise<StoryEditorNotice> {
  await deps.requireAdmin()
  const playerId = parseId(str(form.get('playerId')))
  const discordUserId = str(form.get('discordUserId'))
  if (playerId === null || discordUserId === null || !SNOWFLAKE_RE.test(discordUserId)) {
    return { ok: false, code: 'bad_input' }
  }
  const run = await deps.withEditorRunLock(async (): Promise<StoryEditorNotice> => {
    const state = await deps.getEditorState()
    const proposed = state.linkProposals.some(
      (p) => p.playerId === playerId && p.discordUserId === discordUserId,
    )
    if (!proposed) return { ok: false, code: 'se_link_gone' }
    await deps.setPlayerDiscordUserId(playerId, discordUserId)
    await deps.saveEditorState({
      ...state,
      linkProposals: state.linkProposals.filter(
        (p) => p.playerId !== playerId && p.discordUserId !== discordUserId,
      ),
    })
    return { ok: true, code: 'se_linked' }
  })
  return run.ran ? run.value : { ok: false, code: 'se_busy' }
}

/** What the page says for each notice (fixed text only: nothing from the request is echoed). */
export const STORY_EDITOR_NOTICE_TEXT: Readonly<Record<string, string>> = {
  se_undone: 'Undone. The item has expired; its storyline closes on the next memory pass.',
  se_undo_gone: 'Nothing changed: this item is already undone or is not a story editor item.',
  se_linked: 'Discord link saved.',
  se_link_gone: 'Nothing changed: this link is no longer proposed.',
  se_busy: 'Nothing changed: the story editor is running. Try again in a minute.',
}

export function storyEditorNoticeFromQuery(value: string | undefined): string | null {
  return value !== undefined &&
    Object.prototype.hasOwnProperty.call(STORY_EDITOR_NOTICE_TEXT, value)
    ? value
    : null
}
