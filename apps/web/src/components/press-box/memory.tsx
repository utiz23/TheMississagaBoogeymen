import type { ReactNode } from 'react'
import Link from 'next/link'
import { MEMORY_EVENT_KINDS, MEMORY_TRUST } from '@eanhl/db/news'
import { ADMIN_FIELD, ADMIN_LABEL, ADMIN_TD, ADMIN_TH } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import { formatClubDateTime, formatDataDay } from '@/lib/format'
import {
  addEventAction,
  decideClaimAction,
  setClaimSwitchAction,
  setMemoryAction,
} from '@/app/admin/press-box/memory-actions'
import {
  TABLES_MISSING_TEXT,
  claimCanDecide,
  type ClaimRow,
  type JournalFilters,
} from '@/app/admin/press-box/memory-data'
import { CLAIM_EVENT_TEXT_MAX } from '@/app/admin/press-box/memory-claim-box-actions'
import type {
  CardView,
  JournalRow,
  MemoryPageData,
  StorylineRowView,
} from '@/app/admin/press-box/memory/reads'
import { Panel } from './dossier'

/**
 * The Press Box memory page (bot memory, steps 1 and 2): the master switch, the claim switches, the
 * claims with Confirm and Reject, the "add an event" form, and three read-only views (journal,
 * storylines, cards). Server components. Every form that writes goes to a server action that
 * checks the admin and writes the change log. A part that could not be read says so in plain
 * words and never throws.
 */

const LABEL = 'font-condensed text-[11px] font-semibold uppercase tracking-[0.2em] text-fg-4'
const PILL =
  'border border-border px-2 py-0.5 font-condensed text-[11px] font-bold uppercase tracking-[0.14em] text-fg-3 whitespace-nowrap'

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-border-subtle px-4 py-3 text-sm text-fg-4">{children}</p>
)

/** Confirm and Reject for one claim: one form, two submit buttons. Never rendered for a masked claim. */
function ClaimButtons({ id }: { id: number }) {
  return (
    <form action={decideClaimAction} className="flex flex-wrap gap-2">
      <input type="hidden" name="id" value={String(id)} />
      <button
        type="submit"
        name="action"
        value="confirm"
        className={`${AUTH_BUTTON_PRIMARY} px-3 py-1.5`}
      >
        Confirm
      </button>
      <button
        type="submit"
        name="action"
        value="reject"
        className={`${AUTH_BUTTON_SECONDARY} px-3 py-1.5`}
      >
        Reject
      </button>
    </form>
  )
}

const RESULT_TEXT: Readonly<Record<string, string>> = {
  unchecked: 'not checked yet',
  agrees: 'game data agrees',
  contradicted: 'game data disagrees',
}

const TRUST_TEXT: Readonly<Record<string, string>> = {
  claim: 'open',
  contradicted: 'contradicted',
  confirmed: 'confirmed by GM',
  rejected: 'rejected by GM',
}

function ClaimSwitchRow({
  part,
  label,
  on,
  disabled,
  text,
}: {
  part: 'extract' | 'to_writers'
  label: string
  on: boolean
  disabled: boolean
  text: string
}) {
  return (
    <div className="flex flex-col gap-1">
      <form action={setClaimSwitchAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="part" value={part} />
        <input type="hidden" name="on" value={on ? '0' : '1'} />
        <span className={LABEL}>{label}</span>
        <span
          className={`font-condensed text-lg font-black uppercase ${on ? 'text-win' : 'text-fg-4'}`}
        >
          {on ? 'On' : 'Off'}
        </span>
        <button
          type="submit"
          disabled={disabled}
          className={`${on ? AUTH_BUTTON_SECONDARY : AUTH_BUTTON_PRIMARY} px-3 py-2 disabled:opacity-40`}
        >
          {on ? 'Turn off' : 'Turn on'}
        </button>
      </form>
      <p className="text-xs text-fg-4">{text}</p>
    </div>
  )
}

/** The two claim switches (bot memory, step 2). Both OFF by default; OFF too when 0092 is missing. */
export function ClaimSwitches({ d }: { d: MemoryPageData }) {
  const disabled = !d.tablesReady
  return (
    <section
      aria-label="Claim switches"
      className="flex flex-col gap-3 border border-border px-4 py-3"
    >
      <ClaimSwitchRow
        part="extract"
        label="Claims: extract"
        on={d.claimSwitches.extract}
        disabled={disabled}
        text="Spends money. When on, each usable press answer gets one small model call that looks for claims the player made about himself. When off, no call is made and no claim is stored."
      />
      <ClaimSwitchRow
        part="to_writers"
        label="Claims: to writers"
        on={d.claimSwitches.toWriters}
        disabled={disabled}
        text='When on, stored claims reach the reporters, only as "Name says ..." lines. Contradicted claims reach them as a statement about the games. Needs "Memory to writers" on as well. A claim you confirmed needs only that one.'
      />
      <p className="text-xs text-fg-4">Both off by default · every change is in the log.</p>
      {!d.tablesReady && (
        <p role="status" className="text-xs text-accent-readable">
          {TABLES_MISSING_TEXT} The claim switches stay off until they are.
        </p>
      )}
    </section>
  )
}

function ClaimCard({ c }: { c: ClaimRow }) {
  return (
    <div
      id={`claim-${String(c.id)}`}
      className="flex flex-col gap-2 border-t border-border-subtle px-4 py-3"
    >
      {c.masked ? (
        <span className="text-sm text-fg-4">hidden: Leave me out</span>
      ) : (
        <>
          <p className="text-sm text-fg-1">{c.statement}</p>
          <p className="text-xs text-fg-3">
            {RESULT_TEXT[c.result] ?? c.result}
            {c.evidence !== null && ` · ${c.evidence}`}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <span className={PILL}>{TRUST_TEXT[c.trust] ?? c.trust}</span>
        <span className="text-xs text-fg-4">
          {c.source} · {c.night ?? 'no night'}
        </span>
        {claimCanDecide(c) && <ClaimButtons id={c.id} />}
      </div>
    </div>
  )
}

/** The stored claims, newest first, with Confirm and Reject (bot memory, step 2). */
export function ClaimsPanel({ d }: { d: MemoryPageData }) {
  return (
    <Panel title="Claims">
      {!d.tablesReady ? (
        <Empty>{TABLES_MISSING_TEXT}</Empty>
      ) : d.claims === null ? (
        <Empty>
          The claims could not be read. Migration 0092 may not be applied yet. Both claim switches
          are shown as off.
        </Empty>
      ) : d.claims.length === 0 ? (
        <Empty>No claims yet. The latest 50 show here, newest first.</Empty>
      ) : (
        <>
          <p className="px-4 py-2 text-xs text-fg-4">
            What players said about themselves in press answers. Confirm makes it the GM word.
            Reject stops every bot from using it. You can change your mind later.
          </p>
          {d.claims.map((c) => (
            <ClaimCard key={c.id} c={c} />
          ))}
        </>
      )}
    </Panel>
  )
}

/** The "add an event" form: one line the bots may use about one player (E11 of the plan). */
export function AddEventPanel({ d }: { d: MemoryPageData }) {
  return (
    <Panel title="Add an event">
      {!d.tablesReady ? (
        <Empty>{TABLES_MISSING_TEXT}</Empty>
      ) : (
        <form action={addEventAction} className="flex flex-wrap items-end gap-3 px-4 py-3">
          <label className="flex flex-col gap-1">
            <span className={ADMIN_LABEL}>Player</span>
            <select name="player" required defaultValue="" className={ADMIN_FIELD}>
              <option value="" disabled>
                Pick a player
              </option>
              {d.eventPlayers.map((r) => (
                <option key={r.playerId} value={String(r.playerId)}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[260px] flex-1 flex-col gap-1">
            <span className={ADMIN_LABEL}>
              What happened (up to {CLAIM_EVENT_TEXT_MAX} characters)
            </span>
            <input
              type="text"
              name="text"
              required
              maxLength={CLAIM_EVENT_TEXT_MAX}
              className={ADMIN_FIELD}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={ADMIN_LABEL}>Importance</span>
            <select name="importance" defaultValue="3" className={ADMIN_FIELD}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={String(n)}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={ADMIN_LABEL}>Days to keep (empty = no end)</span>
            <input
              type="number"
              name="days"
              min={0}
              max={365}
              step={1}
              className={`${ADMIN_FIELD} w-28`}
            />
          </label>
          <button type="submit" className={`${AUTH_BUTTON_PRIMARY} px-3 py-2`}>
            Add event
          </button>
        </form>
      )}
    </Panel>
  )
}

export function MemorySwitch({ d }: { d: MemoryPageData }) {
  const on = d.switchOn
  return (
    <section
      aria-label="Memory to writers switch"
      className="flex flex-col gap-2 border border-border px-4 py-3"
    >
      <form action={setMemoryAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="on" value={d.switchOn ? '0' : '1'} />
        <span className={LABEL}>Memory to writers</span>
        <span
          className={`font-condensed text-lg font-black uppercase ${on ? 'text-win' : 'text-fg-4'}`}
        >
          {on ? 'On' : 'Off'}
        </span>
        <button
          type="submit"
          disabled={!d.tablesReady}
          className={`${on ? AUTH_BUTTON_SECONDARY : AUTH_BUTTON_PRIMARY} px-3 py-2 disabled:opacity-40`}
        >
          {on ? 'Turn off' : 'Turn on'}
        </button>
      </form>
      <p className="text-xs text-fg-4">
        When on, every reporter writer gets a short checked memory (a card per player and the
        storylines below) next to the facts it has today. When off, every writer prompt is exactly
        as it was before memory · off by default ·{' '}
        {d.lastChange === null
          ? 'never changed'
          : `last changed by ${d.lastChange.actorName}, ${formatClubDateTime(d.lastChange.at) ?? ''} (${d.lastChange.summary})`}
      </p>
      {!d.tablesReady && (
        <p role="status" className="text-xs text-accent-readable">
          {TABLES_MISSING_TEXT} The switch stays off until they are.
        </p>
      )}
    </section>
  )
}

function JournalFilterForm({
  filters,
  roster,
}: {
  filters: JournalFilters
  roster: MemoryPageData['roster']
}) {
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 px-4 py-3">
      <label className="flex flex-col gap-1">
        <span className={ADMIN_LABEL}>Player</span>
        <select name="player" defaultValue={String(filters.playerId ?? '')} className={ADMIN_FIELD}>
          <option value="">All</option>
          {roster.map((r) => (
            <option key={r.playerId} value={String(r.playerId)}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={ADMIN_LABEL}>Kind</span>
        <select name="kind" defaultValue={filters.kind ?? ''} className={ADMIN_FIELD}>
          <option value="">All</option>
          {MEMORY_EVENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {k.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={ADMIN_LABEL}>Trust</span>
        <select name="trust" defaultValue={filters.trust ?? ''} className={ADMIN_FIELD}>
          <option value="">All</option>
          {MEMORY_TRUST.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={`${AUTH_BUTTON_SECONDARY} px-3 py-2`}>
        Filter
      </button>
      <Link
        prefetch
        href="/admin/press-box/memory"
        className="py-2 text-xs text-fg-4 hover:text-fg-1"
      >
        Clear
      </Link>
    </form>
  )
}

export function JournalPanel({ d, filters }: { d: MemoryPageData; filters: JournalFilters }) {
  return (
    <Panel title="Journal">
      {!d.tablesReady ? (
        <Empty>{TABLES_MISSING_TEXT}</Empty>
      ) : (
        <>
          <JournalFilterForm filters={filters} roster={d.roster} />
          {d.journal === null ? (
            <Empty>The journal could not be read.</Empty>
          ) : d.journal.length === 0 ? (
            <Empty>No events yet. The latest 100 show here, newest first.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr>
                    {['Kind', 'Night', 'Subjects', 'Trust', 'Imp.', 'Summary', 'Source'].map(
                      (h) => (
                        <th key={h} scope="col" className={ADMIN_TH}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {d.journal.map((r: JournalRow) => (
                    <tr key={r.id}>
                      <td className={ADMIN_TD}>{r.kind.replace(/_/g, ' ')}</td>
                      <td className={ADMIN_TD}>{r.night ?? '—'}</td>
                      <td className={ADMIN_TD}>
                        {r.masked ? 'hidden: Leave me out' : r.subjects.join(', ') || '—'}
                      </td>
                      <td className={ADMIN_TD}>
                        <span className={PILL}>{r.trust}</span>
                      </td>
                      <td className={ADMIN_TD}>{r.importance}</td>
                      <td className={ADMIN_TD}>
                        {r.summary ?? '—'}
                        {r.kind === 'claim' && !r.masked && (
                          <span className="mt-2 block">
                            <ClaimButtons id={r.id} />
                          </span>
                        )}
                      </td>
                      <td className={ADMIN_TD}>{r.source.replace(/_/g, ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Panel>
  )
}

export function StorylinesBoard({ d }: { d: MemoryPageData }) {
  return (
    <Panel title="Storylines">
      {!d.tablesReady ? (
        <Empty>{TABLES_MISSING_TEXT}</Empty>
      ) : d.storylines === null ? (
        <Empty>The storylines could not be read.</Empty>
      ) : d.storylines.length === 0 ? (
        <Empty>No active storylines.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                {[
                  'Kind',
                  'Status',
                  'Subjects',
                  'Imp.',
                  'Score now',
                  'Offered 7d',
                  'Ages out',
                  'GM',
                ].map((h) => (
                  <th key={h} scope="col" className={ADMIN_TH}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.storylines.map((s: StorylineRowView) => (
                <tr key={s.id}>
                  <td className={ADMIN_TD}>{s.kind.replace(/_/g, ' ')}</td>
                  <td className={ADMIN_TD}>
                    <span className={PILL}>{s.status}</span>
                  </td>
                  <td className={ADMIN_TD}>
                    {s.masked ? 'hidden: Leave me out' : s.subjects.join(', ') || '—'}
                    {!s.masked && s.title !== '' && (
                      <span className="block text-xs text-fg-4">{s.title}</span>
                    )}
                  </td>
                  <td className={ADMIN_TD}>{s.importance}</td>
                  <td className={ADMIN_TD}>{s.score}</td>
                  <td className={ADMIN_TD}>{s.offered7d}</td>
                  <td className={ADMIN_TD}>
                    {s.ageOutAt === null ? 'no end' : formatDataDay(s.ageOutAt)}
                  </td>
                  <td className={ADMIN_TD}>{s.closedByGm ? 'closed' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

export function CardsBoard({ d }: { d: MemoryPageData }) {
  return (
    <Panel title="Cards">
      {!d.tablesReady ? (
        <Empty>{TABLES_MISSING_TEXT}</Empty>
      ) : d.cards === null ? (
        <Empty>The cards could not be read.</Empty>
      ) : (
        <>
          <div className="flex flex-col gap-1 border-t border-border-subtle px-4 py-3">
            <span className={LABEL}>The club</span>
            <pre className="whitespace-pre-wrap font-sans text-sm text-fg-2">
              {d.clubCard !== null && d.clubCard !== '' ? d.clubCard : 'Nothing to say yet.'}
            </pre>
          </div>
          {d.cards.length === 0 && <Empty>No press roster members.</Empty>}
          {d.cards.map((c: CardView) => (
            <div
              key={c.playerId}
              className="flex flex-col gap-1 border-t border-border-subtle px-4 py-3"
            >
              {c.kind === 'hidden' ? (
                <span className="text-sm text-fg-4">hidden: Leave me out</span>
              ) : (
                <>
                  <span className={LABEL}>{c.name}</span>
                  <pre className="whitespace-pre-wrap font-sans text-sm text-fg-2">
                    {c.text !== null && c.text !== '' ? c.text : 'Nothing to say yet.'}
                  </pre>
                </>
              )}
            </div>
          ))}
        </>
      )}
    </Panel>
  )
}
