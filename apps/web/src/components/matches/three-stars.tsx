import { PlayerCardCompact } from '@/components/cards/player-card-compact'
import { ArchetypePillCompact } from '@/components/ui/archetype-pill'
import { PlayerLink } from '@/components/ui/player-link'
import { formatPosition } from '@/lib/format'
import {
  RANK_NAME,
  RANK_STARS,
  podiumOrder,
  statItems,
  type StarRank,
  type StarView,
} from '@/lib/three-stars'
import { MotionReveal } from './motion'
import { BreakdownBar, SeasonDelta } from './performer-row'
import { PositionPill } from './position-pill'

// Three Stars — the module at the top of the game sheet's main column (task
// 2026-12-06-three-stars-podium). Two parts in one grid:
//
//   1. the podium: each star's house player card with this game's numbers, on a
//      step, in the order 2nd · 1st · 3rd;
//   2. one breakdown panel for each star: what the old star card showed (game
//      score, season difference, stat line, where the score came from).
//
// Wide (viewport above 640px): each panel sits under its own podium column, so
// the panels also read 2nd · 1st · 3rd. Phone (640px and below): the podium on
// top, then the panels in one stack in the order 1st, 2nd, 3rd. The panels are
// in rank order in the DOM; `order` moves them under their columns when wide.
//
// Card size follows the module's own width (container query): 176px cards from
// 600px, 115px cards below, and a 0.88 zoom below 353px so three always
// fit (three 115px cards and two 4px gaps need 353px).
//
// A server component. The Top Performers list in the rail is a different
// module and does not change; the score bar and the season line are that
// list's own components (performer-row.tsx), not copies.

/**
 * One grid column for each star. Tailwind needs the class names whole, so each
 * count has its own entry. With one or two stars the wide layout keeps the
 * columns at their three-star width and centres them; a phone uses the full width.
 */
const GRID_COLUMNS: Record<number, string> = {
  1: 'grid-cols-1 min-[641px]:mx-auto min-[641px]:max-w-[21rem]',
  2: 'grid-cols-2 min-[641px]:mx-auto min-[641px]:max-w-[41rem]',
  3: 'grid-cols-3',
}

/** A panel's place under the podium when wide, by its podium column (0-2). */
const PANEL_ORDER = ['min-[641px]:order-1', 'min-[641px]:order-2', 'min-[641px]:order-3']

export function ThreeStars({ stars }: { stars: StarView[] }) {
  if (stars.length === 0) return null
  const columns = podiumOrder(stars)
  return (
    <section
      aria-label="Three stars of the game"
      className="@container border border-border bg-surface"
    >
      <div className="px-3.5 pb-1 pt-3">
        <h2 className="font-condensed text-[12px] font-semibold uppercase tracking-[0.16em] text-fg-4">
          <span aria-hidden className="pr-1 text-fg-5">
            ▰
          </span>
          Three Stars
        </h2>
      </div>
      <div
        className={`grid gap-x-1 pt-3 [background:radial-gradient(60%_300px_at_50%_0%,rgba(232,65,49,0.12),transparent_72%)] min-[641px]:gap-x-3 min-[641px]:px-3.5 min-[641px]:pb-3.5 min-[641px]:pt-5 ${
          GRID_COLUMNS[columns.length] ?? 'grid-cols-3'
        }`}
      >
        {columns.map((star) => (
          <PodiumColumn key={star.rank} star={star} />
        ))}
        {stars.map((star) => (
          <StarPanel key={star.rank} star={star} column={columns.indexOf(star)} />
        ))}
      </div>
    </section>
  )
}

// ─── Shared pieces ────────────────────────────────────────────────────────────

/**
 * Star glyphs. `★` falls out of Barlow to a symbol font that sits small in its
 * box, so it is set larger than the 12px text next to it (as on the rail list).
 */
function StarGlyphs({ rank, className = '' }: { rank: StarRank; className?: string }) {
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

/** Whether the star has a player record on our side (PlayerLink then decides the link). */
function ourPlayerId(star: StarView): number | null {
  return star.isBgm ? star.performer.playerId : null
}

// ─── Podium ───────────────────────────────────────────────────────────────────

function PodiumColumn({ star }: { star: StarView }) {
  const { rank, performer } = star
  const playerId = ourPlayerId(star)
  const cards = (
    <>
      <div className="@max-[353px]:[zoom:0.88] @min-[600px]:hidden">
        <PlayerCardCompact card={star.card} size="small" />
      </div>
      <div className="hidden @min-[600px]:block">
        <PlayerCardCompact card={star.card} size="medium" />
      </div>
    </>
  )
  const step =
    rank === 1
      ? 'border-accent/50 [box-shadow:inset_0_3px_0_var(--color-accent)]'
      : rank === 2
        ? 'border-border [box-shadow:inset_0_3px_0_var(--color-fg-3)]'
        : 'border-border [box-shadow:inset_0_3px_0_var(--color-fg-6)]'
  // The numeral's size is what makes the steps different heights.
  const numeral =
    rank === 1
      ? 'text-[68px] text-accent/80'
      : rank === 2
        ? 'text-[44px] text-fg-4'
        : 'text-[26px] text-fg-5'

  return (
    <div className="flex min-w-0 flex-col items-center self-end">
      <StarGlyphs rank={rank} />
      <span className="sr-only">{RANK_NAME[rank]}</span>
      <div className="mt-2">
        {/* A team member's card links to the player page (PlayerLink decides);
            a guest's card and an opponent's card are not links. */}
        {playerId !== null ? (
          <PlayerLink
            playerId={playerId}
            className="pcc-link"
            title={`${star.name} — player page`}
            fallback={cards}
          >
            {cards}
          </PlayerLink>
        ) : (
          cards
        )}
      </div>
      <div
        className={`mt-2.5 flex w-full flex-col items-center gap-1.5 border-t bg-charcoal px-1 pt-3 min-[641px]:border-x ${step}`}
      >
        {/* Phone only: when wide, the panel under this step shows the score large. */}
        <span
          className={`font-condensed text-[22px] font-black leading-none tabular-nums min-[641px]:hidden ${
            rank === 1 ? 'text-accent [text-shadow:0_0_12px_rgba(232,65,49,0.28)]' : 'text-fg-1'
          }`}
        >
          <span className="sr-only">Game score </span>
          {performer.score.toFixed(2)}
        </span>
        <span
          aria-hidden
          className={`font-condensed font-black leading-[0.9] tabular-nums ${numeral}`}
        >
          {rank}
        </span>
      </div>
    </div>
  )
}

// ─── Breakdown panel (the old star card's detail) ─────────────────────────────

function StarPanel({ star, column }: { star: StarView; column: number }) {
  const { rank, performer } = star
  // The accent follows the RANK, not the team (the old star card's rule).
  const frame =
    rank === 1
      ? 'border-accent/50 [background:linear-gradient(180deg,rgba(232,65,49,0.07),var(--color-surface)_40%)]'
      : rank === 2
        ? 'border-border [background:linear-gradient(180deg,rgba(235,235,235,0.04),var(--color-surface)_40%)]'
        : 'border-border bg-surface'
  const posLabel = performer.position
    ? formatPosition(performer.position)
    : performer.isGoalie
      ? 'G'
      : null

  return (
    <article
      aria-label={`${RANK_NAME[rank]}: ${star.name}, game score ${performer.score.toFixed(2)}, ${performer.statLine}`}
      className={`col-span-full flex min-w-0 flex-col border-t min-[641px]:col-span-1 min-[641px]:border min-[641px]:border-t-0 ${frame} ${
        PANEL_ORDER[column] ?? ''
      }`}
    >
      {/* Its own reveal: on a phone the panels are a stack under the podium, so
          each score bar grows when its panel comes into view. */}
      <MotionReveal className="flex flex-1 flex-col">
        {/* Rank label and stars */}
        <div className="flex items-center gap-2 border-b border-border-subtle px-3 pb-2 pt-2.5">
          <span
            className={`font-condensed text-[12px] font-black uppercase tracking-[0.2em] ${
              rank === 1 ? 'text-accent' : rank === 2 ? 'text-fg-2' : 'text-fg-4'
            }`}
          >
            {RANK_NAME[rank]}
          </span>
          <StarGlyphs rank={rank} className="ml-auto flex-none" />
        </div>

        {/* Name (the same name as on the card) and this game's number */}
        <div className="flex items-baseline gap-2 px-3 pt-3">
          <StarName star={star} />
          {performer.jerseyNumber !== null ? (
            <span className="ml-auto flex-none font-condensed text-[15px] font-black leading-none tabular-nums text-fg-3">
              <span aria-hidden className="pr-px text-[12px] font-bold text-fg-5">
                #
              </span>
              <span className="sr-only">Number </span>
              {performer.jerseyNumber}
            </span>
          ) : null}
        </div>

        {/* Team, position, and the build used in this game (loadout only) */}
        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3 pt-2">
          <span
            className={`flex-none border px-[7px] py-0.5 font-condensed text-[12px] font-extrabold uppercase leading-none tracking-[0.16em] ${
              star.isBgm
                ? 'border-accent/50 bg-accent/10 text-accent'
                : '[background:var(--opp-soft)] [border-color:var(--opp-line)] [color:var(--opp)]'
            }`}
          >
            {star.teamLabel}
          </span>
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
        </div>

        {/* Game score and the season difference */}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border-subtle px-3 pb-3 pt-2.5">
          <span
            className={`font-condensed text-[56px] font-black leading-none tracking-tight tabular-nums ${
              rank === 1 ? 'text-accent [text-shadow:0_0_14px_rgba(232,65,49,0.22)]' : 'text-fg-1'
            }`}
          >
            {performer.score.toFixed(2)}
          </span>
          <div className="flex flex-col gap-0.5 pb-1.5">
            <span className="font-condensed text-[12px] font-extrabold uppercase tracking-[0.2em] text-fg-5">
              Game score
            </span>
            <SeasonDelta vsSeasonAvg={performer.vsSeasonAvg} isBgm={star.isBgm} />
          </div>
        </div>

        {/* Stat line */}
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

        {/* Where the score came from: the rail list's own bar and chips */}
        <div className="mt-auto border-t border-border-subtle bg-background/40 px-3 pb-3 pt-2.5">
          <BreakdownBar breakdown={performer.breakdown} score={performer.score} />
        </div>
      </MotionReveal>
    </article>
  )
}

/**
 * The star's name: the same text as on its card. A team member links to the
 * player page (PlayerLink decides); a guest and an opponent are plain text.
 * The tooltip gives the full gamertag when the name is not the gamertag.
 */
function StarName({ star }: { star: StarView }) {
  const className =
    'min-w-0 truncate font-condensed text-[17px] font-black uppercase leading-tight tracking-[0.04em] text-fg-1'
  const playerId = ourPlayerId(star)
  const gamertag = star.performer.gamertag
  const title = star.name === gamertag ? undefined : gamertag
  if (playerId !== null) {
    return (
      <PlayerLink
        playerId={playerId}
        className={`${className} underline-offset-4 transition-colors hover:text-accent-readable hover:underline`}
        guestClassName={className}
        {...(title === undefined ? {} : { title })}
      >
        {star.name}
      </PlayerLink>
    )
  }
  return (
    <span className={className} title={title}>
      {star.name}
    </span>
  )
}
