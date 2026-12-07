import { ArchetypePillCompact } from '@/components/ui/archetype-pill'
import { RANK_STARS, statItems, type StarRank, type StarView } from '@/lib/three-stars'
import { BreakdownBar, SeasonDelta } from './performer-row'

// Pieces of the Three Stars podium (three-stars.tsx). Server components. The
// score bar and the season line are the rail list's own components
// (performer-row.tsx), not copies.

/**
 * Star glyphs. `★` falls out of Barlow to a symbol font that sits small in its
 * box, so it is set larger than the 12px text next to it (as on the rail list).
 */
export function StarGlyphs({ rank, className = '' }: { rank: StarRank; className?: string }) {
  const tone =
    rank === 1
      ? 'text-accent [text-shadow:0_0_8px_rgba(232,65,49,0.5)]'
      : rank === 2
        ? 'text-fg-1'
        : 'text-fg-3'
  return (
    <span
      aria-hidden
      className={`font-condensed text-[15px] leading-none tracking-[-1px] ${tone} ${className}`}
    >
      {RANK_STARS[rank]}
    </span>
  )
}

/** The star's player id when he is on our side (PlayerLink then decides the link). */
export function ourPlayerId(star: StarView): number | null {
  return star.isBgm ? star.performer.playerId : null
}

/**
 * The large game score and the season difference. `showBuild` adds the build
 * used in this game (loadout only), for a caller that does not show it in
 * another place.
 */
export function StarScoreHead({
  star,
  showBuild = false,
}: {
  star: StarView
  showBuild?: boolean
}) {
  const { rank, performer } = star
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 py-2">
      <span
        className={`font-condensed text-[34px] font-black leading-none tracking-tight tabular-nums ${
          rank === 1 ? 'text-accent [text-shadow:0_0_14px_rgba(232,65,49,0.22)]' : 'text-fg-1'
        }`}
      >
        {performer.score.toFixed(2)}
      </span>
      <div className="flex flex-col gap-0.5 pb-1">
        <span className="font-condensed text-[12px] font-extrabold uppercase tracking-[0.2em] text-fg-5">
          Game score
        </span>
        <SeasonDelta vsSeasonAvg={performer.vsSeasonAvg} isBgm={star.isBgm} />
      </div>
      {showBuild && performer.archetype !== null ? (
        <span className="ml-auto self-center">
          <ArchetypePillCompact archetype={performer.archetype} />
        </span>
      ) : null}
    </div>
  )
}

/** The stat line, then where the score came from (the rail list's own bar and chips). */
export function StarScoreBody({ star }: { star: StarView }) {
  const { performer } = star
  return (
    <>
      <dl className="flex flex-wrap gap-x-3.5 gap-y-1.5 px-3 pb-3.5 pt-1">
        {statItems(performer).map((item) => (
          <div key={item.label} className="flex flex-col gap-[3px]">
            <dt className="font-condensed text-[12px] font-bold uppercase leading-none tracking-[0.14em] text-fg-5">
              {item.label}
            </dt>
            <dd
              className={`font-condensed text-[15px] font-extrabold leading-none tabular-nums ${
                item.tone === 'pos'
                  ? 'text-win'
                  : item.tone === 'neg'
                    ? 'text-loss'
                    : item.dim
                      ? 'text-fg-3'
                      : 'text-fg-1'
              }`}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto border-t border-border-subtle bg-background/40 px-3 pb-3 pt-2.5">
        <BreakdownBar breakdown={performer.breakdown} score={performer.score} />
      </div>
    </>
  )
}
