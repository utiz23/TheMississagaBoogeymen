import Link from 'next/link'
import { AdminSection } from '@/components/admin/admin-section'
import { ADMIN_LINK_GROUPS } from '@/lib/admin-links'
import type {
  DeadlineView,
  LastGameView,
  NeedsView,
  SpendView,
  StatusItem,
  StatusTone,
} from './model'

/**
 * The sections of the admin hub (server components). They only draw and link: nothing here posts a
 * form or flips a switch. Every link goes to a data page, so each one has `prefetch`.
 */

const CARD_LINK =
  'flex h-full flex-col gap-1 border border-border px-4 py-3 transition-colors hover:border-accent-line'
const CARD_TITLE = 'font-condensed text-sm font-bold uppercase tracking-[0.12em] text-fg-1'

export function NeedsYouPanel({ needs }: { needs: NeedsView }) {
  return (
    <AdminSection title="Needs you">
      {needs.allClear ? (
        <p className="text-sm text-fg-3">Nothing is waiting for you.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {needs.items.map((i) => (
            <li key={i.key}>
              <Link
                prefetch
                href={i.href}
                className={`${CARD_LINK} ${i.tone === 'todo' ? 'border-otl' : ''}`}
              >
                <span className={CARD_TITLE}>{i.title}</span>
                {i.detail !== null && (
                  <span
                    className={`text-sm ${i.tone === 'unknown' ? 'text-accent-readable' : 'text-fg-3'}`}
                  >
                    {i.detail}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </AdminSection>
  )
}

const TONE_CLASS: Record<StatusTone, string> = {
  on: 'text-win',
  off: 'text-fg-4',
  unknown: 'text-accent-readable',
}

const BAR_COLOUR = {
  ok: 'bg-win',
  warn: 'bg-otl',
  stop: 'bg-accent',
  unknown: 'bg-border',
} as const

export function StatusPanel({
  switches,
  spend,
  lastGame,
  deadline,
}: {
  switches: readonly StatusItem[]
  spend: SpendView
  lastGame: LastGameView
  deadline: DeadlineView
}) {
  return (
    <AdminSection
      title="Status"
      description="What is switched on, what the bots cost this month, and the last game. To change a switch, open its page."
    >
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {switches.map((s) => (
          <li key={s.key} className="border-b border-border-subtle">
            <Link prefetch href={s.href} className="flex items-center justify-between gap-3 py-2">
              <span className="text-sm text-fg-2">{s.label}</span>
              <span
                className={`font-condensed text-sm font-black uppercase tracking-[0.08em] ${TONE_CLASS[s.tone]}`}
              >
                {s.text}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <dt className="font-condensed text-xs font-semibold uppercase tracking-[0.18em] text-fg-4">
            AI spend this month
          </dt>
          <dd className="text-sm text-fg-1">{spend.text}</dd>
          {spend.pct !== null && (
            <div className="h-1.5 w-full bg-border-subtle" aria-hidden="true">
              <div
                className={`h-full ${BAR_COLOUR[spend.level]}`}
                style={{ width: `${String(spend.pct)}%` }}
              />
            </div>
          )}
          <dd className="text-xs text-fg-4">News, press and front office together.</dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="font-condensed text-xs font-semibold uppercase tracking-[0.18em] text-fg-4">
            Last game
          </dt>
          <dd className={`text-sm ${lastGame.known ? 'text-fg-1' : 'text-accent-readable'}`}>
            {lastGame.text}
          </dd>
          {lastGame.ago !== null && <dd className="text-xs text-fg-4">{lastGame.ago}</dd>}
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="font-condensed text-xs font-semibold uppercase tracking-[0.18em] text-fg-4">
            Front office deadline
          </dt>
          <dd className={`text-sm ${deadline.known ? 'text-fg-1' : 'text-accent-readable'}`}>
            {deadline.text}
          </dd>
        </div>
      </dl>
    </AdminSection>
  )
}

export function ToolGroups() {
  return (
    <>
      {ADMIN_LINK_GROUPS.map((g) => (
        <AdminSection key={g.id} title={g.title}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {g.links.map((l) => (
              <li key={l.href}>
                <Link prefetch href={l.href} className={CARD_LINK}>
                  <span className={CARD_TITLE}>{l.label}</span>
                  <span className="text-sm text-fg-4">{l.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </AdminSection>
      ))}
    </>
  )
}
