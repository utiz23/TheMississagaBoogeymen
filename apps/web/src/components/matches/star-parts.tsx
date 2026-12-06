import { ArchetypePillCompact } from '@/components/ui/archetype-pill'
import { PlayerLink } from '@/components/ui/player-link'
import { RANK_STARS, statItems, type StarRank, type StarView } from '@/lib/three-stars'
import { BreakdownBar, SeasonDelta } from './performer-row'

// Pieces that the two star modules share: the Three Stars podium in the main
// column (three-stars.tsx) and the star tiles in the rail (star-tiles.tsx).
// Server components. The score bar and the season line are the rail list's own
// components (performer-row.tsx), not copies.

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
 * The star's name (`star.name`, the same text in every place). A team member
 * links to the player page (PlayerLink decides); a guest and an opponent are
 * plain text. The tooltip gives the full gamertag when the name is not the
 * gamertag. `className` sets the type; the name is always one line, cut with "…".
 */
export function StarName({ star, className }: { star: StarView; className: string }) {
  const base = `min-w-0 truncate ${className}`
  const playerId = ourPlayerId(star)
  const gamertag = star.performer.gamertag
  const title = star.name === gamertag ? undefined : gamertag
  if (playerId !== null) {
    return (
      <PlayerLink
        playerId={playerId}
        className={`${base} underline-offset-4 transition-colors hover:text-accent-readable hover:underline`}
        guestClassName={base}
        {...(title === undefined ? {} : { title })}
      >
        {star.name}
      </PlayerLink>
    )
  }
  return (
    <span className={base} title={title}>
      {star.name}
    </span>
  )
}

/** BGM in the accent, the opponent in its own colour (the page-root `--opp*`). */
export function TeamChip({ isBgm, label }: { isBgm: boolean; label: string }) {
  return (
    <span
      className={`flex-none border px-[7px] py-0.5 font-condensed text-[12px] font-extrabold uppercase leading-none tracking-[0.16em] ${
        isBgm
          ? 'border-accent/50 bg-accent/10 text-accent'
          : '[background:var(--opp-soft)] [border-color:var(--opp-line)] [color:var(--opp)]'
      }`}
    >
      {label}
    </span>
  )
}

/**
 * What the old star card showed under its name: the large game score with the
 * season difference (`StarScoreHead`), the stat line and where the score came
 * from (`StarScoreBody`). The rail tiles show both; the podium panels fold the
 * body into a drop-down. The accent follows the RANK, not the team.
 */
export function StarScoreDetail({
  star,
  size,
  showBuild = false,
}: {
  star: StarView
  /** `panel`: 56px score. `tile`: 44px score (rail tile). */
  size: 'panel' | 'tile'
  showBuild?: boolean
}) {
  return (
    <>
      <StarScoreHead star={star} size={size} showBuild={showBuild} />
      <StarScoreBody star={star} />
    </>
  )
}

/**
 * The large game score and the season difference. `showBuild` adds the build
 * used in this game (loadout only), for a caller that does not show it in
 * another place.
 */
export function StarScoreHead({
  star,
  size,
  showBuild = false,
}: {
  star: StarView
  /** `panel`: 56px score. `tile`: 44px score. `compact`: 34px score. */
  size: 'panel' | 'tile' | 'compact'
  showBuild?: boolean
}) {
  const { rank, performer } = star
  const scoreSize =
    size === 'panel' ? 'text-[56px]' : size === 'tile' ? 'text-[44px]' : 'text-[34px]'
  return (
    <div
      className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-3 ${
        size === 'compact' ? 'pb-2 pt-2' : 'pb-3 pt-2.5'
      }`}
    >
      <span
        className={`font-condensed font-black leading-none tracking-tight tabular-nums ${scoreSize} ${
          rank === 1 ? 'text-accent [text-shadow:0_0_14px_rgba(232,65,49,0.22)]' : 'text-fg-1'
        }`}
      >
        {performer.score.toFixed(2)}
      </span>
      <div className={`flex flex-col gap-0.5 ${size === 'panel' ? 'pb-1.5' : 'pb-1'}`}>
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
