import type { PlayerScoreEntry } from '@/lib/match-recap'
import { PerformerScoreList } from './performer-score-list'

// "All player scores (N)" — a closed drop-down with every ranked player of the
// game, both teams. Each row opens to show where that player's score came from
// (the bar and its chips, the season difference). The rows are the rail list's
// own rows (PerformerScoreList / PerformerRow with `allRows`), not a copy.
//
// The open/close control is a native <details>, so it needs no client code and
// works before the page's scripts load. The Three Stars podium and the rail's
// star tiles both end with it.

interface AllPlayerScoresProps {
  /** `buildAllTeamScores`: every ranked player, the three stars first. */
  entries: PlayerScoreEntry[]
  /** `performerKey` → season difference (three-stars.ts `scoreDeltas`). */
  deltas: Record<string, number>
  /** The opponent's short name, for the team chip. */
  opponentLabel: string
  /** Players left out for having no recorded stats. */
  unrankedCount?: number | undefined
  className?: string
}

export function AllPlayerScores({
  entries,
  deltas,
  opponentLabel,
  unrankedCount = 0,
  className = '',
}: AllPlayerScoresProps) {
  if (entries.length === 0) return null
  return (
    <details className={`group/all ${className}`}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 font-condensed text-[12px] font-extrabold uppercase tracking-[0.16em] text-fg-2 transition-colors hover:bg-surface-raised hover:text-accent [&::-webkit-details-marker]:hidden">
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
          className="gs-chevron ml-auto inline-block text-[14px] leading-none group-open/all:rotate-180"
        >
          ⌄
        </span>
      </summary>
      <PerformerScoreList entries={entries} deltas={deltas} opponentLabel={opponentLabel} allRows />
      <UnrankedNote count={unrankedCount} className="border-t border-border-subtle pt-2.5" />
    </details>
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
