import { PlayerLink } from '@/components/ui/player-link'
import { CAP_GROUP_LABEL, type CapBreakdown, type CapSlice } from '@/lib/contracts/cap'
import { formatCapHit, formatPerPoint } from '@/lib/contracts/format'
import type { ContractView } from '@/lib/contracts/view'
import { percent } from './cap-block'

/**
 * The fuller payroll breakdown on /contracts: by position, members vs AI, what comes off the books
 * in each coming season, the biggest deal and the best value. Server component; it only receives
 * a `CapBreakdown` built from approved deals (no proposals, no expired deals, no GM text).
 */

const LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'
const CARD = 'flex flex-col gap-3 border border-border bg-surface p-4'

function NameLink({ v }: { v: ContractView }) {
  return v.linkable && v.playerId !== null ? (
    <PlayerLink playerId={v.playerId} className="font-bold text-fg-1 hover:underline">
      {v.name}
    </PlayerLink>
  ) : (
    <span className="font-bold text-fg-1">{v.name}</span>
  )
}

/** One line: label, amount, share of the payroll, and a thin bar. */
function Line({
  label,
  slice,
  payroll,
  sub,
}: {
  label: string
  slice: CapSlice
  payroll: number
  sub?: string
}) {
  const share = percent(slice.total, payroll)
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-fg-2">
          {label}
          <span className="ml-2 text-xs text-fg-4">
            {slice.count} {slice.count === 1 ? 'deal' : 'deals'}
          </span>
        </span>
        <span className="font-condensed text-lg font-extrabold tabular-nums text-fg-1">
          {formatCapHit(slice.total)}
          <span className="ml-2 text-xs font-semibold text-fg-4">{share}%</span>
        </span>
      </div>
      <div className="h-1.5 w-full bg-border">
        <div className="h-full bg-accent" style={{ width: `${String(share)}%` }} />
      </div>
      {sub !== undefined && <span className="text-xs text-fg-4">{sub}</span>}
    </li>
  )
}

export function CapBreakdownSection({ breakdown: b }: { breakdown: CapBreakdown }) {
  if (b.payroll <= 0) return null
  const anyComing = b.comingOff.some((s) => s.count > 0)
  return (
    <section className="flex flex-col gap-3" aria-label="Payroll breakdown">
      <span className={LABEL}>Payroll breakdown</span>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={CARD}>
          <span className={LABEL}>By position</span>
          <ul className="flex flex-col gap-3">
            {b.byGroup.map((g) => (
              <Line key={g.group} label={CAP_GROUP_LABEL[g.group]} slice={g} payroll={b.payroll} />
            ))}
          </ul>
        </div>
        <div className={CARD}>
          <span className={LABEL}>Team members vs AI</span>
          <ul className="flex flex-col gap-3">
            <Line label="Team members" slice={b.real} payroll={b.payroll} />
            <Line label="AI players" slice={b.ai} payroll={b.payroll} />
          </ul>
        </div>
      </div>

      {anyComing && (
        <div className={CARD}>
          <span className={LABEL}>Comes off the books</span>
          <ul className="flex flex-col gap-3">
            {b.comingOff.map((s) => (
              <li
                key={s.label}
                className="flex flex-col gap-0.5 border-b border-border-subtle pb-3 last:border-b-0 last:pb-0"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-fg-2">
                    {s.endsIn === 0 ? 'Later' : `End of ${s.label}`}
                  </span>
                  <span className="font-condensed text-lg font-extrabold tabular-nums text-fg-1">
                    {s.count > 0 ? formatCapHit(s.total) : '—'}
                  </span>
                </div>
                <span className="text-sm text-fg-3">
                  {s.count > 0 ? s.names.join(', ') : 'No deal ends then.'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className={CARD}>
          <span className={LABEL}>Biggest deal</span>
          {b.biggest === null ? (
            <span className="text-fg-3">—</span>
          ) : (
            <>
              <span className="font-condensed text-3xl font-extrabold leading-none text-fg-1">
                {b.biggest.capText}
              </span>
              <span>
                <NameLink v={b.biggest} />
                <span className="ml-2 text-sm text-fg-4">
                  {percent(b.biggest.capHit, b.payroll)}% of the payroll
                </span>
              </span>
            </>
          )}
        </div>
        <div className={CARD}>
          <span className={LABEL}>Best value</span>
          {b.bestValue === null ? (
            <span className="text-fg-3">No member with points yet.</span>
          ) : (
            <>
              <span className="font-condensed text-3xl font-extrabold leading-none text-fg-1">
                {formatPerPoint(b.bestValue.view.capHit, b.bestValue.points) ?? '—'}
                <span className="ml-2 text-base font-semibold text-fg-4">per point</span>
              </span>
              <span>
                <NameLink v={b.bestValue.view} />
                <span className="ml-2 text-sm text-fg-4">
                  {b.bestValue.view.capText} for {b.bestValue.points} points this title
                </span>
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
