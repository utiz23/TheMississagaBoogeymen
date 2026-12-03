import type { ContractInput, ContractWriteResult, SeasonWriteResult } from '@eanhl/db/queries'
import {
  parseDealFields,
  parseNote,
  parsePlayerId,
  parseSeasonEnd,
  parseSeasonStart,
} from '../../../lib/contracts/form.ts'
import type { Proposal } from '../../../lib/contracts/proposal.ts'
import { namesMatch } from '../front-office/confirm.ts'

/**
 * The GM actions of /admin/contracts, written so a test can drive them (the server actions in
 * `actions.ts` pass the real admin check and the real queries). The rules:
 *   - `requireAdmin` runs first. A caller who is not the admin changes nothing.
 *   - Only a team member (not a guest) gets a deal here; AI skaters' deals come from the backfill.
 *   - "Approve" approves the deal the GM SAW. If the proposal changed since (a new "Propose
 *     again", or new games), nothing is approved and the GM looks again.
 *   - "Edit and approve" saves the GM's own numbers as an approved deal; the old deal and any open
 *     proposal go to the history.
 *   - "Propose again" stores a fresh proposal from the rule; it shows nowhere public.
 *   - "Approve all" approves every open proposal at once (the backfilled deals).
 *   - "Set end" and "Start next season" keep the club season calendar (deal terms count seasons).
 *   - Front office step 1: "Edit and approve" is the operator's override (design 8.4, B3). The
 *     query closes the player's open front office talks in the same transaction. A write that
 *     rolled back and is safe to repeat (a deadlock) is the notice `busy`. FO3: on the operator's
 *     OWN deal the player's name must be typed first (`name_required`).
 */

/** Who is signed in: the admin and his linked player (for the audit line and for FO3). */
export interface ContractActor {
  playerId: number | null
  name: string
}

/** A write error that rolled back and is safe to repeat (`GmEditRetryableError` of the db package). */
export function isRetryableWrite(err: unknown): boolean {
  return (
    typeof err === 'object' && err !== null && (err as { retryable?: unknown }).retryable === true
  )
}

export interface ContractActionDeps {
  /** Throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<ContractActor>
  now(): Date
  /** The running club season: where "now" is, and the season a new deal starts in. */
  currentSeason(): Promise<{ titleId: number; seasonId: number; label: string } | null>
  /** Is this player a team member (current or past)? */
  isMember(playerId: number): Promise<boolean>
  /** The rule's output for this member now, or null when unknown. */
  freshProposal(playerId: number): Promise<Proposal | null>
  saveProposal(args: {
    playerId: number
    input: ContractInput
    why: string
    /** The in-depth explanation of the proposal (private); null or empty when none. */
    explanation?: string | null
    signedTitleId: number
    signedSeasonId: number
    now: Date
  }): Promise<number>
  approveProposal(args: {
    playerId: number
    expected: ContractInput
    now: Date
  }): Promise<ContractWriteResult>
  saveGmDeal(args: {
    playerId: number
    input: ContractInput
    gmNote: string | null
    signedTitleId: number
    signedSeasonId: number
    now: Date
    /** Who made the edit (the audit line of a closed front office talk). */
    actor: ContractActor
  }): Promise<number>
  /** Approve every open proposal; returns how many. */
  approveAll(now: Date): Promise<number>
  setSeasonEnd(args: { seasonId: number; endsAt: Date | null }): Promise<SeasonWriteResult>
  startSeason(args: { gameTitleId: number; startsAt: Date }): Promise<SeasonWriteResult>
}

export type ContractNotice =
  | {
      ok: true
      code:
        | 'approved'
        | 'edited'
        | 'proposed'
        | 'approved_all'
        | 'nothing_to_approve'
        | 'season_end'
        | 'season_started'
    }
  | { ok: false; code: 'bad_input'; message: string }
  | {
      ok: false
      code:
        | 'no_title'
        | 'not_member'
        | 'changed'
        | 'no_proposal'
        | 'no_season'
        | 'bad_date'
        | 'bad_number'
        | 'name_required'
        | 'busy'
    }

export const CONTRACT_NOTICE_TEXT: Readonly<Record<string, string>> = {
  approved: 'Deal approved. It shows on the site now.',
  edited: 'Your deal is saved and approved. It shows on the site now.',
  proposed: 'New proposal saved. It shows nowhere until you approve it.',
  approved_all: 'All waiting deals are approved. They show on the site now.',
  nothing_to_approve: 'No deal is waiting for approval.',
  season_end: 'The season end is saved.',
  season_started: 'The next season has started. Deals run down one season.',
  no_season: 'That season does not exist.',
  bad_date: 'That date does not fit the calendar (an end must be after the start).',
  bad_number: 'A title has at most 9 seasons. Start the next one in a new title.',
  no_title: 'No club season has started, so there is no season to sign in.',
  not_member: 'That player is not a current member, so no deal can be made.',
  changed: 'The proposal changed while you looked. Read it again, then approve.',
  no_proposal: 'There is no proposal to approve. Use "Propose again".',
  name_required:
    'This is your own deal. Type your player name exactly in the box to confirm. Nothing was saved.',
  busy: 'Another change was running at the same moment. Nothing was saved. Try again.',
}

async function member(
  form: FormData,
  deps: ContractActionDeps,
): Promise<
  | { ok: true; playerId: number; season: { titleId: number; seasonId: number; label: string } }
  | { ok: false; notice: ContractNotice }
> {
  const playerId = parsePlayerId(form)
  if (playerId === null) {
    return { ok: false, notice: { ok: false, code: 'bad_input', message: 'Missing player.' } }
  }
  const season = await deps.currentSeason()
  if (season === null) return { ok: false, notice: { ok: false, code: 'no_title' } }
  if (!(await deps.isMember(playerId))) {
    return { ok: false, notice: { ok: false, code: 'not_member' } }
  }
  return { ok: true, playerId, season }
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
    now,
  }
  let result = await deps.approveProposal(args)
  if (!result.ok && result.code === 'no_proposal') {
    // The page showed a proposal that was only computed, not stored. Store it if the rule still
    // says the same thing, then approve it.
    const fresh = await deps.freshProposal(who.playerId)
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
      explanation: fresh.explanation === '' ? null : fresh.explanation,
      signedTitleId: who.season.titleId,
      signedSeasonId: who.season.seasonId,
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
  const actor = await deps.requireAdmin()
  const who = await member(form, deps)
  if (!who.ok) return who.notice
  const deal = parseDealFields(form)
  if (!deal.ok) return { ok: false, code: 'bad_input', message: deal.message }
  const note = parseNote(form)
  if (!note.ok) return { ok: false, code: 'bad_input', message: note.message }
  // FO3: your own deal needs your player's name typed first.
  if (actor.playerId !== null && who.playerId === actor.playerId) {
    const typed = form.get('confirmName')
    if (!namesMatch(typeof typed === 'string' ? typed : null, actor.name)) {
      return { ok: false, code: 'name_required' }
    }
  }
  try {
    await deps.saveGmDeal({
      playerId: who.playerId,
      input: deal.value,
      gmNote: note.value,
      signedTitleId: who.season.titleId,
      signedSeasonId: who.season.seasonId,
      now: deps.now(),
      actor,
    })
  } catch (err) {
    // The whole edit rolled back (nothing half written); say so and let the GM press again.
    if (isRetryableWrite(err)) return { ok: false, code: 'busy' }
    throw err
  }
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
  const fresh = await deps.freshProposal(who.playerId)
  if (fresh === null) return { ok: false, code: 'not_member' }
  await deps.saveProposal({
    playerId: who.playerId,
    input: {
      contractType: fresh.contractType,
      capHit: fresh.capHit,
      lengthYears: fresh.lengthYears,
    },
    why: fresh.why,
    explanation: fresh.explanation === '' ? null : fresh.explanation,
    signedTitleId: who.season.titleId,
    signedSeasonId: who.season.seasonId,
    now: deps.now(),
  })
  return { ok: true, code: 'proposed' }
}

/** "Approve all": every open proposal becomes the approved deal; the old deals go to history. */
export async function approveAllBox(deps: ContractActionDeps): Promise<ContractNotice> {
  await deps.requireAdmin()
  const count = await deps.approveAll(deps.now())
  return { ok: true, code: count === 0 ? 'nothing_to_approve' : 'approved_all' }
}

const seasonFail = (code: Extract<SeasonWriteResult, { ok: false }>['code']): ContractNotice => ({
  ok: false,
  code,
})

/** "Set end" of a season (an empty date clears it). */
export async function setSeasonEndBox(
  form: FormData,
  deps: ContractActionDeps,
): Promise<ContractNotice> {
  await deps.requireAdmin()
  const parsed = parseSeasonEnd(form)
  if (!parsed.ok) return { ok: false, code: 'bad_input', message: parsed.message }
  const result = await deps.setSeasonEnd(parsed.value)
  return result.ok ? { ok: true, code: 'season_end' } : seasonFail(result.code)
}

/** "Start next season": the next number of the title, from the date given. */
export async function startSeasonBox(
  form: FormData,
  deps: ContractActionDeps,
): Promise<ContractNotice> {
  await deps.requireAdmin()
  const parsed = parseSeasonStart(form)
  if (!parsed.ok) return { ok: false, code: 'bad_input', message: parsed.message }
  const result = await deps.startSeason(parsed.value)
  return result.ok ? { ok: true, code: 'season_started' } : seasonFail(result.code)
}
