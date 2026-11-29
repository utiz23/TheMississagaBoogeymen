import { PlayerLink } from '@/components/ui/player-link'
import { formatCapHit, PRETEND_LINE } from '@/lib/contracts/format'
import { summarize, type ContractView } from '@/lib/contracts/view'

/**
 * The /contracts board: payroll against the NHL-style cap, counts, share bar, one row per running
 * deal, and the free agents. Server component; it only receives `ContractView`s (approved deals,
 * no GM note, no proposal text). AI skaters (call-ups) have no player page, so no link.
 */

const TILE = 'flex flex-col gap-1 border border-border bg-surface p-4'
const TILE_LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'
const TILE_VALUE = 'font-condensed text-3xl font-extrabold leading-none text-fg-1 sm:text-4xl'
const TH = 'border-b border-border px-4 py-3'
const TD = 'border-b border-border-subtle px-4 py-3'

/** Segment colours for the share bar, biggest deal first; a contract year is amber. */
const SHARE_SHADES = ['#e84131', '#c2321f', '#9e2a1c', '#6f6a6c', '#575254', '#474344']

export const AI_CALL_UP = 'Oregon Outlaws call-up'

function percent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0
}

export function stateColor(v: ContractView): string {
  return v.state === 'contract-year'
    ? 'text-otl'
    : v.state === 'free-agent'
      ? 'text-accent-readable'
      : 'text-fg-2'
}

function Pips({ view }: { view: ContractView }) {
  const color =
    view.state === 'contract-year'
      ? 'bg-otl'
      : view.state === 'free-agent'
        ? 'bg-border'
        : 'bg-accent'
  // A long final-year entry-level deal would draw a wall of pips: show at most 8, the last ones.
  const shown = Math.min(view.lengthYears, 8)
  const left = Math.min(view.yearsLeft, shown)
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: shown }, (_, i) => (
        <span key={i} className={`h-2 w-[18px] ${i < left ? color : 'bg-border'}`} />
      ))}
    </span>
  )
}

function Name({ v }: { v: ContractView }) {
  const label = (
    <>
      {v.gamertag}
      {v.jerseyNumber !== null && <span className="ml-1.5 text-fg-4">#{v.jerseyNumber}</span>}
    </>
  )
  return (
    <div className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-2">
        {v.linkable && v.playerId !== null ? (
          <PlayerLink playerId={v.playerId} className="font-bold text-fg-1 hover:underline">
            {label}
          </PlayerLink>
        ) : (
          <span className="font-bold text-fg-1">{label}</span>
        )}
        {v.isAi && (
          <span className="border border-border px-1.5 py-px font-condensed text-[10px] font-extrabold uppercase tracking-[0.14em] text-fg-3">
            AI
          </span>
        )}
      </span>
      {v.callUp && (
        <span className="text-xs text-fg-4">
          {v.position !== null && `${v.position} · `}
          {AI_CALL_UP}
        </span>
      )}
    </div>
  )
}

function DealRows({ rows }: { rows: readonly ContractView[] }) {
  return (
    <>
      {rows.map((v) => (
        <tr key={`${String(v.playerId ?? 'ai')}-${v.gamertag}`}>
          <td className={TD}>
            <Name v={v} />
          </td>
          <td className={`${TD} text-lg font-extrabold tabular-nums text-fg-1`}>{v.capText}</td>
          <td className={`${TD} text-fg-2`}>{v.typeDetail}</td>
          <td className={`${TD} text-fg-2`}>{v.termText}</td>
          <td className={TD}>
            <div className="flex items-center gap-2">
              <Pips view={v} />
              <span className={`text-sm ${stateColor(v)}`}>{v.leftText}</span>
            </div>
          </td>
          <td className={`${TD} text-fg-2`}>
            {v.expiresText ?? '—'}
            <span className="block text-xs text-fg-4">from {v.signedLabel}</span>
          </td>
        </tr>
      ))}
    </>
  )
}

function Table({ rows, caption }: { rows: readonly ContractView[]; caption: string }) {
  return (
    <div className="flex flex-col gap-2">
      <span className={TILE_LABEL}>{caption}</span>
      <div className="overflow-x-auto border border-border bg-surface">
        <table className="w-full min-w-[720px] border-collapse text-base">
          <thead>
            <tr className="text-left font-condensed text-xs uppercase tracking-[0.1em] text-fg-4">
              <th className={TH}>Player</th>
              <th className={TH}>Cap hit</th>
              <th className={TH}>Type</th>
              <th className={TH}>Term</th>
              <th className={TH}>Seasons left</th>
              <th className={TH}>Expires</th>
            </tr>
          </thead>
          <tbody>
            <DealRows rows={rows} />
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function ContractsBoard({
  views,
  seasonLabel,
}: {
  views: readonly ContractView[]
  seasonLabel: string | null
}) {
  const byCap = (a: ContractView, b: ContractView) =>
    b.capHit - a.capHit || a.gamertag.localeCompare(b.gamertag)
  const live = views.filter((v) => v.state !== 'free-agent').sort(byCap)
  const free = views.filter((v) => v.state === 'free-agent').sort(byCap)
  const s = summarize(views)

  if (views.length === 0) {
    return (
      <p className="border border-border bg-surface px-4 py-6 text-sm text-fg-3">
        No deals yet. The GM approves each deal before it shows here.
      </p>
    )
  }

  const used = percent(s.payroll, s.capLimit)
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <span className={TILE_LABEL}>Team payroll vs the cap</span>
          <span className="text-sm text-fg-3">NHL cap 2026-27: {formatCapHit(s.capLimit)}</span>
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

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={`${TILE} border-t-[3px] border-t-accent`}>
          <span className={TILE_LABEL}>Players signed</span>
          <span className={TILE_VALUE}>{s.signed}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>
            {seasonLabel === null
              ? 'Free agents after this season'
              : `Free agents after ${seasonLabel}`}
          </span>
          <span className={`${TILE_VALUE} ${s.expiring > 0 ? 'text-otl' : ''}`}>{s.expiring}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>Free agents now</span>
          <span className={TILE_VALUE}>{s.freeAgents}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>Top deal</span>
          <span className={`${TILE_VALUE} truncate`}>{s.top?.gamertag ?? '—'}</span>
        </div>
      </div>

      {live.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className={TILE_LABEL}>Share of the payroll</span>
          <div
            className="flex h-7 gap-0.5"
            role="img"
            aria-label={`Share of payroll by player: ${live
              .map((v) => `${v.gamertag} ${String(percent(v.capHit, s.payroll))}%`)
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

      <Table rows={live} caption="Signed" />
      {free.length > 0 && <Table rows={free} caption="Free agents" />}
      <p className="text-sm text-fg-4">{PRETEND_LINE} AI = a computer player on the bench.</p>
    </div>
  )
}
