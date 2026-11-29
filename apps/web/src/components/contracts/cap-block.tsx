import Link from 'next/link'
import { formatCapHit } from '@/lib/contracts/format'
import { summarize, type ContractView } from '@/lib/contracts/view'

/**
 * "Team payroll vs the cap": payroll, share used, cap space and the share-of-payroll bar. One
 * component for /contracts and /roster, so both pages show the same numbers. Server component; it
 * only receives `ContractView`s (approved deals, no GM note, no proposal text). Renders nothing
 * when there is no deal. `linkToContracts` adds the link to the full page (used on /roster).
 */

const BLOCK_LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'

/** Segment colours for the share bar, biggest deal first; a contract year is amber. */
const SHARE_SHADES = ['#e84131', '#c2321f', '#9e2a1c', '#6f6a6c', '#575254', '#474344']

export function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

export function CapBlock({
  views,
  linkToContracts = false,
}: {
  views: readonly ContractView[]
  linkToContracts?: boolean
}) {
  if (views.length === 0) return null
  const s = summarize(views)
  const live = views
    .filter((v) => v.state !== 'free-agent')
    .sort((a, b) => b.capHit - a.capHit || a.name.localeCompare(b.name))
  const used = percent(s.payroll, s.capLimit)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <span className={BLOCK_LABEL}>Team payroll vs the cap</span>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-3">
            NHL cap 2026-27: {formatCapHit(s.capLimit)}
            {linkToContracts && (
              <Link
                prefetch
                href="/contracts"
                className="font-condensed text-xs font-semibold uppercase tracking-wider text-fg-4 transition-colors hover:text-fg-1"
              >
                All contracts <span aria-hidden>→</span>
              </Link>
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="font-condensed text-4xl font-extrabold text-fg-1 sm:text-5xl">
            {formatCapHit(s.payroll)}
          </span>
          <span className="text-fg-3">
            of {formatCapHit(s.capLimit)} · {used}% used ·{' '}
            {s.capSpace >= 0
              ? `${formatCapHit(s.capSpace)} cap space`
              : `${formatCapHit(-s.capSpace)} over the cap`}
          </span>
        </div>
        <div
          className="h-3 w-full border border-border bg-surface"
          role="img"
          aria-label={`Payroll ${formatCapHit(s.payroll)} of ${formatCapHit(s.capLimit)}`}
        >
          <div
            className={`h-full ${s.capSpace < 0 ? 'bg-accent-readable' : 'bg-accent'}`}
            style={{ width: `${String(Math.min(100, used))}%` }}
          />
        </div>
      </div>

      {live.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className={BLOCK_LABEL}>Share of the payroll</span>
          <div
            className="flex h-7 gap-0.5"
            role="img"
            aria-label={`Share of payroll by player: ${live
              .map((v) => `${v.name} ${String(percent(v.capHit, s.payroll))}%`)
              .join(', ')}`}
          >
            {live.map((v, i) => (
              <span
                key={`${String(v.playerId ?? 'ai')}-${v.gamertag}`}
                style={{
                  flex: v.capHit,
                  background:
                    v.state === 'contract-year' && live.length > 1
                      ? '#f59e0b'
                      : (SHARE_SHADES[Math.min(i, SHARE_SHADES.length - 1)] ?? '#474344'),
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
