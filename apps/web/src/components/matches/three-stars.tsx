import { PlayerCardCompact } from '@/components/cards/player-card-compact'
import { ArchetypePillCompact } from '@/components/ui/archetype-pill'
import { PlayerLink } from '@/components/ui/player-link'
import type { PlayerScoreEntry } from '@/lib/match-recap'
import { RANK_NAME, podiumOrder, type StarView } from '@/lib/three-stars'
import { AllPlayerScores } from './all-player-scores'
import { SeasonDelta } from './performer-row'
import { StarGlyphs, StarScoreBody, StarScoreHead, ourPlayerId } from './star-parts'

// Three Stars — the module at the top of the game sheet's main column, for a
// game with stars, OCR data or not (task 2026-12-06-three-stars-podium). Three parts:
//
//   1. the podium: each star's house player card with this game's numbers, on a
//      step, in the order 2nd · 1st · 3rd;
//   2. one compact panel for each star: the game score with the season
//      difference, and a closed "Score details" drop-down with the stat line
//      and where the score came from (operator, 2026-12-06: "more compact,
//      maybe we can hide some things in drop downs"). The card and the step
//      already say who the star is, so the panel does not say it again;
//   3. "All player scores (N)": a closed drop-down, one table with every ranked
//      player; each row opens to its factor table.
//
// Wide (viewport above 640px): each panel sits under its own podium column, so
// the panels also read 2nd · 1st · 3rd and need no label. Phone (640px and
// below): the podium on top, then the panels in one stack in the order 1st,
// 2nd, 3rd; each panel is then one closed line (stars, name, score) that opens
// to the season difference, the stat line and the bar. The panels are in rank
// order in the DOM; `order` moves them under their columns when wide.
//
// Card size follows the module's own width (container query): 176px cards from
// 600px, 115px cards below, and a 0.88 zoom below 353px so three always
// fit (three 115px cards and two 4px gaps need 353px).
//
// A server component. The score bar, the season line and the rows of the
// drop-down are the rail list's own components (performer-row.tsx,
// performer-score-list.tsx), not copies.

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

interface ThreeStarsProps {
  /** `buildStarViews`: the stars in rank order. Empty: the module is left out. */
  stars: StarView[]
  /** Every ranked player (`buildAllTeamScores`), for the drop-down. */
  allScores: PlayerScoreEntry[]
  /** `performerKey` → season difference (`scoreDeltas`). */
  scoreDeltas: Record<string, number>
  /** `performerKey` → the name the star cards show (`scoreRowNames`). */
  scoreNames: Record<string, string>
  /** The opponent's short name. */
  opponentAbbrev: string
  /** Players left out of the ranking for having no recorded stats. */
  unrankedCount?: number | undefined
}

export function ThreeStars({
  stars,
  allScores,
  scoreDeltas,
  scoreNames,
  opponentAbbrev,
  unrankedCount = 0,
}: ThreeStarsProps) {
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
      <AllPlayerScores
        entries={allScores}
        deltas={scoreDeltas}
        names={scoreNames}
        opponentLabel={opponentAbbrev}
        unrankedCount={unrankedCount}
        className="border-t border-border"
      />
    </section>
  )
}

// ─── Podium ───────────────────────────────────────────────────────────────────

function PodiumColumn({ star }: { star: StarView }) {
  const { rank } = star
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

// ─── Breakdown panel ──────────────────────────────────────────────────────────

function StarPanel({ star, column }: { star: StarView; column: number }) {
  const { rank, performer } = star
  // The accent follows the RANK, not the team (the old star card's rule).
  const frame =
    rank === 1
      ? 'border-accent/50 [background:linear-gradient(180deg,rgba(232,65,49,0.07),var(--color-surface)_40%)]'
      : rank === 2
        ? 'border-border [background:linear-gradient(180deg,rgba(235,235,235,0.04),var(--color-surface)_40%)]'
        : 'border-border bg-surface'

  return (
    <article
      aria-label={`${RANK_NAME[rank]}: ${star.name}, game score ${performer.score.toFixed(2)}, ${performer.statLine}`}
      className={`col-span-full flex min-w-0 flex-col border-t min-[641px]:col-span-1 min-[641px]:self-start min-[641px]:border min-[641px]:border-t-0 ${frame} ${
        PANEL_ORDER[column] ?? ''
      }`}
    >
      {/* Wide only: the score stays open under its step. */}
      <div className="hidden min-[641px]:block">
        <StarScoreHead star={star} showBuild />
      </div>

      {/* A native <details>: no client code, and it works before the scripts load. */}
      <details className="group/sd border-border-subtle min-[641px]:border-t">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 transition-colors hover:bg-surface-raised [&::-webkit-details-marker]:hidden">
          {/* Phone: whose panel this is, and the score. */}
          <span className="flex min-w-0 flex-1 items-center gap-2 min-[641px]:hidden">
            <StarGlyphs rank={rank} className="flex-none" />
            {/* Plain text, not a link: a tap on the line opens the panel. The card
                above links to the player page. */}
            <span className="min-w-0 truncate font-condensed text-[14px] font-extrabold uppercase leading-tight tracking-[0.04em] text-fg-1">
              {star.name}
            </span>
            <span
              className={`ml-auto flex-none font-condensed text-[20px] font-black leading-none tabular-nums ${
                rank === 1 ? 'text-accent' : 'text-fg-1'
              }`}
            >
              {performer.score.toFixed(2)}
            </span>
          </span>
          {/* Wide: the card and the step say whose it is. */}
          <span className="hidden flex-1 font-condensed text-[12px] font-extrabold uppercase tracking-[0.16em] text-fg-3 min-[641px]:inline">
            Score details
          </span>
          <span
            aria-hidden
            className="gs-chevron inline-block flex-none text-[14px] leading-none text-fg-4 group-open/sd:rotate-180"
          >
            ⌄
          </span>
        </summary>
        {/* Phone: the season difference and the build were not on the closed
            line. The score is, so it is not shown again. */}
        <div className="flex items-center gap-3 px-3 pb-1 pt-2.5 min-[641px]:hidden">
          <SeasonDelta vsSeasonAvg={performer.vsSeasonAvg} isBgm={star.isBgm} />
          {performer.archetype !== null ? (
            <span className="ml-auto">
              <ArchetypePillCompact archetype={performer.archetype} />
            </span>
          ) : null}
        </div>
        <StarScoreBody star={star} />
      </details>
    </article>
  )
}
