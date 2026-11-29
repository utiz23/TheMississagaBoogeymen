import Link from 'next/link'
import { PlayerLink } from '@/components/ui/player-link'
import {
  CAP_GROUP_LABEL,
  type CapGroup,
  type CapSummary,
  type ShareSegment,
} from '@/lib/contracts/cap'
import { formatCapHit, formatPerPoint } from '@/lib/contracts/format'
import { CapShareBar, type ShareBlock } from './cap-share-bar'

/**
 * "Team payroll vs the cap" on /roster: five number tiles, the labelled share bar and three
 * panels (where the money sits, top earners, what comes off the books). Server component. It only
 * receives a `CapSummary` built from the approved deals, so every panel adds up to the payroll
 * the first tile shows.
 */

const LABEL = 'font-condensed text-xs font-semibold uppercase tracking-[0.12em] text-fg-4'
const TILE =
  'flex min-w-0 flex-col gap-1 border border-border bg-background px-3 py-2.5 sm:px-4 sm:py-3.5'
const PANEL = 'flex min-w-0 flex-col gap-3 border border-border bg-background p-4'
const TILE_VALUE = 'font-condensed text-xl font-extrabold leading-[1.1] text-fg-1 sm:text-[28px]'
const TILE_NOTE = 'text-xs text-fg-3 sm:text-[13px]'

/** Segment colours, biggest deal first; a contract year is amber (`--color-otl`). */
const SHADES = ['#d6372a', '#c2321f', '#9e2a1c', '#6f6a6c', '#575254', '#474344']
const AMBER = '#f59e0b'

const GROUP_COLOR: Readonly<Record<CapGroup, string>> = {
  F: '#d6372a',
  D: '#9e2a1c',
  G: '#6f6a6c',
  U: '#474344',
}

function colorOf(i: number, contractYear: boolean, many: boolean): string {
  if (contractYear && many) return AMBER
  return SHADES[Math.min(i, SHADES.length - 1)] ?? '#474344'
}

function sharePct(n: number): string {
  return `${String(n)}%`
}

/** A stacked bar plus a legend, for one split. Zero-count parts are left out. */
function Split({
  parts,
  aria,
}: {
  parts: readonly { key: string; label: string; total: number; color: string; count?: number }[]
  aria: string
}) {
  const shown = parts.filter((p) => p.total > 0)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-5 gap-0.5" role="img" aria-label={aria}>
        {shown.map((p) => (
          <span key={p.key} style={{ flex: `${String(p.total)} 1 0`, background: p.color }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-0.5 text-sm text-fg-2">
        {shown.map((p) => (
          <span key={p.key} className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5" style={{ background: p.color }} aria-hidden />
            {p.label}
            {p.count !== undefined ? `, ${String(p.count)}` : ''}{' '}
            <b className="font-bold text-fg-1">{formatCapHit(p.total)}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

function EarnerName({ s }: { s: ShareSegment }) {
  const cls = 'truncate'
  return s.linkable && s.playerId !== null ? (
    <PlayerLink playerId={s.playerId} className={`${cls} hover:underline`}>
      {s.name}
    </PlayerLink>
  ) : (
    <span className={cls}>{s.name}</span>
  )
}

export function CapStrip({
  summary: s,
  linkToContracts = false,
}: {
  summary: CapSummary
  linkToContracts?: boolean
}) {
  if (s.deals === 0) return null
  const many = s.segments.length > 1
  const blocks: ShareBlock[] = s.segments.map((seg, i) => {
    const color = colorOf(i, seg.contractYear, many)
    const detailPos = seg.positionText === '' ? '' : `${seg.positionText} · `
    const detail = `${detailPos}${seg.capText} · ${sharePct(seg.sharePct)} of payroll · ${seg.endsText}`
    return {
      key: seg.key,
      name: seg.name,
      detail,
      tip: `${seg.name}, ${seg.capText}, ${sharePct(seg.sharePct)} of payroll, ${seg.endsText}`,
      weight: seg.capHit,
      showLabel: seg.sharePct >= 5,
      amount: seg.capText,
      color,
      ink: color === AMBER ? '#1a1819' : '#ffffff',
    }
  })
  const overCap = s.capSpace < 0
  const next = s.nextSeason
  const nextSpace = next.space
  const biggest = s.biggest
  const best = s.bestValue
  const cy = s.contractYear

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <span className={LABEL}>Team payroll vs the cap</span>
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-3">
          NHL cap 2026-27: {formatCapHit(s.capLimit)} · {s.deals} {s.deals === 1 ? 'deal' : 'deals'}
          {linkToContracts && (
            <Link
              prefetch
              href="/contracts"
              className="font-condensed text-xs font-bold uppercase tracking-wider text-fg-4 transition-colors hover:text-fg-1"
            >
              All contracts <span aria-hidden>→</span>
            </Link>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5 lg:gap-3">
        <div className={`${TILE} col-span-2 border-accent bg-accent-soft lg:col-span-1`}>
          <span className={LABEL}>Payroll</span>
          <b className="font-condensed text-4xl font-extrabold leading-[1.05] text-fg-1 lg:text-[40px]">
            {formatCapHit(s.payroll)}
          </b>
          <div
            className="mt-1 h-2 border border-border bg-background"
            role="img"
            aria-label={`${String(s.usedPct)} percent of the cap used`}
          >
            <div
              className={`h-full ${overCap ? 'bg-accent-readable' : 'bg-accent'}`}
              style={{ width: `${String(Math.min(100, s.usedPct))}%` }}
            />
          </div>
          <span className={TILE_NOTE}>
            of {formatCapHit(s.capLimit)} · {s.usedPct}% used
          </span>
        </div>
        <div className={TILE}>
          <span className={LABEL}>{overCap ? 'Over the cap' : 'Cap space'}</span>
          <b className={`${TILE_VALUE} ${overCap ? 'text-accent-readable' : ''}`}>
            {formatCapHit(Math.abs(s.capSpace))}
          </b>
          <span className={TILE_NOTE}>
            {overCap
              ? 'Payroll is above the cap'
              : `Room for ${String(s.minimumDealsLeft)} more minimum deals (${formatCapHit(s.minimumDeal)} each)`}
          </span>
        </div>
        <div className={TILE}>
          <span className={LABEL}>Next season</span>
          <b className={TILE_VALUE}>{formatCapHit(next.left)}</b>
          <span className={TILE_NOTE}>
            {nextSpace >= 0
              ? `${formatCapHit(nextSpace)} space, if the cap stays ${formatCapHit(s.capLimit)}`
              : `${formatCapHit(-nextSpace)} over the cap`}
          </span>
        </div>
        <div className={TILE}>
          <span className={LABEL}>Biggest deal</span>
          <b className={TILE_VALUE}>{biggest?.capText ?? '—'}</b>
          <span className={`${TILE_NOTE} truncate`}>
            {biggest === null
              ? ''
              : `${biggest.name}${biggest.positionText === '' ? '' : ` · ${biggest.positionText}`} · ${sharePct(biggest.sharePct)} of payroll`}
          </span>
        </div>
        <div className={TILE}>
          <span className={LABEL}>Best value</span>
          <b className={TILE_VALUE}>
            {best === null
              ? '—'
              : `${formatPerPoint(best.segment.capHit, best.points) ?? '—'} / pt`}
          </b>
          <span className={`${TILE_NOTE} truncate`}>
            {best === null
              ? 'No member with points yet'
              : `${best.segment.name} · ${best.segment.capText} · ${best.leftText}`}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={LABEL}>Share of the payroll · hover or tap a block</span>
          {cy.count > 0 && (
            <span className="flex items-center gap-2 text-[13px] text-fg-3">
              <i className="inline-block h-3 w-3 bg-otl" aria-hidden />
              Contract year: {cy.count} {cy.count === 1 ? 'deal' : 'deals'},{' '}
              {formatCapHit(cy.total)} come off after {cy.label ?? 'this season'}
            </span>
          )}
        </div>
        <CapShareBar blocks={blocks} />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className={PANEL}>
          <span className={LABEL}>Where the money sits</span>
          <Split
            aria={`By position: ${s.byGroup
              .filter((g) => g.count > 0)
              .map((g) => `${CAP_GROUP_LABEL[g.group]} ${formatCapHit(g.total)}`)
              .join(', ')}`}
            parts={s.byGroup.map((g) => ({
              key: g.group,
              label: CAP_GROUP_LABEL[g.group],
              total: g.total,
              color: GROUP_COLOR[g.group],
            }))}
          />
          <Split
            aria={`Members ${formatCapHit(s.real.total)}, AI ${formatCapHit(s.ai.total)}`}
            parts={[
              {
                key: 'm',
                label: 'Members',
                total: s.real.total,
                color: '#d6372a',
                count: s.real.count,
              },
              { key: 'a', label: 'AI', total: s.ai.total, color: '#575254', count: s.ai.count },
            ]}
          />
        </div>

        <div className={PANEL}>
          <span className={LABEL}>Top earners</span>
          <ul className="flex flex-col">
            {s.topEarners.top.map((t, i) => (
              <li
                key={t.key}
                className="grid grid-cols-[minmax(0,1fr)_64px_40px] items-center gap-x-2.5 border-b border-border-subtle py-1.5 text-[15px]"
              >
                <span className="flex min-w-0 items-center font-condensed text-[17px] font-bold uppercase tracking-[0.03em] text-fg-1">
                  <i
                    className="mr-2 inline-block h-2.5 w-2.5 shrink-0"
                    style={{ background: colorOf(i, t.contractYear, many) }}
                    aria-hidden
                  />
                  <EarnerName s={t} />
                  {t.positionText !== '' && (
                    <span className="ml-1 shrink-0 text-[13px] font-semibold normal-case text-fg-4">
                      {t.positionText}
                    </span>
                  )}
                </span>
                <b className="text-right text-fg-1">{t.capText}</b>
                <span className="text-right text-sm text-fg-4">
                  {sharePct(Math.round(t.sharePct))}
                </span>
              </li>
            ))}
            {s.topEarners.otherCount > 0 && (
              <li className="grid grid-cols-[minmax(0,1fr)_64px_40px] items-center gap-x-2.5 py-1.5 text-[15px]">
                <span className="text-sm text-fg-3">
                  Other {s.topEarners.otherCount} {s.topEarners.otherCount === 1 ? 'deal' : 'deals'}
                </span>
                <b className="text-right text-fg-1">{formatCapHit(s.topEarners.otherTotal)}</b>
                <span className="text-right text-sm text-fg-4">
                  {sharePct(Math.round((s.topEarners.otherTotal / s.payroll) * 100))}
                </span>
              </li>
            )}
          </ul>
        </div>

        <div className={PANEL}>
          <span className={LABEL}>Comes off the books</span>
          <ul className="flex flex-col gap-2.5">
            {s.steps.map((p) => {
              const used = s.capLimit > 0 ? Math.round((p.left / s.capLimit) * 100) : 0
              return (
                <li
                  key={p.endsIn}
                  className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3"
                >
                  <span className="flex flex-col leading-tight">
                    <span className="font-condensed text-sm font-bold uppercase tracking-[0.05em] text-fg-1">
                      {p.when}
                    </span>
                    {p.off > 0 && <span className="text-xs text-fg-4">-{formatCapHit(p.off)}</span>}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span
                      className="relative block h-3.5 border border-border bg-surface"
                      role="img"
                      aria-label={`${p.seasonLabel === null ? 'Now' : `After ${p.seasonLabel}`}: ${String(used)} percent of the cap`}
                    >
                      <span
                        className="block h-full bg-accent"
                        style={{ width: `${String(Math.min(100, used))}%` }}
                      />
                    </span>
                    <span className="text-[13px] text-fg-2">
                      <b className="text-fg-1">{formatCapHit(p.left)}</b>{' '}
                      {p.space >= 0
                        ? `· ${formatCapHit(p.space)} space`
                        : `· ${formatCapHit(-p.space)} over`}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
          <span className="text-xs text-fg-4">
            Bars: payroll left, out of the {formatCapHit(s.capLimit)} cap.
          </span>
        </div>
      </div>
    </div>
  )
}
