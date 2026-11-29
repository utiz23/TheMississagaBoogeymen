import type { ReactNode } from 'react'
import Link from 'next/link'
import { MEMORY_EVENT_KINDS, MEMORY_TRUST } from '@eanhl/db/news'
import { ADMIN_FIELD, ADMIN_LABEL, ADMIN_TD, ADMIN_TH } from '@/components/admin/admin-section'
import { AUTH_BUTTON_PRIMARY, AUTH_BUTTON_SECONDARY } from '@/components/auth/auth-panel'
import { formatClubDateTime, formatDataDay } from '@/lib/format'
import { setMemoryAction } from '@/app/admin/press-box/memory-actions'
import { TABLES_MISSING_TEXT, type JournalFilters } from '@/app/admin/press-box/memory-data'
import type {
  CardView,
  JournalRow,
  MemoryPageData,
  StorylineRowView,
} from '@/app/admin/press-box/memory/reads'
import { Panel } from './dossier'

/**
 * The Press Box memory page (bot memory, step 1): the master switch and three read-only views
 * (journal, storylines, cards). Server components. The only form that writes is the switch; it
 * goes to a server action that checks the admin and writes the change log. A part that could not
 * be read says so in plain words and never throws.
 */

const LABEL = 'font-condensed text-[11px] font-semibold uppercase tracking-[0.2em] text-fg-4'
const PILL =
  'border border-border px-2 py-0.5 font-condensed text-[11px] font-bold uppercase tracking-[0.14em] text-fg-3 whitespace-nowrap'

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-border-subtle px-4 py-3 text-sm text-fg-4">{children}</p>
)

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
                      <td className={ADMIN_TD}>{r.summary ?? '—'}</td>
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
