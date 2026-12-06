import type { Metadata } from 'next'
import { MemberLinks } from '@/components/ui/member-links'
import type { CSSProperties } from 'react'
import { notFound } from 'next/navigation'
import {
  getMatchById,
  getPlayerMatchStats,
  getOpponentPlayerMatchStats,
  getOpponentClub,
  getMatchSeasonNumber,
  getMatchSeriesContext,
  getAdjacentMatches,
  getMatchPeriodSummaries,
  getMatchEvents,
  getMatchActionTrackerProvenance,
  getMatchLineups,
  getMatchLineupProvenance,
  getSeasonPlayerMatchStats,
  getClubFinalsBadge,
  getClubFinalsOverview,
  listAllGameTitles,
  panelViewFromGame,
} from '@eanhl/db/queries'
import type { Match } from '@eanhl/db'
import { HeroCard } from '@/components/matches/hero-card'
import { GameTopBar } from '@/components/matches/game-top-bar'
import {
  GameSheetModeProvider,
  GameSheetModeTabs,
  GameSheetPanel,
  type GameSheetMode,
} from '@/components/matches/game-sheet-mode'
import { TopPerformers } from '@/components/matches/top-performers'
import { ThreeStars } from '@/components/matches/three-stars'
import { StarTiles } from '@/components/matches/star-tiles'
import { DtwGauge } from '@/components/matches/dtw-gauge'
import { TeamStats } from '@/components/matches/team-stats'
import { ContextFooter } from '@/components/matches/context-footer'
import { BoxScore } from '@/components/matches/box-score'
import { EventTimeline } from '@/components/matches/event-timeline'
import { ActionTracker } from '@/components/matches/action-tracker'
import { LineupModule } from '@/components/matches/lineup/lineup-module'
import { LineupModuleFooter } from '@/components/matches/lineup/lineup-footer'
import { SeriesPanel } from '@/components/club-finals/series-panel'
import { Panel } from '@/components/ui/panel'
import {
  buildAllTeamScores,
  applyLoadoutOverrides,
  buildBoxScore,
  lineupsForMatch,
  buildPossessionEdge,
  starsForMatch,
  computeSeasonAvgs,
  attachSeasonAvgs,
  wentToOvertime,
} from '@/lib/match-recap'
import { ladderFor } from '@/lib/lineup-shape'
import {
  NO_STAR_CARD_DATA,
  buildStarViews,
  hasOcrData,
  scoreDeltas,
  starsPlacement,
} from '@/lib/three-stars'
import { loadStarCardData } from '@/lib/three-stars-load'
import { resolveOpponentColors } from '@/lib/opponent-colors'
import { abbreviateTeamName } from '@/lib/format'
import {
  clubFinalsContextLine,
  clubFinalsShortLabel,
  finalsRoundGamesUpTo,
  seriesPanelView,
} from '@/lib/club-finals-view'
import { showOcrDiagnostics } from '@/lib/ocr-diagnostics'
import { buildGameDetail, inlineJson } from '@/lib/game-data'

// Match data never changes once written — cache indefinitely
export const revalidate = false

interface Props {
  params: Promise<{ id: string }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: idStr } = await params
  const id = parseInt(idStr, 10)
  if (isNaN(id)) return { title: 'Game Not Found — Club Stats' }
  try {
    const match = await getMatchById(id)
    if (!match) return { title: 'Game Not Found — Club Stats' }
    return {
      title: `vs ${match.opponentName} — Club Stats`,
      // The same game as JSON, for scripts (see app/api/v1).
      alternates: { types: { 'application/json': `/api/v1/games/${match.id.toString()}` } },
    }
  } catch {
    return { title: 'Game — Club Stats' }
  }
}

export default async function GameDetailPage({ params, searchParams }: Props) {
  const { id: idStr } = await params
  const queryParams = searchParams ? await searchParams : {}
  const id = parseInt(idStr, 10)
  if (isNaN(id)) notFound()

  let match: Match | null = null
  try {
    match = await getMatchById(id)
  } catch {
    return <ErrorState message="Unable to load match data right now." />
  }
  if (!match) notFound()

  // Capture into a const so TS narrowing carries through the closures below.
  const m = match
  // Fetch all secondary data in parallel; each can fail independently and the
  // section that needs it will simply hide. The hero + main page still render.
  const [
    playerStats,
    opponentPlayerStats,
    opponentClub,
    seasonNumber,
    seriesContext,
    adjacent,
    periodSummaries,
    matchEventRows,
    actionTrackerProvenance,
    lineups,
    lineupProvenance,
    clubFinals,
    gameTitles,
  ] = await Promise.all([
    safe(() => getPlayerMatchStats(m.id), []),
    safe(() => getOpponentPlayerMatchStats(m.id), []),
    safe(() => getOpponentClub(m.opponentClubId), null),
    safe(() => getMatchSeasonNumber(m.gameTitleId, m.playedAt), null),
    safe(() => getMatchSeriesContext(m.gameTitleId, m.opponentClubId, m.playedAt), null),
    safe(() => getAdjacentMatches(m.gameTitleId, m.playedAt), {
      previous: null,
      next: null,
    }),
    safe(() => getMatchPeriodSummaries(m.id), []),
    safe(() => getMatchEvents(m.id), []),
    safe(() => getMatchActionTrackerProvenance(m.id), { extractedAt: null, sources: [] }),
    safe(() => getMatchLineups(m.id), { bgm: [], opponent: [] }),
    safe(() => getMatchLineupProvenance(m.id), {
      capturedAt: null,
      sources: [],
      confidence: { canonical: 0, tiered: 0, attribute: 0 },
    }),
    // Club Finals round and game (CF1); null for any other game, and when 0083 is not applied.
    safe(() => getClubFinalsBadge(m.id), null),
    safe(() => listAllGameTitles(), []),
  ])

  // Club Finals series panel, footer line (CF3): the round's stored games, up to this one. When
  // the overview is missing the banner (from the badge) stays and these two are left out.
  const finalsOverview =
    clubFinals === null ? null : await safe(() => getClubFinalsOverview(m.gameTitleId), null)
  const finalsGame =
    clubFinals === null || finalsOverview === null
      ? null
      : (finalsOverview.attempts
          .find((a) => a.attempt === clubFinals.attempt)
          ?.gameRows.find((g) => g.matchId === m.id) ?? null)
  const seriesView =
    clubFinals === null || finalsOverview === null
      ? null
      : seriesPanelView(
          finalsRoundGamesUpTo(finalsOverview.attempts, clubFinals.attempt, clubFinals.round, m.id),
          m.id,
        )
  const finalsContext =
    clubFinals === null
      ? null
      : clubFinalsContextLine(
          clubFinals,
          finalsGame === null ? null : panelViewFromGame(finalsGame),
        )

  const opponentCrestAssetId = opponentClub?.crestAssetId ?? null
  const opponentCrestUseBaseAsset = opponentClub?.useBaseAsset ?? null

  // Opponent colour — resolved once server-side through the clash ladder
  // (BGM red is reserved; a raw brand hex never reaches a surface). Published
  // as the `--opp*` custom properties on the page root; see globals.css.
  // The two candidates feed the ladder's two brand rungs rather than being
  // collapsed with `??`: the jersey worn in THIS match is HOME, and the club's
  // stored brand accent is the AWAY fallback when that jersey fails a zone.
  const opponentColors = resolveOpponentColors({
    abbrev: abbreviateTeamName(m.opponentName),
    brandHex: m.oppColorHex ?? null,
    secondaryHex: opponentClub?.primaryColor ?? null,
  })
  const opponentColorVars = {
    '--opp': opponentColors.base,
    '--opp-2': opponentColors.strong,
    '--opp-line': opponentColors.line,
    '--opp-soft': opponentColors.soft,
    // Ink for anything drawn ON TOP of an `--opp` fill (the solid marker's
    // letter). The ladder guarantees `--opp` is LIGHT enough to read on the
    // dark rink, which is exactly what makes a hardcoded white glyph fail on
    // it — so the glyph colour has to follow the fill, not be assumed.
    '--opp-fg': opponentColors.fg,
  } as CSSProperties

  // The three stars, ranked once here: the rail list, the Three Stars module
  // and its card reads all use this one result.
  const starPerformers = starsForMatch(match, playerStats, opponentPlayerStats, lineups)

  // Season-to-date player history for the "vs season avg" delta on the
  // Three Stars cards. BGM-only — opponents have no profile / history.
  // In the same round trip: the card data for the stars (who is a team member,
  // roster rows, card progress): the podium's cards, and the one name each star
  // shows on the podium and on the rail tiles. A DNF game has no stars, so it
  // reads nothing. The card look is the one at render time and this page is
  // `revalidate = false`, so a cached page keeps it; see loadStarCardData.
  const bgmPlayerIds = playerStats.map((p) => p.playerId)
  const starCardTitle = {
    id: m.gameTitleId,
    releaseOrder: gameTitles.find((t) => t.id === m.gameTitleId)?.releaseOrder ?? null,
  }
  const [seasonRows, starCardData] = await Promise.all([
    safe(() => getSeasonPlayerMatchStats(m.gameTitleId, m.playedAt, bgmPlayerIds), []),
    m.result === 'DNF'
      ? NO_STAR_CARD_DATA
      : safe(() => loadStarCardData(starCardTitle, starPerformers), NO_STAR_CARD_DATA),
  ])
  const seasonAvgs = computeSeasonAvgs(seasonRows)

  // ── View-model derivations ──────────────────────────────────────────────────
  // Three Stars sources position / jersey # from the pre-game loadout OCR
  // first, falling back to EA position + the profile number. The archetype is
  // the loadout build only — never the profile archetype.
  const playerStatsForStars = applyLoadoutOverrides(playerStats, lineups.bgm)
  const opponentStatsForStars = applyLoadoutOverrides(opponentPlayerStats, lineups.opponent)

  // Lineup & Loadouts source: use the OCR loadout snapshots when present;
  // otherwise fall back to the box score so we still show who dressed and
  // where (jersey # for BGM, no build), rendered in the lean variant.
  //
  // The ladder is mode-dependent (6s: C/LW/RW/LD/RD/G · 3s: C/W/D/G). On 3s the
  // OCR rows are additionally re-keyed onto it by player identity, because the
  // pre-game lobby parser's fixed six-row geometry mislabels a three-row lobby
  // and leaks opponent players into the bottom BGM slots. See `lineup-shape.ts`.
  const ladder = ladderFor(m.gameMode)
  const lineupResult = lineupsForMatch(m, playerStats, opponentPlayerStats, lineups)
  const hasOcrLineups = lineupResult.variant === 'ocr'
  const lineupVariant = lineupResult.variant
  const lineupData = { bgm: lineupResult.bgm, opponent: lineupResult.opponent }

  const topPerformers = attachSeasonAvgs(starPerformers, seasonAvgs)
  const opponentAbbrev = abbreviateTeamName(m.opponentName)
  // The stars as the page shows them: empty for a DNF game or a game with no ranked player.
  const starViews = buildStarViews(match, topPerformers, opponentAbbrev, starCardData)
  const allTeamScores = buildAllTeamScores(match, playerStatsForStars, opponentStatsForStars)
  const unrankedCount =
    playerStatsForStars.length + opponentStatsForStars.length - allTeamScores.length
  // Season difference for every ranked player (the "All player scores" rows).
  const allScoreDeltas = scoreDeltas(allTeamScores, seasonAvgs)
  // Where the stars go (operator, 2026-12-06). A game with no OCR data: the
  // podium in the main column and no Top Performers module in the rail. A game
  // with OCR data (loadout lineups or timeline events): no podium, because the
  // loadouts and the timeline need the main column; the rail's Top Performers
  // module shows the stars as tiles. A DNF game has no stars: the plain ranked
  // list stays in the rail.
  const starsAt = starsPlacement({
    hasOcr: hasOcrData({ lineupVariant, eventCount: matchEventRows.length }),
    starCount: starViews.length,
    rankedCount: allTeamScores.length,
  })
  const possessionEdge = buildPossessionEdge(match)
  const boxScore = buildBoxScore(match, playerStats, opponentPlayerStats, periodSummaries)
  // Machine-readable copy of the game for scripts: the /api/v1/games/<id> object.
  const gameData = buildGameDetail(
    match,
    gameTitles.find((t) => t.id === match.gameTitleId)?.slug ?? '',
    clubFinals !== null,
    playerStats,
    opponentPlayerStats,
  )

  // OT is derived — no schema column. OCR period rows past regulation cover
  // reviewed matches; player TOI beyond 3600s covers the EA-only path.
  const overtime = wentToOvertime(
    match,
    periodSummaries,
    [...playerStats, ...opponentPlayerStats].map((p) => p.toiSeconds),
  )

  const heroMeta = {
    seasonNumber,
    meetingNumber: seriesContext?.meetingNumber ?? null,
    series: seriesContext?.series ?? null,
  }
  const listQuery = gamesListQuery(queryParams)
  const gamesHref = `/games${listQuery ? `?${listQuery}` : ''}`

  // LOADOUTS | STATS mode — seeded from the optional ?view= deep link; the
  // client control mirrors changes back via history.replaceState.
  // OCR provenance/confidence footers are operator diagnostics — admins only,
  // which today means nobody (no accounts exist yet).
  const showDiagnostics = await showOcrDiagnostics()

  // No OCR loadouts => LOADOUTS has nothing to show, so the page opens on
  // STATS and the tab is disabled (the ?view= deep link can't override that).
  const initialMode: GameSheetMode = !hasOcrLineups
    ? 'stats'
    : queryParams.view === 'stats'
      ? 'stats'
      : 'loadouts'

  // `game-sheet` scopes the page's a11y rules (focus ring) — see globals.css.
  return (
    <MemberLinks>
      <div className="game-sheet space-y-4" style={opponentColorVars}>
        <script
          type="application/json"
          id="game-data"
          dangerouslySetInnerHTML={{ __html: inlineJson(gameData) }}
        />
        {/* 1. Top bar */}
        <GameTopBar
          gamesHref={gamesHref}
          adjacent={adjacent}
          listQuery={listQuery}
          seasonNumber={seasonNumber}
          finalsChip={clubFinals === null ? null : clubFinalsShortLabel(clubFinals)}
        />

        {/* 2. Scoreboard hero */}
        <HeroCard
          match={match}
          opponentCrestAssetId={opponentCrestAssetId}
          opponentCrestUseBaseAsset={opponentCrestUseBaseAsset}
          overtime={overtime}
          clubFinals={clubFinals}
          meta={heroMeta}
        />

        {/* 2b. Club Finals series: the round's boxes with this game marked (CF3) */}
        {clubFinals !== null && seriesView !== null ? (
          <SeriesPanel
            view={seriesView}
            round={clubFinals.round}
            isFinal={clubFinals.isFinal}
            gameInRound={clubFinals.gameInRound}
            badge={clubFinals}
            listQuery={listQuery}
          />
        ) : null}

        <GameSheetModeProvider initialMode={initialMode} loadoutsAvailable={hasOcrLineups}>
          {/* 3. LOADOUTS | STATS sub-nav — client mode context; the lineup
              module consumes it from Phase 4. */}
          <GameSheetModeTabs />

          {/* 4. Main grid — main column (3/4) + rail (1/4); the rail stacks after
              the main column below lg. */}
          <div className="grid items-start gap-4 lg:grid-cols-4">
            <GameSheetPanel className="min-w-0 space-y-4 lg:col-span-3">
              {/* Three Stars — the card podium with one breakdown panel for
              each star, then the "All player scores" drop-down. Only for a game
              with no OCR data (see `starsAt`). The same in both modes. */}
              {starsAt === 'podium' ? (
                <ThreeStars
                  stars={starViews}
                  allScores={allTeamScores}
                  scoreDeltas={allScoreDeltas}
                  opponentAbbrev={opponentAbbrev}
                  unrankedCount={unrankedCount}
                />
              ) : null}

              {/* Lineup · Scouting — one roster at a time (BGM|OPP switch), rows
              trail X-Factors or stat columns per the LOADOUTS|STATS mode. Rich
              when OCR snapshots exist; lean box-score fallback otherwise. */}
              <LineupModule
                lineups={lineupData}
                variant={lineupVariant}
                ladder={ladder}
                bgmStats={playerStats}
                oppStats={opponentPlayerStats}
                opponentName={match.opponentName}
                opponentAbbrev={abbreviateTeamName(match.opponentName)}
                opponentCrestAssetId={opponentCrestAssetId}
                opponentCrestUseBaseAsset={opponentCrestUseBaseAsset}
              >
                {showDiagnostics ? (
                  <LineupModuleFooter
                    lineups={lineupData}
                    variant={lineupVariant}
                    provenance={lineupProvenance}
                  />
                ) : null}
              </LineupModule>

              {/* OCR-derived event timeline — story-mode scoresheet with running
              score, lead-change banners, and GWG highlight. The real score is
              passed in so a partial event set can never present itself as the
              final. */}
              <EventTimeline
                events={matchEventRows}
                opponentLabel={match.opponentName}
                scoreFor={match.scoreFor}
                scoreAgainst={match.scoreAgainst}
              />
            </GameSheetPanel>

            {/* `data-gs-rail` is the height-sync anchor: the event timeline
              measures this column's bottom edge and sizes itself to land on
              it, so the two columns end flush. Renaming it silently turns the
              sync off (the timeline then just runs to its natural height). */}
            <div data-gs-rail className="min-w-0 space-y-4">
              {/* Top Performers. A game with OCR data: the stars as tiles, then
                the "All player scores" drop-down. A DNF game: the plain ranked
                list. A game with the podium in the main column: nothing here. */}
              {starsAt === 'rail-tiles' ? (
                <StarTiles
                  stars={starViews}
                  allScores={allTeamScores}
                  scoreDeltas={allScoreDeltas}
                  opponentAbbrev={opponentAbbrev}
                  unrankedCount={unrankedCount}
                />
              ) : null}
              {starsAt === 'rail-list' ? (
                <TopPerformers
                  performers={topPerformers}
                  allTeamScores={allTeamScores}
                  opponentLabel={match.opponentName}
                  unrankedCount={unrankedCount}
                />
              ) : null}

              {/* Deserve-to-win — arc gauge over the weighted possession model;
                self-collapses when the match has no shots. */}
              {possessionEdge !== null ? (
                <DtwGauge
                  edge={possessionEdge}
                  opponentName={match.opponentName}
                  scoreFor={match.scoreFor}
                  scoreAgainst={match.scoreAgainst}
                  showCoverage={showDiagnostics}
                />
              ) : null}

              {/* OCR-derived per-period box score (hidden until reviewed). The
                provenance chip and the source half of the subtitle are operator
                diagnostics, so they ride the same admin gate as the rest. */}
              <BoxScore
                rows={periodSummaries}
                opponentLabel={match.opponentName}
                showDiagnostics={showDiagnostics}
              />

              <TeamStats rows={boxScore} opponentName={match.opponentName} />
            </div>
          </div>
        </GameSheetModeProvider>

        {/* 5. Full-width action tracker — rink-coordinate spatial extraction +
            the synced event list. Team colour comes from the page-root --opp /
            accent vars, so no per-match hexes are passed. */}
        <ActionTracker
          events={matchEventRows}
          opponentLabel={match.opponentName}
          bgmWasHome={match.bgmWasHome}
          provenance={actionTrackerProvenance}
          showProvenance={showDiagnostics}
        />

        {/* 6. Context footer (lowest priority — first to cut if scope shrinks) */}
        <ContextFooter
          previous={adjacent.previous}
          next={adjacent.next}
          listQuery={listQuery}
          finals={finalsContext}
        />
      </div>
    </MemberLinks>
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function gamesListQuery(params: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams()
  for (const key of ['title', 'mode', 'round', 'result', 'opponent', 'page']) {
    const value = params[key]
    if (typeof value === 'string' && value.trim()) qs.set(key, value)
  }
  return qs.toString()
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

function ErrorState({ message }: { message: string }) {
  return (
    <Panel className="flex min-h-[12rem] items-center justify-center">
      <p className="font-condensed text-sm uppercase tracking-wider text-zinc-500">{message}</p>
    </Panel>
  )
}
