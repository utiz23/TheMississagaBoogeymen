'use client'

import { PlayerLink } from '@/components/ui/player-link'
import type { PlayerScoreEntry, ScoreFactor } from '@/lib/match-recap'
import { formatPosition } from '@/lib/format'
import { delayVar, staggerDelay } from '@/lib/motion'
import { CountUp } from './motion'
import { PositionPill } from './position-pill'

// One performer row for the rail list. This replaced the 360px-tall three-star
// cards in a 3-up grid (the old `star-card.tsx`) — which is what overflowed the
// 1/4 rail after the Phase 2 regrid. The prototype uses a compact ranked row that
// expands into the score breakdown, so the same information survives at rail
// width. Top-3 rows keep the star glyphs and the accent tint; the rest of the
// list uses the identical template, which is why rows 1–10 read as one ladder.

interface PerformerRowProps {
  entry: PlayerScoreEntry
  rank: number
  opponentLabel: string
  /** Signed delta vs season-to-date average. Top 3 / BGM only; null otherwise. */
  vsSeasonAvg: number | null
  expanded: boolean
  panelId: string
  onToggle: () => void
}

const RANK_STARS = ['★★★', '★★', '★']

/**
 * Ladder deal-in. Ranks are 1-based and the list can show 11+ rows, so the
 * stagger is capped — the rail should be settled well inside the page's
 * overall entrance budget.
 */
function rowDelay(rank: number): number {
  return 200 + staggerDelay(rank - 1, 55, 550)
}

/** Each score counts up as its own row arrives, so the ladder reads in order. */
const SCORE_COUNT_MS = 520
/**
 * #1 flares as its count lands. `gs-flare-drop` is a `filter` cue rather than a
 * text-shadow one specifically so it doesn't fight the resting glow the top
 * score already carries inline.
 */
const TOP_FLARE_MS = 700

export function PerformerRow({
  entry,
  rank,
  opponentLabel,
  vsSeasonAvg,
  expanded,
  panelId,
  onToggle,
}: PerformerRowProps) {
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

  const rowClass = [
    'grid w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-x-[9px] border-t border-border-subtle px-[13px] py-2 text-left outline-none transition-colors',
    'cursor-pointer hover:bg-surface-raised',
    expanded ? 'bg-surface-raised [box-shadow:inset_2px_0_0_var(--color-accent)]' : tint,
  ].join(' ')

  const scoreClass = isTop3 ? 'text-accent' : entry.score < 0 ? 'text-fg-5' : 'text-fg-2'

  return (
    <div className="gs-row-in" style={delayVar(rowDelay(rank))}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={rowClass}
      >
        <span
          className={`text-center font-condensed text-[13px] font-black leading-none tabular-nums ${
            isTop3 ? 'text-accent' : 'text-fg-3'
          }`}
        >
          {rank}
        </span>

        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className="truncate font-condensed text-[12.5px] font-extrabold uppercase tracking-[0.02em] text-fg-1">
            {entry.gamertag}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className={`border px-[7px] py-0.5 font-condensed text-[12px] font-extrabold uppercase tracking-[0.16em] ${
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
            {/* Star size is set by eye, NOT to the prototype's literal 12px: `★`
                falls back out of Barlow to a symbol font that sits small and thin
                in its em box, so it needs ~1.33× its neighbours to read as their
                equal. See HANDOFF "Symbol glyphs need ~1.33× the text size". */}
            {isTop3 ? (
              <span
                aria-hidden
                className={`font-condensed text-[15px] leading-none tracking-[-1px] text-accent ${
                  rank === 1 ? 'gs-star-breathe [text-shadow:0_0_8px_rgba(232,65,49,0.5)]' : ''
                }`}
              >
                {RANK_STARS[rank - 1]}
              </span>
            ) : null}
          </span>
        </span>

        <span
          className={`text-right font-condensed text-[18px] font-black leading-none tabular-nums ${scoreClass} ${
            rank === 1 ? 'gs-flare-drop [text-shadow:0_0_12px_rgba(232,65,49,0.28)]' : ''
          }`}
          style={rank === 1 ? delayVar(TOP_FLARE_MS) : undefined}
        >
          <CountUp
            value={entry.score}
            decimals={2}
            durationMs={SCORE_COUNT_MS}
            delayMs={rowDelay(rank)}
          >
            {entry.score.toFixed(2)}
          </CountUp>
        </span>
      </button>

      {expanded ? (
        <div
          id={panelId}
          className="flex flex-col gap-[7px] border-t border-border-subtle bg-background px-[13px] pb-[11px] pt-[9px] [box-shadow:inset_2px_0_0_var(--color-accent)]"
        >
          <BreakdownBar breakdown={entry.breakdown} score={entry.score} />
          <SeasonDelta vsSeasonAvg={vsSeasonAvg} isBgm={isBgm} />
          {isBgm && entry.playerId !== null ? (
            <PlayerLink
              playerId={entry.playerId}
              fallback={null}
              className="gs-nudge-host self-start font-condensed text-[12px] font-bold uppercase tracking-[0.12em] text-accent hover:underline"
            >
              Full player page{' '}
              {/* inline-block is load-bearing: `transform` does not apply to a
                  non-replaced inline box, so the nudge would silently no-op. */}
              <span aria-hidden className="gs-nudge inline-block">
                →
              </span>
            </PlayerLink>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// ─── Expanded panel blocks ────────────────────────────────────────────────────

// The prototype's panel is exactly three things: the "where the N came from"
// caption, the segmented bar, and its legend. The per-stat grid that used to sit
// under the bar (G · A · +/− · SOG · Hits · TOI, and the goalie SV/SA/SV%/GA
// variant) is gone — the box score and the lineup drawers already carry those
// numbers, and the panel is about where the SCORE came from.
//
// `SeasonDelta` and `BreakdownBar` are exported for the Three Stars module
// (three-stars.tsx), which shows the same two blocks for each star. This is a
// client file, so a server component can render the two components but cannot
// call a plain function from here: `factorColor` and `shortLabel` stay private.

export function SeasonDelta({
  vsSeasonAvg,
  isBgm,
}: {
  vsSeasonAvg: number | null
  isBgm: boolean
}) {
  // The one thing kept that the prototype has no equivalent for. Styled to the
  // panel's own idiom rather than left at its old 10px.
  //
  // Opponents have no profile history, so "no season data" would be noise on
  // their rows — say nothing at all instead.
  if (vsSeasonAvg === null) {
    if (!isBgm) return null
    return (
      <span className="font-condensed text-[12px] font-bold uppercase tracking-[0.12em] text-fg-4">
        — no season data
      </span>
    )
  }
  return (
    <span className="font-condensed text-[12px] font-bold uppercase tracking-[0.12em] text-fg-4">
      <span className={vsSeasonAvg >= 0 ? 'font-extrabold text-win' : 'font-extrabold text-loss'}>
        {vsSeasonAvg >= 0 ? '+' : ''}
        {vsSeasonAvg.toFixed(1)}
      </span>{' '}
      vs season avg
    </span>
  )
}

/**
 * "Where the 7.65 came from" — segmented bar + legend. Only positive factors
 * build width (the bar shows where the score CAME FROM, not where it was
 * docked); the two largest negatives ride along in the legend with a `−`.
 */
export function BreakdownBar({ breakdown, score }: { breakdown: ScoreFactor[]; score: number }) {
  const positives = breakdown.filter((f) => f.contribution > 0)
  const positiveTotal = positives.reduce((sum, f) => sum + f.contribution, 0)
  const segments = positives.map((f) => ({
    label: f.label,
    pct: positiveTotal > 0 ? (f.contribution / positiveTotal) * 100 : 0,
    color: factorColor(f.label, true),
  }))
  const negatives = breakdown
    .filter((f) => f.contribution < 0)
    .sort((a, b) => a.contribution - b.contribution)
    .slice(0, 2)
  const legend = [
    ...positives.sort((a, b) => b.contribution - a.contribution).slice(0, 4),
    ...negatives,
  ]

  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-condensed text-[12px] font-extrabold uppercase tracking-[0.14em] text-fg-4">
        Where the {score.toFixed(2)} came from
      </span>
      {/* The breakdown only renders while the row is open, so these run on
          expand without needing a [open]-style gate — mounting IS the trigger. */}
      <div className="flex h-1.5 overflow-hidden border border-border bg-charcoal">
        {segments.map((seg, index) => (
          <span
            key={seg.label}
            className="gs-grow-x block h-full"
            style={{
              width: `${seg.pct.toFixed(2)}%`,
              background: seg.color,
              ...delayVar(index * 60),
            }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-2.5 gap-y-1">
        {legend.map((f) => {
          const isNeg = f.contribution < 0
          return (
            <span
              key={f.label}
              className="inline-flex items-center gap-[5px] font-condensed text-[12px] font-bold uppercase tracking-[0.1em] text-fg-4"
            >
              <span
                aria-hidden
                className="inline-block h-[7px] w-[7px] flex-none"
                style={{ background: factorColor(f.label, !isNeg) }}
              />
              {shortLabel(f.label)}{' '}
              <b className={`tabular-nums ${isNeg ? 'text-loss' : 'text-fg-2'}`}>
                {isNeg ? '' : '+'}
                {f.contribution.toFixed(1)}
              </b>
            </span>
          )
        })}
      </div>
    </div>
  )
}

function factorColor(label: string, positive: boolean): string {
  if (!positive) return 'var(--color-loss)'
  switch (label) {
    case 'Goals':
      return 'var(--color-accent)'
    case 'Assists':
      return 'var(--color-fg-1)'
    case '+/-':
      return 'var(--color-win)'
    case 'Shots':
      return 'rgba(232,65,49,0.55)'
    case 'FO Net':
    case 'SV%':
      return 'rgba(232,65,49,0.30)'
    case 'Hits':
      return 'var(--color-fg-4)'
    case 'Win Bonus':
      return 'var(--color-win)'
    case 'Takeaways':
    case 'Interceptions':
    case 'Blocked Shots':
    case 'Penalties Drawn':
    case 'Saves':
    case 'Desp. Saves':
    case 'Breakaway Saves':
    case 'Pen. Shot Saves':
    case 'Pokechecks':
      return 'var(--color-fg-3)'
    default:
      return 'var(--color-fg-4)'
  }
}

function shortLabel(label: string): string {
  switch (label) {
    case 'Goals':
      return 'G'
    case 'Assists':
      return 'A'
    case '+/-':
      return '+/−'
    case 'Shots':
      return 'SOG'
    case 'FO Net':
      return 'FO'
    case 'Goals Against':
      return 'GA'
    case 'Penalties Drawn':
      return 'PD'
    case 'Penalty Min':
      return 'PIM'
    case 'Win Bonus':
      return 'Win'
    case 'Blocked Shots':
      return 'BLK'
    case 'Takeaways':
      return 'TKA'
    case 'Interceptions':
      return 'INT'
    case 'Desp. Saves':
      return 'DSV'
    case 'Breakaway Saves':
      return 'BWY'
    case 'Pen. Shot Saves':
      return 'PSV'
    default:
      return label
  }
}
