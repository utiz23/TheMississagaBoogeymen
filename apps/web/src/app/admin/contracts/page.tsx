import type { Metadata } from 'next'
import { listContractsForPlayers } from '@eanhl/db/queries'
import {
  ADMIN_FIELD,
  ADMIN_LABEL,
  ADMIN_SMALL_BUTTON,
  AdminHeading,
} from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AuthNotice } from '@/components/auth/auth-panel'
import { requireAdmin } from '@/lib/auth'
import { buildAdminRows, sortAdminRows, type AdminRow } from '@/lib/contracts/admin'
import { CONTRACT_TYPE_IDS, MAX_YEARS, MIN_YEARS, NOTE_MAX } from '@/lib/contracts/form'
import { PRETEND_LINE, typeLabel } from '@/lib/contracts/format'
import { loadProposals, loadTitleClock } from '@/lib/contracts/load'
import { approveContractAction, editApproveContractAction, proposeAgainAction } from './actions'
import { CONTRACT_NOTICE_TEXT } from './contract-actions'

export const metadata: Metadata = { title: 'Contracts — Admin' }
export const dynamic = 'force-dynamic'

const STATUS_TEXT: Record<AdminRow['status'], string> = {
  waiting: 'Waiting for you',
  'free-agent': 'Free agent: needs a new deal',
  'proposal-open': 'New proposal waiting',
  approved: 'Approved',
}

function StatusTag({ row }: { row: AdminRow }) {
  const waiting = row.status !== 'approved'
  return (
    <span
      className={
        waiting
          ? 'bg-otl px-2.5 py-1 font-condensed text-xs font-bold uppercase tracking-[0.08em] text-background'
          : 'border border-border px-2.5 py-1 font-condensed text-xs font-bold uppercase tracking-[0.08em] text-fg-3'
      }
    >
      {STATUS_TEXT[row.status]}
    </span>
  )
}

function HiddenDeal({ row }: { row: AdminRow }) {
  return (
    <>
      <input type="hidden" name="playerId" value={row.playerId} />
      <input type="hidden" name="contractType" value={row.proposal.contractType} />
      <input type="hidden" name="capHit" value={row.proposal.capHit} />
      <input type="hidden" name="lengthYears" value={row.proposal.lengthYears} />
    </>
  )
}

function EditForm({ row }: { row: AdminRow }) {
  const base = row.current ?? row.proposal
  return (
    <details className="group border border-border">
      <summary className="cursor-pointer select-none px-4 py-3 font-condensed text-sm font-bold uppercase tracking-[0.12em] text-fg-2 hover:text-fg-1">
        Edit and approve
      </summary>
      <form
        action={editApproveContractAction}
        className="flex flex-col gap-4 border-t border-border px-4 py-4"
      >
        <input type="hidden" name="playerId" value={row.playerId} />
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Type</span>
            <select name="contractType" defaultValue={base.contractType} className={ADMIN_FIELD}>
              {CONTRACT_TYPE_IDS.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Years</span>
            <input
              name="lengthYears"
              type="number"
              min={MIN_YEARS}
              max={MAX_YEARS}
              defaultValue={base.lengthYears}
              className={ADMIN_FIELD}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>Cap hit ($)</span>
            <input
              name="capHit"
              type="text"
              inputMode="numeric"
              defaultValue={base.capHit.toLocaleString('en-US')}
              className={ADMIN_FIELD}
            />
          </label>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className={ADMIN_LABEL}>GM note (private, up to {NOTE_MAX} characters)</span>
          <input
            name="gmNote"
            type="text"
            maxLength={NOTE_MAX}
            defaultValue={row.current?.gmNote ?? ''}
            className={ADMIN_FIELD}
          />
        </label>
        <div>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
            Save and approve
          </button>
        </div>
      </form>
    </details>
  )
}

function MemberCard({ row }: { row: AdminRow }) {
  const waiting = row.status !== 'approved'
  const showProposal =
    row.current === null || row.current.state === 'free-agent' || row.proposal.saved
  return (
    <article
      className={`flex flex-col gap-4 border bg-surface p-5 ${waiting ? 'border-otl' : 'border-border'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-condensed text-xl font-extrabold text-fg-1">
          {row.gamertag}{' '}
          <span className="text-sm font-medium text-fg-3">
            {row.jerseyNumber !== null && `#${String(row.jerseyNumber)} · `}
            {row.titleGames} GP this title · {row.totalGames} club games in all
          </span>
        </h2>
        <StatusTag row={row} />
      </div>

      {row.current !== null && (
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <span className={ADMIN_LABEL}>Current deal</span>
          <span className="font-condensed text-3xl font-extrabold text-fg-1">
            {row.current.capText}
          </span>
          <span className="text-fg-2">
            {row.current.typeText} · {row.current.termText} · signed {row.current.signedTitleName} ·{' '}
            {row.current.state === 'free-agent'
              ? 'free agent now'
              : `${String(row.current.yearsLeft)} left`}
            {row.current.proposedBy === 'gm' ? ' · GM deal' : ''}
          </span>
          {row.current.gmNote !== null && (
            <span className="w-full text-sm text-fg-3">GM note: {row.current.gmNote}</span>
          )}
        </div>
      )}

      {showProposal && (
        <>
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className={ADMIN_LABEL}>
              {row.proposal.saved ? 'Site proposes (saved)' : 'Site proposes'}
            </span>
            <span className="font-condensed text-3xl font-extrabold text-fg-1">
              {row.proposal.capText}
            </span>
            <span className="text-fg-2">
              {row.proposal.typeText} · {row.proposal.termText}
            </span>
          </div>
          <p className="bg-surface-raised px-3.5 py-3 text-sm text-fg-2">
            <strong className="text-fg-1">Why:</strong> {row.proposal.why}
          </p>
        </>
      )}

      <div className="flex flex-wrap items-start gap-3">
        {showProposal && (
          <form action={approveContractAction}>
            <HiddenDeal row={row} />
            <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
              Approve
            </button>
          </form>
        )}
        <form action={proposeAgainAction}>
          <input type="hidden" name="playerId" value={row.playerId} />
          <button type="submit" className={ADMIN_SMALL_BUTTON}>
            Propose again
          </button>
        </form>
      </div>
      <EditForm row={row} />

      {row.history.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border-subtle pt-3">
          <span className={ADMIN_LABEL}>Earlier deals</span>
          {row.history.map((h) => (
            <span key={h.id} className="text-sm text-fg-3">
              {h.capText} · {h.typeText} · {h.termText} · signed {h.signedTitleName}
              {h.proposedBy === 'gm' ? ' · GM deal' : ''}
            </span>
          ))}
        </div>
      )}
    </article>
  )
}

/** The GM's contracts page: every current member with the site's proposal, the deal and the history. */
export default async function AdminContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; error?: string }>
}) {
  await requireAdmin()
  const { result, error } = await searchParams
  const clock = await loadTitleClock()
  const info = result === undefined ? undefined : CONTRACT_NOTICE_TEXT[result]
  const failed =
    result !== undefined && ['no_title', 'not_member', 'changed', 'no_proposal'].includes(result)

  if (clock === null) {
    return (
      <div className="mx-auto flex max-w-[960px] flex-col gap-6">
        <AdminHeading title="Contracts" />
        <AuthNotice tone="error">
          No default game title with a release order is set, so there is no season to sign deals in.
          Set one on the Game titles page.
        </AuthNotice>
      </div>
    )
  }

  let rows: AdminRow[] = []
  let loadError: string | null = null
  try {
    const { members, inputs, proposals } = await loadProposals(
      clock.currentTitleId,
      clock.currentName,
    )
    const deals = await listContractsForPlayers(members.map((m) => m.id))
    rows = sortAdminRows(buildAdminRows({ members, deals, inputs, proposals, clock }))
  } catch {
    loadError =
      'The contracts could not be read. Migration 0088 may not be applied yet on this database.'
  }
  const approved = rows.filter((r) => r.current !== null && r.current.state !== 'free-agent').length
  const waiting = rows.filter((r) => r.status !== 'approved').length

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <AdminHeading title="Contracts" />
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="border border-border bg-surface px-3 py-2 text-fg-2">
            {approved} approved
          </span>
          <span
            className={`border bg-surface px-3 py-2 ${waiting > 0 ? 'border-otl text-otl' : 'border-border text-fg-2'}`}
          >
            {waiting} waiting for you
          </span>
        </div>
      </div>
      <p className="text-sm text-fg-3">
        {PRETEND_LINE} Nothing shows on the site until you approve it. The deal runs down one year
        for every new NHL title; at 0 the player is a free agent and the site proposes a new deal. A
        changed deal keeps the old one in its history. Season now: {clock.currentName}.
      </p>
      {info !== undefined && <AuthNotice tone={failed ? 'error' : 'info'}>{info}</AuthNotice>}
      {error !== undefined && <AuthNotice tone="error">{error}</AuthNotice>}
      {loadError !== null && <AuthNotice tone="error">{loadError}</AuthNotice>}
      {rows.map((row) => (
        <MemberCard key={row.playerId} row={row} />
      ))}
    </div>
  )
}
