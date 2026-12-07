'use client'

import { Fragment, useId, useState } from 'react'
import { PlayerLink } from '@/components/ui/player-link'
import { formatPosition } from '@/lib/format'
import type { PlayerScoreEntry, ScoreFactor } from '@/lib/match-recap'
import { formatSavePct, formatSeconds, performerKey } from '@/lib/match-recap'
import { SeasonDelta } from './performer-row'
import { PositionPill } from './position-pill'

// "All player scores (N)" — a closed drop-down with every ranked player of the
// game, both teams, as one table. Each row opens to show where that player's
// score came from: each factor with its stat, its weight and its points, and the
// total.
//
// This is the old table (`show-all-player-scores.tsx`, removed in game sheet
// revamp phase 6) brought back on the operator's request (2026-12-06: "the drop
// down list of all player game scores was more detailed"). Changes from the
// old one: the house colours and type sizes, the opponent in its own colour,
// links through PlayerLink (members only), the season difference in the open
// row, and the toggle is a real button in the row (the name link is not inside
// it).
//
// Narrow (the box below 480px: a phone, or the side column): SOG, hits and
// TOI/SV% are hidden, as before. The open row shows them.

interface AllPlayerScoresProps {
  /** `buildAllTeamScores`: every ranked player, the three stars first. */
  entries: PlayerScoreEntry[]
  /** `performerKey` → season difference (three-stars.ts `scoreDeltas`). */
  deltas: Record<string, number>
  /** `performerKey` → the name the star cards show. A row not in it shows its gamertag. */
  names: Record<string, string>
  /** The opponent's short name, for the team chip. */
  opponentLabel: string
  /** Players left out for having no recorded stats. */
  unrankedCount?: number | undefined
  className?: string
}

const RANK_STARS = ['★★★', '★★', '★']

export function AllPlayerScores({
  entries,
  deltas,
  names,
  opponentLabel,
  unrankedCount = 0,
  className = '',
}: AllPlayerScoresProps) {
  const [open, setOpen] = useState(false)
  const [openRow, setOpenRow] = useState<number | null>(null)
  const idBase = useId()
  if (entries.length === 0) return null
  const tableId = `${idBase}-table`

  return (
    <div className={`@container ${className}`}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v)
        }}
        aria-expanded={open}
        aria-controls={tableId}
        className="flex min-h-11 w-full items-center gap-2 px-3.5 py-2.5 text-left font-condensed text-[12px] font-extrabold uppercase tracking-[0.16em] text-fg-2 transition-colors hover:bg-surface-raised hover:text-accent"
      >
        <span aria-hidden className="text-fg-5">
          ▰
        </span>
        <span>
          All player scores{' '}
          <span className="tabular-nums text-fg-4">({entries.length.toString()})</span>
        </span>
        {/* Glyph, so sized by eye rather than to the 12px label beside it. */}
        <span
          aria-hidden
          className={`gs-chevron ml-auto inline-block text-[14px] leading-none ${open ? 'rotate-180' : ''}`}
        >
          ⌄
        </span>
      </button>

      <div id={tableId} hidden={!open} className="border-t border-border">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <Th>#</Th>
              <Th>Player</Th>
              <Th num>G</Th>
              <Th num>A</Th>
              <Th num>+/−</Th>
              <Th num wide>
                SOG
              </Th>
              <Th num wide>
                Hits
              </Th>
              <Th num wide>
                TOI · SV%
              </Th>
              <Th num>Score</Th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, i) => {
              const key = performerKey(entry)
              return (
                <ScoreRow
                  key={`${key}#${i.toString()}`}
                  entry={entry}
                  displayName={names[key] ?? entry.gamertag}
                  rank={i + 1}
                  opponentLabel={opponentLabel}
                  vsSeasonAvg={deltas[key] ?? null}
                  panelId={`${idBase}-row-${i.toString()}`}
                  isOpen={openRow === i}
                  onToggle={() => {
                    setOpenRow((prev) => (prev === i ? null : i))
                  }}
                />
              )
            })}
          </tbody>
        </table>
        <UnrankedNote count={unrankedCount} className="border-t border-border-subtle pt-2.5" />
      </div>
    </div>
  )
}

function Th({
  children,
  num = false,
  wide = false,
}: {
  children: React.ReactNode
  num?: boolean
  /** Hidden on a phone. */
  wide?: boolean
}) {
  return (
    <th
      scope="col"
      className={[
        'whitespace-nowrap border-b border-border bg-surface-raised px-2 py-2 font-condensed text-[12px] font-bold uppercase tracking-[0.14em] text-fg-5 first:pl-3.5 last:pr-3.5',
        num ? 'text-right' : 'text-left',
        wide ? 'hidden @min-[480px]:table-cell' : '',
      ].join(' ')}
    >
      {children}
    </th>
  )
}

const CELL = 'px-2 py-2 font-condensed text-[13px] tabular-nums first:pl-3.5 last:pr-3.5'

function ScoreRow({
  entry,
  displayName,
  rank,
  opponentLabel,
  vsSeasonAvg,
  panelId,
  isOpen,
  onToggle,
}: {
  entry: PlayerScoreEntry
  displayName: string
  rank: number
  opponentLabel: string
  vsSeasonAvg: number | null
  panelId: string
  isOpen: boolean
  onToggle: () => void
}) {
  const isBgm = entry.side === 'bgm'
  const isTop3 = rank <= 3
  const posLabel = entry.position ? formatPosition(entry.position) : entry.isGoalie ? 'G' : null
  const tint =
    rank === 1
      ? 'bg-accent/[0.06]'
      : rank === 2
        ? 'bg-accent/[0.03]'
        : rank === 3
          ? 'bg-accent/[0.015]'
          : ''
  const s = entry.stats
  const pmTone = s.plusMinus > 0 ? 'text-win' : s.plusMinus < 0 ? 'text-loss' : 'text-fg-3'
  const sa = s.shotsAgainst ?? 0
  const toiOrSv = entry.isGoalie
    ? sa > 0
      ? formatSavePct((s.saves ?? 0) / sa)
      : '—'
    : s.toiSeconds !== null
      ? formatSeconds(s.toiSeconds)
      : '—'
  const dash = <span className="text-fg-6">—</span>
  const name = (
    <span className="block truncate font-condensed text-[13px] font-extrabold uppercase tracking-[0.03em] text-fg-1">
      {displayName}
    </span>
  )

  return (
    <>
      <tr
        className={`cursor-pointer border-b border-border-subtle transition-colors hover:bg-surface-raised ${
          isOpen ? 'bg-surface-raised [box-shadow:inset_2px_0_0_var(--color-accent)]' : tint
        }`}
        // Mouse convenience: a click anywhere in the row opens it. The keyboard
        // and screen-reader control is the button in the score cell.
        onClick={onToggle}
      >
        <td
          className={`${CELL} whitespace-nowrap ${isTop3 ? 'font-black text-accent' : 'text-fg-3'}`}
        >
          {rank}
          {isTop3 ? (
            <span
              aria-hidden
              className="ml-1 hidden text-[12px] tracking-[-1px] @min-[480px]:inline"
            >
              {RANK_STARS[rank - 1]}
            </span>
          ) : null}
        </td>
        <td className={`${CELL} w-full max-w-0`}>
          {isBgm && entry.playerId !== null ? (
            // Stops the row's click: following the link must not also open the row.
            <span
              className="block min-w-0"
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <PlayerLink
                playerId={entry.playerId}
                className="block min-w-0 hover:text-accent-readable"
              >
                {name}
              </PlayerLink>
            </span>
          ) : (
            name
          )}
          <span className="mt-1 flex items-center gap-1.5">
            <span
              className={`border px-1.5 py-px font-condensed text-[12px] font-extrabold uppercase leading-tight tracking-[0.14em] ${
                isBgm
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : '[background:var(--opp-soft)] [border-color:var(--opp-line)] [color:var(--opp)]'
              }`}
            >
              {isBgm ? 'BGM' : opponentLabel}
            </span>
            {posLabel !== null ? (
              <PositionPill
                label={posLabel}
                position={entry.position}
                isGoalie={entry.isGoalie}
                tone="muted"
              />
            ) : null}
          </span>
        </td>
        <td className={`${CELL} text-right text-fg-2`}>{entry.isGoalie ? dash : s.goals}</td>
        <td className={`${CELL} text-right text-fg-2`}>{entry.isGoalie ? dash : s.assists}</td>
        <td className={`${CELL} text-right font-extrabold ${entry.isGoalie ? '' : pmTone}`}>
          {entry.isGoalie
            ? dash
            : s.plusMinus > 0
              ? `+${s.plusMinus.toString()}`
              : s.plusMinus.toString()}
        </td>
        <td className={`${CELL} hidden text-right text-fg-3 @min-[480px]:table-cell`}>
          {entry.isGoalie ? dash : s.shots}
        </td>
        <td className={`${CELL} hidden text-right text-fg-3 @min-[480px]:table-cell`}>
          {entry.isGoalie ? dash : s.hits}
        </td>
        <td className={`${CELL} hidden text-right text-fg-3 @min-[480px]:table-cell`}>{toiOrSv}</td>
        <td className={`${CELL} text-right`}>
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls={panelId}
            aria-label={`${displayName}: game score ${entry.score.toFixed(2)}. Show where it came from`}
            onClick={(e) => {
              e.stopPropagation()
              onToggle()
            }}
            className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap"
          >
            <span
              className={`font-black tabular-nums ${
                rank === 1
                  ? 'text-[15px] text-accent'
                  : isTop3
                    ? 'text-[15px] text-fg-1'
                    : entry.score < 0
                      ? 'text-[13px] text-fg-5'
                      : 'text-[13px] text-fg-2'
              }`}
            >
              {entry.score.toFixed(2)}
            </span>
            <span
              aria-hidden
              className={`gs-chevron inline-block text-[12px] leading-none text-fg-5 ${isOpen ? 'rotate-180' : ''}`}
            >
              ⌄
            </span>
          </button>
        </td>
      </tr>
      <tr id={panelId} hidden={!isOpen}>
        <td
          colSpan={9}
          className="border-b border-border bg-background/40 px-3.5 py-3 @min-[480px]:px-6"
        >
          <div className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <SeasonDelta vsSeasonAvg={vsSeasonAvg} isBgm={isBgm} />
            {/* The columns a phone hides. */}
            <span className="font-condensed text-[12px] uppercase tracking-[0.1em] text-fg-4 @min-[480px]:hidden">
              {entry.isGoalie
                ? `SV% ${toiOrSv}`
                : `SOG ${s.shots.toString()} · Hits ${s.hits.toString()} · TOI ${toiOrSv}`}
            </span>
          </div>
          <BreakdownTable breakdown={entry.breakdown} />
        </td>
      </tr>
    </>
  )
}

// ─── Where the score came from: one row per factor ───────────────────────────

function BreakdownTable({ breakdown }: { breakdown: ScoreFactor[] }) {
  // A factor with no stat and no points is left out (all of them, if all are 0).
  const nonZero = breakdown.filter((f) => f.value !== 0 || f.contribution !== 0)
  const rows = nonZero.length > 0 ? nonZero : breakdown
  const total = breakdown.reduce((sum, f) => sum + f.contribution, 0)
  const head =
    'py-1.5 font-condensed text-[12px] font-semibold uppercase tracking-[0.14em] text-fg-5'

  return (
    <table className="w-full max-w-md text-[13px]">
      <caption className="sr-only">Where the game score came from</caption>
      <thead>
        <tr className="border-b border-border">
          <th scope="col" className={`${head} text-left`}>
            Factor
          </th>
          <th scope="col" className={`${head} text-right`}>
            Stat
          </th>
          <th scope="col" className={`${head} text-right`}>
            Weight
          </th>
          <th scope="col" className={`${head} text-right`}>
            Points
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((fac) => (
          <Fragment key={fac.label}>
            <FactorRow fac={fac} />
          </Fragment>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-border">
          <th
            scope="row"
            colSpan={3}
            className="py-1.5 text-left font-condensed text-[12px] font-bold uppercase tracking-[0.14em] text-fg-4"
          >
            Total
          </th>
          <td
            className={`py-1.5 text-right font-condensed font-black tabular-nums ${
              total >= 0 ? 'text-fg-1' : 'text-loss'
            }`}
          >
            {total.toFixed(2)}
          </td>
        </tr>
      </tfoot>
    </table>
  )
}

function FactorRow({ fac }: { fac: ScoreFactor }) {
  const isNeg = fac.contribution < 0
  const isZero = fac.value === 0
  const stat = fac.label === 'SV%' ? formatSavePct(fac.value) : fac.value.toString()
  return (
    <tr className={`border-b border-border-subtle ${isZero ? 'opacity-50' : ''}`}>
      <td className="py-1 text-fg-3">{fac.label}</td>
      <td className="py-1 text-right tabular-nums text-fg-2">{stat}</td>
      <td className="py-1 text-right tabular-nums text-fg-5">×{Math.abs(fac.weight).toFixed(2)}</td>
      <td
        className={`py-1 text-right font-semibold tabular-nums ${
          isNeg ? 'text-loss' : isZero ? 'text-fg-5' : 'text-win'
        }`}
      >
        {fac.contribution >= 0 ? '+' : ''}
        {fac.contribution.toFixed(2)}
      </td>
    </tr>
  )
}

/** "2 players with no recorded stats aren't ranked." Nothing when the count is 0. */
export function UnrankedNote({ count, className = '' }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <p
      className={`px-3.5 pb-3 font-condensed text-[12px] tracking-[0.04em] text-fg-5 ${className}`}
    >
      {count === 1
        ? '1 player with no recorded stats isn’t ranked.'
        : `${String(count)} players with no recorded stats aren’t ranked.`}
    </p>
  )
}
