import { PlayerLink } from '@/components/ui/player-link'
import { formatCapHit, PRETEND_LINE } from '@/lib/contracts/format'
import { summarize, type ContractView } from '@/lib/contracts/view'

/**
 * The /contracts board: team total, counts, share bar and one row per approved deal. Server
 * component; it only receives `ContractView`s (approved deals, no GM note, no proposal text).
 */

const TILE = 'flex flex-col gap-1 border border-border bg-surface p-4'
const TILE_LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'
const TILE_VALUE = 'font-condensed text-3xl font-extrabold leading-none text-fg-1 sm:text-4xl'

/** Segment colours for the share bar, biggest deal first; a contract year is amber. */
const SHARE_SHADES = ['#e84131', '#c2321f', '#9e2a1c', '#6f6a6c', '#575254', '#474344']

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
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {Array.from({ length: view.lengthYears }, (_, i) => (
        <span key={i} className={`h-2 w-[18px] ${i < view.yearsLeft ? color : 'bg-border'}`} />
      ))}
    </span>
  )
}

export function ContractsBoard({
  views,
  titleName,
}: {
  views: readonly ContractView[]
  titleName: string | null
}) {
  const sorted = [...views].sort(
    (a, b) =>
      Number(a.state === 'free-agent') - Number(b.state === 'free-agent') ||
      b.capHit - a.capHit ||
      a.gamertag.localeCompare(b.gamertag),
  )
  const s = summarize(views)
  const live = sorted.filter((v) => v.state !== 'free-agent')

  if (views.length === 0) {
    return (
      <p className="border border-border bg-surface px-4 py-6 text-sm text-fg-3">
        No deals yet. The GM approves each deal before it shows here.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={`${TILE} border-t-[3px] border-t-accent`}>
          <span className={TILE_LABEL}>Team total</span>
          <span className={TILE_VALUE}>{formatCapHit(s.totalCap)}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>Players signed</span>
          <span className={TILE_VALUE}>{s.signed}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>
            {titleName === null
              ? 'Free agents after this season'
              : `Free agents after ${titleName}`}
          </span>
          <span className={`${TILE_VALUE} ${s.expiring > 0 ? 'text-otl' : ''}`}>{s.expiring}</span>
        </div>
        <div className={TILE}>
          <span className={TILE_LABEL}>Top deal</span>
          <span className={`${TILE_VALUE} truncate`}>{s.top?.gamertag ?? '—'}</span>
        </div>
      </div>

      {live.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className={TILE_LABEL}>Share of the total</span>
          <div
            className="flex h-7 gap-0.5"
            role="img"
            aria-label={`Share of team total by player: ${live
              .map((v) => `${v.gamertag} ${String(percent(v.capHit, s.totalCap))}%`)
              .join(', ')}`}
          >
            {live.map((v, i) => (
              <span
                key={v.playerId}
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

      <div className="overflow-x-auto border border-border bg-surface">
        <table className="w-full min-w-[640px] border-collapse text-base">
          <thead>
            <tr className="text-left font-condensed text-xs uppercase tracking-[0.1em] text-fg-4">
              <th className="border-b border-border px-4 py-3">Player</th>
              <th className="border-b border-border px-4 py-3">Cap hit</th>
              <th className="border-b border-border px-4 py-3">Type</th>
              <th className="border-b border-border px-4 py-3">Term</th>
              <th className="border-b border-border px-4 py-3">Years left</th>
              <th className="border-b border-border px-4 py-3">Runs through</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((v) => (
              <tr key={v.playerId}>
                <td className="border-b border-border-subtle px-4 py-3">
                  <PlayerLink playerId={v.playerId} className="font-bold text-fg-1 hover:underline">
                    {v.gamertag}
                  </PlayerLink>
                  {v.jerseyNumber !== null && (
                    <span className="ml-1.5 text-fg-4">#{v.jerseyNumber}</span>
                  )}
                </td>
                <td className="border-b border-border-subtle px-4 py-3 text-lg font-extrabold tabular-nums text-fg-1">
                  {v.capText}
                </td>
                <td className="border-b border-border-subtle px-4 py-3 text-fg-2">{v.typeText}</td>
                <td className="border-b border-border-subtle px-4 py-3 text-fg-2">
                  {v.lengthYears} {v.lengthYears === 1 ? 'year' : 'years'}
                </td>
                <td className="border-b border-border-subtle px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Pips view={v} />
                    <span className={`text-sm ${stateColor(v)}`}>{v.leftText}</span>
                  </div>
                </td>
                <td className="border-b border-border-subtle px-4 py-3 text-fg-2">
                  {v.state === 'free-agent' ? '—' : (v.runsThrough ?? '—')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-fg-4">{PRETEND_LINE}</p>
    </div>
  )
}
