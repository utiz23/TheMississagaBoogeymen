import { ArchetypePillCompact } from '@/components/ui/archetype-pill'
import { formatPosition } from '@/lib/format'
import type { PlayerScoreEntry } from '@/lib/match-recap'
import { RANK_NAME, type StarView } from '@/lib/three-stars'
import { AllPlayerScores } from './all-player-scores'
import { MotionReveal } from './motion'
import { PositionPill } from './position-pill'
import { StarGlyphs, StarName, StarScoreDetail, TeamChip } from './star-parts'

// Top Performers with star tiles — the rail module for a game WITH OCR data
// (operator, 2026-12-06). Such a game has no Three Stars podium: the main
// column is for the loadouts and the event timeline. So the stars are here,
// one tile each, and every tile always shows all of it: rank and stars, name,
// number, team, position, the build used in this game, the large game score
// with the season difference, the stat line, and where the score came from.
// Under the tiles: "All player scores (N)", the same drop-down as the podium's.
//
// The tiles stack in the 1/4-width rail and on a phone. Where the rail is the
// full page width (between the phone and the `lg` grid), three tiles fit side
// by side: the module's own width decides (container query), not the viewport.
//
// A server component. Starting point: mock option D (b2b5592a).

interface StarTilesProps {
  /** `buildStarViews`: the stars in rank order. Empty: the module is left out. */
  stars: StarView[]
  /** Every ranked player (`buildAllTeamScores`), for the drop-down. */
  allScores: PlayerScoreEntry[]
  /** `performerKey` → season difference (`scoreDeltas`). */
  scoreDeltas: Record<string, number>
  /** The opponent's short name. */
  opponentAbbrev: string
  /** Players left out of the ranking for having no recorded stats. */
  unrankedCount?: number | undefined
}

/** Tailwind needs the class names whole, so each count has its own entry. */
const WIDE_COLUMNS: Record<number, string> = {
  1: '',
  2: '@min-[640px]:grid-cols-2',
  3: '@min-[640px]:grid-cols-3',
}

export function StarTiles({
  stars,
  allScores,
  scoreDeltas,
  opponentAbbrev,
  unrankedCount = 0,
}: StarTilesProps) {
  if (stars.length === 0) return null
  return (
    <section aria-label="Top performers" className="@container border border-border bg-surface">
      {/* In the 1/4-width rail the two labels do not fit on one line: the
          second then goes below the first, each still on one line. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 px-3.5 pb-2.5 pt-3">
        <h2 className="whitespace-nowrap font-condensed text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-4">
          <span aria-hidden className="pr-1 text-fg-5">
            ▰
          </span>
          Top Performers
        </h2>
        <span className="whitespace-nowrap font-condensed text-[12px] font-extrabold uppercase tracking-[0.16em] text-accent">
          Three Stars
        </span>
      </div>
      <div className={`grid ${WIDE_COLUMNS[stars.length] ?? ''}`}>
        {stars.map((star) => (
          <StarTile key={star.rank} star={star} />
        ))}
      </div>
      <AllPlayerScores
        entries={allScores}
        deltas={scoreDeltas}
        opponentLabel={opponentAbbrev}
        unrankedCount={unrankedCount}
        className="border-t border-border"
      />
    </section>
  )
}

function StarTile({ star }: { star: StarView }) {
  const { rank, performer } = star
  // The accent follows the RANK, not the team.
  const tint =
    rank === 1
      ? 'bg-accent/[0.06] [box-shadow:inset_2px_0_0_var(--color-accent)]'
      : rank === 2
        ? 'bg-accent/[0.03]'
        : 'bg-accent/[0.015]'
  const posLabel = performer.position
    ? formatPosition(performer.position)
    : performer.isGoalie
      ? 'G'
      : null

  return (
    <article
      aria-label={`${RANK_NAME[rank]}: ${star.name}, game score ${performer.score.toFixed(2)}, ${performer.statLine}`}
      className={`flex min-w-0 flex-col border-t border-border-subtle @min-[640px]:border-l @min-[640px]:first:border-l-0 ${tint}`}
    >
      {/* Its own reveal: the tiles are a tall stack, so each score bar grows
          when its tile comes into view. */}
      <MotionReveal className="flex flex-1 flex-col">
        {/* Rank and stars */}
        <div className="flex items-center gap-2 px-3 pt-3">
          <span
            className={`truncate font-condensed text-[12px] font-black uppercase tracking-[0.18em] ${
              rank === 1 ? 'text-accent' : rank === 2 ? 'text-fg-2' : 'text-fg-4'
            }`}
          >
            {RANK_NAME[rank]}
          </span>
          <StarGlyphs rank={rank} className="ml-auto flex-none" />
        </div>

        {/* Number, name, then team, position and the build used in this game */}
        <div className="grid grid-cols-[42px_minmax(0,1fr)] items-start gap-x-2.5 px-3 pt-2.5">
          <div
            className={`flex h-[46px] flex-col items-center justify-center border bg-charcoal leading-none ${
              rank === 1 ? 'border-accent/50' : 'border-border'
            }`}
          >
            <span
              aria-hidden
              className="font-condensed text-[12px] font-bold leading-none text-fg-5"
            >
              #
            </span>
            <span
              className={`font-condensed text-[22px] font-black leading-none tabular-nums ${
                rank === 1 ? 'text-accent' : 'text-fg-1'
              }`}
            >
              <span className="sr-only">Number </span>
              {performer.jerseyNumber ?? '—'}
            </span>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <StarName
              star={star}
              className="font-condensed text-[15px] font-black uppercase leading-tight tracking-[0.02em] text-fg-1"
            />
            <span className="flex flex-wrap items-center gap-1.5">
              <TeamChip isBgm={star.isBgm} label={star.teamLabel} />
              {posLabel !== null ? (
                <PositionPill
                  label={posLabel}
                  position={performer.position}
                  isGoalie={performer.isGoalie}
                  tone="muted"
                />
              ) : null}
              {performer.archetype !== null ? (
                <ArchetypePillCompact archetype={performer.archetype} />
              ) : null}
            </span>
          </div>
        </div>

        <StarScoreDetail star={star} size="tile" />
      </MotionReveal>
    </article>
  )
}
