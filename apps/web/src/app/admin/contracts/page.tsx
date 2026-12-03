import type { Metadata } from 'next'
import {
  listAiSkaterContracts,
  listContractMembers,
  listContractOwners,
  listContractsForPlayers,
} from '@eanhl/db/queries'
import {
  ADMIN_FIELD,
  ADMIN_LABEL,
  ADMIN_SMALL_BUTTON,
  AdminHeading,
} from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AuthNotice } from '@/components/auth/auth-panel'
import { requireAdmin } from '@/lib/auth'
import {
  buildAdminRows,
  openProposalCount,
  sortAdminRows,
  type AdminMember,
  type AdminRow,
} from '@/lib/contracts/admin'
import { CONTRACT_TYPE_IDS, MAX_ENTRY_YEARS, MIN_YEARS, NOTE_MAX } from '@/lib/contracts/form'
import { PRETEND_LINE, formatCapHit, typeLabel } from '@/lib/contracts/format'
import { loadProposals, loadSeasonClock } from '@/lib/contracts/load'
import { seasonAt } from '@/lib/contracts/seasons'
import { CAP_LIMIT } from '@/lib/contracts/size'
import {
  approveAllContractsAction,
  approveContractAction,
  editApproveContractAction,
  proposeAgainAction,
  setSeasonEndAction,
  startSeasonAction,
} from './actions'
import { CONTRACT_NOTICE_TEXT } from './contract-actions'

export const metadata: Metadata = { title: 'Contracts — Admin' }
export const dynamic = 'force-dynamic'

const STATUS_TEXT: Record<AdminRow['status'], string> = {
  waiting: 'Waiting for you',
  'free-agent': 'Free agent',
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
      <input type="hidden" name="playerId" value={row.playerId ?? ''} />
      <input type="hidden" name="contractType" value={row.proposal.contractType} />
      <input type="hidden" name="capHit" value={row.proposal.capHit} />
      <input type="hidden" name="lengthYears" value={row.proposal.lengthYears} />
    </>
  )
}

/** " · GM deal" / " · Front office deal" after the terms; nothing for a site deal. */
function dealByLabel(proposedBy: 'site' | 'gm' | 'office'): string {
  return proposedBy === 'gm' ? ' · GM deal' : proposedBy === 'office' ? ' · Front office deal' : ''
}

function EditForm({ row, own }: { row: AdminRow; own: boolean }) {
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
        <input type="hidden" name="playerId" value={row.playerId ?? ''} />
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
            <span className={ADMIN_LABEL}>Seasons</span>
            <input
              name="lengthYears"
              type="number"
              min={MIN_YEARS}
              max={row.proposal.contractType === 'entry-level' ? MAX_ENTRY_YEARS : 7}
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
        <p className="text-xs text-fg-4">
          This is your override. If {row.gamertag} has an open front office talk, it is closed when
          you save, and the front office announces the new deal.
        </p>
        {own && (
          <label className="flex flex-col gap-1.5">
            <span className={ADMIN_LABEL}>
              This is your own deal. Type {row.gamertag} to confirm
            </span>
            <input
              name="confirmName"
              type="text"
              autoComplete="off"
              required
              className={ADMIN_FIELD}
            />
          </label>
        )}
        <div>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
            Save and approve
          </button>
        </div>
      </form>
    </details>
  )
}

/**
 * "Why this deal": the in-depth explanation (private: this page only, never a public page). Short
 * paragraphs; closed until the GM opens it. Nothing shows when the deal has no explanation.
 */
function WhyDeal({ text, label = 'Why this deal' }: { text: string | null; label?: string }) {
  if (text === null || text.trim() === '') return null
  return (
    <details className="group border border-border-subtle bg-surface-raised">
      <summary className="cursor-pointer select-none px-3.5 py-2.5 font-condensed text-sm font-bold uppercase tracking-[0.12em] text-fg-2 hover:text-fg-1">
        {label}
      </summary>
      <div className="flex flex-col gap-3 border-t border-border-subtle px-3.5 py-3 text-sm leading-relaxed text-fg-2">
        {text.split('\n\n').map((para, i) => (
          <p key={i}>{para}</p>
        ))}
      </div>
    </details>
  )
}

function MemberCard({ row, viewerPlayerId }: { row: AdminRow; viewerPlayerId: number | null }) {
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
            {row.position !== null && `${row.position} · `}
            {row.isAi && 'AI · '}
            {row.knownGames} known games in all titles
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
            {row.current.typeText} · {row.current.termText} · from {row.current.signedLabel}
            {row.current.endsLabel !== null && ` to ${row.current.endsLabel}`} ·{' '}
            {row.current.state === 'free-agent'
              ? 'free agent now'
              : `${String(row.current.yearsLeft)} left`}
            {dealByLabel(row.current.proposedBy)}
          </span>
          {row.current.gmNote !== null && (
            <span className="w-full text-sm text-fg-3">GM note: {row.current.gmNote}</span>
          )}
        </div>
      )}
      {row.current !== null && (
        <WhyDeal text={row.current.explanation} label="Why the current deal" />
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
              {row.proposal.signedLabel !== null && ` · from ${row.proposal.signedLabel}`}
              {row.proposal.endsLabel !== null && ` to ${row.proposal.endsLabel}`}
            </span>
          </div>
          <p className="bg-surface-raised px-3.5 py-3 text-sm text-fg-2">
            <strong className="text-fg-1">Why:</strong> {row.proposal.why}
          </p>
          <WhyDeal text={row.proposal.explanation} label="Why this deal (in depth)" />
        </>
      )}

      {row.playerId === null ? (
        <p className="text-sm text-fg-3">
          AI skater with no player page: approve it with &quot;Approve all&quot;.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-start gap-3">
            {showProposal && row.proposal.exists && (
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
          <EditForm row={row} own={viewerPlayerId !== null && row.playerId === viewerPlayerId} />
        </>
      )}

      {row.history.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border-subtle pt-3">
          <span className={ADMIN_LABEL}>Earlier deals ({row.historyTotal})</span>
          {row.history.map((h) => (
            <div key={h.id} className="flex flex-col gap-1.5">
              <span className="text-sm text-fg-3">
                {h.capText} · {h.typeText} · {h.termText} · from {h.signedLabel}
                {dealByLabel(h.proposedBy)}
              </span>
              <WhyDeal text={h.explanation} label="Why this deal" />
            </div>
          ))}
        </div>
      )}
    </article>
  )
}

function SeasonsPanel({
  clock,
}: {
  clock: NonNullable<Awaited<ReturnType<typeof loadSeasonClock>>>
}) {
  const seasons = clock.calendar.seasons
  const current = seasons[clock.currentIndex]
  const recent = seasons.slice(Math.max(0, clock.currentIndex - 2), clock.currentIndex + 1)
  const day = (d: Date | null) => (d === null ? 'open' : d.toISOString().slice(0, 10))
  return (
    <section className="flex flex-col gap-4 border border-border bg-surface p-5">
      <h2 className="font-condensed text-xl font-extrabold text-fg-1">Seasons</h2>
      <p className="text-sm text-fg-3">
        A club season ends with Club Finals and lasts about 70 days. Deal terms count seasons: a
        3-season deal signed in Season 2 runs through Season 4. Season now:{' '}
        <strong className="text-fg-1">{clock.currentLabel}</strong>. Seasons marked &quot;est.&quot;
        have dates split from the title&apos;s year, not published.
      </p>
      <div className="flex flex-col gap-1 text-sm text-fg-2">
        {recent.map((s, i) => (
          <span key={s.id ?? i}>
            {seasonAt(clock.calendar, seasons.indexOf(s))?.label}: {day(s.startsAt)} to{' '}
            {day(s.endsAt)}
            {s.estimated ? ' (est.)' : ''}
          </span>
        ))}
      </div>
      {current?.id != null && (
        <div className="grid gap-4 sm:grid-cols-2">
          <form action={setSeasonEndAction} className="flex flex-col gap-2">
            <input type="hidden" name="seasonId" value={current.id} />
            <label className="flex flex-col gap-1.5">
              <span className={ADMIN_LABEL}>
                End of {clock.currentLabel} (YYYY-MM-DD, empty = open)
              </span>
              <input
                name="date"
                type="text"
                placeholder="2027-01-28"
                defaultValue={current.endsAt?.toISOString().slice(0, 10) ?? ''}
                className={ADMIN_FIELD}
              />
            </label>
            <div>
              <button type="submit" className={ADMIN_SMALL_BUTTON}>
                Save end date
              </button>
            </div>
          </form>
          <form action={startSeasonAction} className="flex flex-col gap-2">
            <input type="hidden" name="gameTitleId" value={clock.currentTitleId} />
            <label className="flex flex-col gap-1.5">
              <span className={ADMIN_LABEL}>Start the next season on (YYYY-MM-DD)</span>
              <input name="date" type="text" placeholder="2027-01-28" className={ADMIN_FIELD} />
            </label>
            <div>
              <button type="submit" className={ADMIN_SMALL_BUTTON}>
                Start next season
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}

/** The GM's contracts page: seasons, then every member and AI player with the proposal, the deal and the history. */
export default async function AdminContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; error?: string }>
}) {
  const viewer = await requireAdmin()
  const { result, error } = await searchParams
  const clock = await loadSeasonClock()
  const info = result === undefined ? undefined : CONTRACT_NOTICE_TEXT[result]
  const failed =
    result !== undefined &&
    [
      'no_title',
      'not_member',
      'changed',
      'no_proposal',
      'no_season',
      'bad_date',
      'bad_number',
      'name_required',
      'busy',
    ].includes(result)

  if (clock === null) {
    return (
      <div className="mx-auto flex max-w-[960px] flex-col gap-6">
        <AdminHeading title="Contracts" />
        <AuthNotice tone="error">
          No club season has started, so there is no season to sign deals in. Migration 0089 may not
          be applied yet on this database.
        </AuthNotice>
      </div>
    )
  }

  let rows: AdminRow[] = []
  let loadError: string | null = null
  try {
    const [current, owners, aiDeals] = await Promise.all([
      listContractMembers(clock.currentTitleId),
      listContractOwners(),
      listAiSkaterContracts(),
    ])
    const members = new Map<string, AdminMember>()
    for (const m of current) {
      members.set(`p${String(m.id)}`, {
        playerId: m.id,
        name: m.gamertag,
        jerseyNumber: m.jerseyNumber,
      })
    }
    for (const o of owners) {
      const key = o.playerId === null ? `a${o.name.toLowerCase()}` : `p${String(o.playerId)}`
      members.set(key, {
        playerId: o.playerId,
        name: o.name,
        jerseyNumber: o.jerseyNumber,
        position: o.aiPosition,
        isAi: o.isAi,
      })
    }
    const list = [...members.values()]
    const playerIds = list.flatMap((m) => (m.playerId === null ? [] : [m.playerId]))
    const { inputs, proposals } = await loadProposals(
      playerIds,
      { calendar: clock.calendar, currentIndex: clock.currentIndex },
      new Map(list.flatMap((m) => (m.playerId === null ? [] : [[m.playerId, m.name] as const]))),
    )
    const deals = [...(await listContractsForPlayers(playerIds)), ...aiDeals]
    rows = sortAdminRows(buildAdminRows({ members: list, deals, inputs, proposals, clock }))
  } catch {
    loadError =
      'The contracts could not be read. Migration 0089 may not be applied yet on this database.'
  }
  const approved = rows.filter((r) => r.current !== null && r.current.state !== 'free-agent').length
  const waiting = rows.filter((r) => r.status !== 'approved').length
  const open = openProposalCount(rows)
  const payroll = rows.reduce(
    (s, r) => s + (r.current !== null && r.current.state !== 'free-agent' ? r.current.capHit : 0),
    0,
  )

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <AdminHeading title="Contracts" />
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="border border-border bg-surface px-3 py-2 text-fg-2">
            {approved} running · payroll {formatCapHit(payroll)} of {formatCapHit(CAP_LIMIT)}
          </span>
          <span
            className={`border bg-surface px-3 py-2 ${waiting > 0 ? 'border-otl text-otl' : 'border-border text-fg-2'}`}
          >
            {waiting} waiting for you
          </span>
        </div>
      </div>
      <p className="text-sm text-fg-3">
        {PRETEND_LINE} Nothing shows on the site until you approve it. Deals follow the NHL cap
        (2026-27): league minimum $850K, maximum $20.8M, entry-level up to $1M, team cap{' '}
        {formatCapHit(CAP_LIMIT)}. A term counts club seasons; at 0 seasons left the player is a
        free agent. A changed deal keeps the old one in its history.
      </p>
      {info !== undefined && <AuthNotice tone={failed ? 'error' : 'info'}>{info}</AuthNotice>}
      {error !== undefined && <AuthNotice tone="error">{error}</AuthNotice>}
      {loadError !== null && <AuthNotice tone="error">{loadError}</AuthNotice>}
      {open > 0 && (
        <form
          action={approveAllContractsAction}
          className="flex flex-wrap items-center gap-4 border border-otl bg-surface p-5"
        >
          <span className="text-fg-2">
            <strong className="text-fg-1">{open}</strong> deals are waiting. Approving them makes
            them public and moves each player&apos;s old deal to the history.
          </span>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} py-2.5`}>
            Approve all
          </button>
        </form>
      )}
      <SeasonsPanel clock={clock} />
      {rows.map((row) => (
        <MemberCard
          key={row.playerId ?? `ai-${row.gamertag}`}
          row={row}
          viewerPlayerId={viewer.playerId}
        />
      ))}
    </div>
  )
}
