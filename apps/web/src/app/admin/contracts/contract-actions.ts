import type { ContractInput, ContractWriteResult } from '@eanhl/db/queries'
import { parseDealFields, parseNote, parsePlayerId } from '../../../lib/contracts/form.ts'
import type { Proposal } from '../../../lib/contracts/proposal.ts'

/**
 * The three GM actions of /admin/contracts, written so a test can drive them (the server actions in
 * `actions.ts` pass the real admin check and the real queries). The rules:
 *   - `requireAdmin` runs first. A caller who is not the admin changes nothing.
 *   - Only a current member (not a guest, not an AI goalie) gets a deal.
 *   - "Approve" approves the deal the GM SAW. If the proposal changed since (a new "Propose
 *     again", or new games), nothing is approved and the GM looks again.
 *   - "Edit and approve" saves the GM's own numbers as an approved deal; the old deal and any open
 *     proposal go to the history.
 *   - "Propose again" stores a fresh proposal from the rule; it shows nowhere public.
 */

export interface ContractActionDeps {
  /** Throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<unknown>
  now(): Date
  /** The default title: where "now" is, and the title a new deal is signed in. */
  currentTitle(): Promise<{ id: number; name: string } | null>
  /** Is this player a current member of that title (and not an AI goalie)? */
  isMember(playerId: number, titleId: number): Promise<boolean>
  /** The rule's output for this member now (it ranks all current members), or null when unknown. */
  freshProposal(playerId: number, title: { id: number; name: string }): Promise<Proposal | null>
  saveProposal(args: {
    playerId: number
    input: ContractInput
    why: string
    signedTitleId: number
    now: Date
  }): Promise<number>
  approveProposal(args: {
    playerId: number
    expected: ContractInput
    signedTitleId: number
    now: Date
  }): Promise<ContractWriteResult>
  saveGmDeal(args: {
    playerId: number
    input: ContractInput
    gmNote: string | null
    signedTitleId: number
    now: Date
  }): Promise<number>
}

export type ContractNotice =
  | { ok: true; code: 'approved' | 'edited' | 'proposed' }
  | { ok: false; code: 'bad_input'; message: string }
  | { ok: false; code: 'no_title' | 'not_member' | 'changed' | 'no_proposal' }

export const CONTRACT_NOTICE_TEXT: Readonly<Record<string, string>> = {
  approved: 'Deal approved. It shows on the site now.',
  edited: 'Your deal is saved and approved. It shows on the site now.',
  proposed: 'New proposal saved. It shows nowhere until you approve it.',
  no_title: 'No game title is set as the default, so there is no season to sign in.',
  not_member: 'That player is not a current member, so no deal can be made.',
  changed: 'The proposal changed while you looked. Read it again, then approve.',
  no_proposal: 'There is no proposal to approve. Use "Propose again".',
}

async function member(
  form: FormData,
  deps: ContractActionDeps,
): Promise<
  | { ok: true; playerId: number; title: { id: number; name: string } }
  | { ok: false; notice: ContractNotice }
> {
  const playerId = parsePlayerId(form)
  if (playerId === null) {
    return { ok: false, notice: { ok: false, code: 'bad_input', message: 'Missing player.' } }
  }
  const title = await deps.currentTitle()
  if (title === null) return { ok: false, notice: { ok: false, code: 'no_title' } }
  if (!(await deps.isMember(playerId, title.id))) {
    return { ok: false, notice: { ok: false, code: 'not_member' } }
  }
  return { ok: true, playerId, title }
}

/** "Approve": the deal the form carries (the one the GM saw) becomes the approved deal. */
export async function approveBox(
  form: FormData,
  deps: ContractActionDeps,
): Promise<ContractNotice> {
  await deps.requireAdmin()
  const who = await member(form, deps)
  if (!who.ok) return who.notice
  const seen = parseDealFields(form)
  if (!seen.ok) return { ok: false, code: 'bad_input', message: seen.message }
  const now = deps.now()
  const args = {
    playerId: who.playerId,
    expected: seen.value,
    signedTitleId: who.title.id,
    now,
  }
  let result = await deps.approveProposal(args)
  if (!result.ok && result.code === 'no_proposal') {
    // The page showed a proposal that was only computed, not stored. Store it if the rule still
    // says the same thing, then approve it.
    const fresh = await deps.freshProposal(who.playerId, who.title)
    if (
      fresh?.contractType !== seen.value.contractType ||
      fresh.capHit !== seen.value.capHit ||
      fresh.lengthYears !== seen.value.lengthYears
    ) {
      return { ok: false, code: 'changed' }
    }
    await deps.saveProposal({
      playerId: who.playerId,
      input: seen.value,
      why: fresh.why,
      signedTitleId: who.title.id,
      now,
    })
    result = await deps.approveProposal(args)
  }
  return result.ok ? { ok: true, code: 'approved' } : { ok: false, code: result.code }
}

/** "Edit and approve": the GM's own numbers, approved at once. */
export async function editApproveBox(
  form: FormData,
  deps: ContractActionDeps,
): Promise<ContractNotice> {
  await deps.requireAdmin()
  const who = await member(form, deps)
  if (!who.ok) return who.notice
  const deal = parseDealFields(form)
  if (!deal.ok) return { ok: false, code: 'bad_input', message: deal.message }
  const note = parseNote(form)
  if (!note.ok) return { ok: false, code: 'bad_input', message: note.message }
  await deps.saveGmDeal({
    playerId: who.playerId,
    input: deal.value,
    gmNote: note.value,
    signedTitleId: who.title.id,
    now: deps.now(),
  })
  return { ok: true, code: 'edited' }
}

/** "Propose again": store a fresh proposal from the rule. */
export async function proposeAgainBox(
  form: FormData,
  deps: ContractActionDeps,
): Promise<ContractNotice> {
  await deps.requireAdmin()
  const who = await member(form, deps)
  if (!who.ok) return who.notice
  const fresh = await deps.freshProposal(who.playerId, who.title)
  if (fresh === null) return { ok: false, code: 'not_member' }
  await deps.saveProposal({
    playerId: who.playerId,
    input: {
      contractType: fresh.contractType,
      capHit: fresh.capHit,
      lengthYears: fresh.lengthYears,
    },
    why: fresh.why,
    signedTitleId: who.title.id,
    now: deps.now(),
  })
  return { ok: true, code: 'proposed' }
}
