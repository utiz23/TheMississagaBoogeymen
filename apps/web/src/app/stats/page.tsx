import type { Metadata } from 'next'
import { MemberLinks } from '@/components/ui/member-links'
import { formatDataDay } from '@/lib/format'
import type { GameMode, GameTitle } from '@eanhl/db'
import type { GameTitleListing } from '@eanhl/db/queries'
import { GAME_MODE } from '@eanhl/db'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import {
  getClubStats,
  getMatchResults,
  getRecentMatches,
  getOfficialClubRecord,
  getClubSeasonRank,
  getPlayerWithWithoutSplits,
  getPlayerPairs,
  getPairWinMatrix,
  getLineChemistry,
  getHistoricalClubTeamStats,
  getHistoricalClubTeamStatsBatch,
  getLiveTeamStatsByMode,
  getTeamShotLocationAggregates,
  getTeamGoalieShotLocationAggregates,
} from '@eanhl/db/queries'
import { TeamShotMap } from '@/components/stats/team-shot-map'
import { SectionHeader } from '@/components/ui/section-header'
import { MatchRow } from '@/components/matches/match-row'
import { RecordStrip } from '@/components/home/record-strip'
import { currentStreak } from '@/lib/streak'
import { WithWithoutTable, BestPairsTable } from '@/components/stats/chemistry-tables'
import { ChemistrySection } from '@/components/stats/chemistry-section'
import { PairWinMatrix } from '@/components/stats/pair-win-matrix'
import { LinesTab, type LinesTabResult } from '@/components/stats/lines-tab'
import { TeamHistoryTable, TeamHistoryUnavailable } from '@/components/stats/team-history-table'
import { TitleSelector, ModeFilter, EmptyState } from '@/components/title-selector'
import { resolveTitleFromSlug } from '@/lib/title-resolver'
import { archiveRowToTeamHistoryInput, loadTeamHistory } from '@/lib/team-history'
import { settle, resolveTablePresentation } from '@/lib/stats-load'

export const metadata: Metadata = { title: 'Stats — Club Stats' }

// Aggregates update each ingestion cycle (~5 min) — match the worker cadence
export const revalidate = 300

type SearchParams = Promise<Record<string, string | string[] | undefined>>

function parseGameMode(raw: string | string[] | undefined): GameMode | null {
  if (typeof raw !== 'string') return null
  return (GAME_MODE as readonly string[]).includes(raw) ? (raw as GameMode) : null
}

export default async function StatsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const titleSlug = typeof params.title === 'string' ? params.title : undefined
  const requestedMode = parseGameMode(params.mode)

  const result = await resolveTitleFromSlug(titleSlug)

  if (result.kind === 'invalid') {
    const nextParams = new URLSearchParams()
    if (typeof params.mode === 'string') nextParams.set('mode', params.mode)
    redirect(nextParams.size > 0 ? `/stats?${nextParams.toString()}` : '/stats')
  }
  if (result.kind === 'empty') {
    return <EmptyState message="No game titles are configured yet." />
  }

  const { gameTitle, allTitles } = result.resolved

  // Live = polled OR has captured matches, so a title keeps this view after
  // polling stops. Not the ingestion flag.
  if (gameTitle.isLive) {
    return <ActiveStats allTitles={allTitles} gameTitle={gameTitle} gameMode={requestedMode} />
  }
  return <ArchiveStats allTitles={allTitles} gameTitle={gameTitle} gameMode={requestedMode} />
}

// The skater and goalie stats tables are on /roster only (operator, 2026-12-05).
// This page keeps the team-level sections and the chemistry section.

// ─── Active-title view (live NHL 26 data, all sections) ──────────────────────

async function ActiveStats({
  allTitles,
  gameTitle,
  gameMode,
}: {
  allTitles: GameTitleListing[]
  gameTitle: GameTitle
  gameMode: GameMode | null
}) {
  // Page-critical dependencies: kept at one failure boundary since a failure
  // here has always meant there is nothing coherent to render — record strip,
  // selectors, team shot map and chemistry all need this same handful of
  // queries.
  const pageCore = await (async () => {
    try {
      return await Promise.all([
        getClubStats(gameTitle.id, gameMode),
        // 10 — RecordStrip looks at the first 10 for its form ribbon; the
        // bottom Recent Games section slices to 3 below.
        getRecentMatches({ gameTitleId: gameTitle.id, limit: 10 }),
        getPlayerWithWithoutSplits(gameTitle.id, gameMode),
        getPlayerPairs(gameTitle.id, gameMode),
        getPairWinMatrix(gameTitle.id, gameMode),
        // RecordStrip — soft-fail to null if the EA endpoint hasn't run yet.
        getOfficialClubRecord(gameTitle.id).catch(() => null),
        getClubSeasonRank(gameTitle.id).catch(() => null),
        getMatchResults({ gameTitleId: gameTitle.id }),
      ])
    } catch {
      return null
    }
  })()

  if (pageCore === null) {
    return (
      <PageShell gameTitle={gameTitle}>
        <EmptyState message="Unable to load stats right now." />
      </PageShell>
    )
  }

  const [
    clubStats,
    recentMatches,
    withWithoutRows,
    pairRows,
    pairWinMatrix,
    officialRecord,
    seasonRank,
    results,
  ] = pageCore
  const emptyModeLabel = gameMode !== null ? `${gameMode} ` : ''

  // Career Team Stats — live rows for every live (match-backed) title plus
  // reviewed archive rows for every other title. If any required query fails
  // the section renders an explicit "unavailable" state instead of a
  // partial/empty table; the rest of the page is unaffected.
  const teamHistory = await loadTeamHistory({
    activeTitles: allTitles.filter((t) => t.isLive),
    listArchiveTitles: () => Promise.resolve(allTitles.filter((t) => !t.isLive)),
    getLiveRows: getLiveTeamStatsByMode,
    getArchiveRows: getHistoricalClubTeamStatsBatch,
    onError: (error) => {
      console.error('[stats] Career Team Stats unavailable', error)
    },
  })

  // Offense (shots taken) + defense (shots faced) team aggregates feed the
  // Offense/Defense toggle on the team shot map.
  let teamShotAggregates: Awaited<ReturnType<typeof getTeamShotLocationAggregates>> | null = null
  let teamGoalieAggregates: Awaited<ReturnType<typeof getTeamGoalieShotLocationAggregates>> | null =
    null
  try {
    ;[teamShotAggregates, teamGoalieAggregates] = await Promise.all([
      getTeamShotLocationAggregates(gameTitle.id),
      getTeamGoalieShotLocationAggregates(gameTitle.id),
    ])
  } catch {
    teamShotAggregates = null
    teamGoalieAggregates = null
  }

  // Lines tab of the chemistry section. Its own failure boundary: a failed read
  // shows "not available" in that tab and the rest of the page is unaffected.
  // Null = a mode with no lines (3s).
  const linesResult: LinesTabResult = await getLineChemistry(gameTitle.id, gameMode).then(
    (lines) => ({ status: 'ok' as const, lines }),
    (error: unknown) => {
      console.error('[stats] Lines tab unavailable', error)
      return { status: 'error' as const }
    },
  )

  const offenseHasData = teamShotAggregates?.shotsIce.some((v) => v > 0) ?? false
  const defenseHasData = teamGoalieAggregates?.shotsIce.some((v) => v > 0) ?? false
  // A title/mode with no games shows the empty state alone, not empty modules under it.
  const hasGames = clubStats !== null && clubStats.gamesPlayed > 0

  return (
    <MemberLinks>
      <PageShell gameTitle={gameTitle}>
        {/* Record strip — broadcast-style season ledger (W/L/OTL bar, win-pct
          gauge, goal differential, last-10 form ribbon). Shared component with
          the home page; renders cleanly even when officialRecord/seasonRank
          haven't been fetched yet (the EA endpoints lag the local aggregate). */}
        <div id="stats-record" className="scroll-mt-24">
          <RecordStrip
            officialRecord={officialRecord}
            localStats={clubStats}
            seasonRank={seasonRank}
            recentResults={recentMatches}
            streak={currentStreak(results)}
            gameTitleName={gameTitle.name}
          />
        </div>

        {/* Selectors — page-level context, sit just under the record strip. */}
        <div className="flex flex-wrap items-center gap-3">
          <TitleSelector
            pathname="/stats"
            titles={allTitles}
            activeTitleSlug={gameTitle.slug}
            activeMode={gameMode}
          />
          <ModeFilter
            pathname="/stats"
            titleSlug={gameTitle.slug}
            activeMode={gameMode}
            modes={['all', '6s', '3s']}
          />
        </div>

        {!hasGames ? (
          <EmptyState
            message={
              gameMode !== null
                ? `No ${emptyModeLabel}games recorded for ${gameTitle.name} yet.`
                : `No stats recorded for ${gameTitle.name} yet.`
            }
          />
        ) : null}

        {hasGames && (
          <div id="stats-shot-map" className="scroll-mt-24">
            <TeamShotMap
              offense={teamShotAggregates ?? emptyShotLocations()}
              offenseHasData={offenseHasData}
              defense={teamGoalieAggregates ?? emptyShotLocations()}
              defenseHasData={defenseHasData}
              titleName={gameTitle.name}
              {...(clubStats !== null && clubStats.gamesPlayed > 0
                ? { teamGp: clubStats.gamesPlayed }
                : {})}
              {...(recentMatches[0]
                ? { updatedDate: formatDataDay(recentMatches[0].playedAt) }
                : {})}
            />
          </div>
        )}

        {/* Career team stats — live NHL rows for every active title plus
          reviewed archive imports; sources stay separate in the table. */}
        {teamHistory.status === 'unavailable' ? (
          <div id="stats-team-history" className="scroll-mt-24">
            <TeamHistoryUnavailable />
          </div>
        ) : teamHistory.rows.length > 0 ? (
          <div id="stats-team-history" className="scroll-mt-24">
            <TeamHistoryTable rows={teamHistory.rows} />
          </div>
        ) : null}

        {hasGames && (
          <div id="stats-chemistry" className="scroll-mt-24">
            <ChemistrySection
              withWithout={<WithWithoutTable rows={withWithoutRows} />}
              bestPairs={<BestPairsTable rows={pairRows} />}
              lines={
                <LinesTab
                  result={linesResult}
                  titleName={gameTitle.name}
                  allModes={gameMode === null}
                />
              }
              matrix={
                <PairWinMatrix
                  data={pairWinMatrix}
                  titleName={gameTitle.name}
                  clubName="Boogeymen"
                  updatedLabel={
                    recentMatches[0] ? formatDataDay(recentMatches[0].playedAt) : undefined
                  }
                  scope={
                    gameMode !== null
                      ? `Pairwise win % when both players appeared · ${gameMode} mode · ${String(pairWinMatrix.players.length)} skaters`
                      : undefined
                  }
                />
              }
            />
          </div>
        )}

        {recentMatches.length > 0 && (
          <section id="stats-recent" className="scroll-mt-24 space-y-3">
            <div className="flex items-baseline justify-between gap-3">
              <SectionHeader label="Recent Games" />
              <Link
                prefetch
                href="/games"
                className="font-condensed text-xs font-bold uppercase tracking-widest text-zinc-500 transition-colors hover:text-accent"
              >
                View all matches →
              </Link>
            </div>
            <div className="space-y-2">
              {recentMatches.slice(0, 3).map((match, i) => (
                <MatchRow key={match.id} match={match} isMostRecent={i === 0} />
              ))}
            </div>
          </section>
        )}
      </PageShell>
    </MemberLinks>
  )
}

// ─── Archive-title view (legacy season aggregates only) ──────────────────────

async function ArchiveStats({
  allTitles,
  gameTitle,
  gameMode,
}: {
  allTitles: GameTitle[]
  gameTitle: GameTitle
  gameMode: GameMode | null
}) {
  // The one archive query. A failure shows the section's own "unavailable"
  // state, never a false empty table.
  const teamRowsP = resolveTablePresentation(
    await settle('archive club/team rows', () =>
      getHistoricalClubTeamStats(gameTitle.id, gameMode),
    ),
  )

  return (
    <PageShell gameTitle={gameTitle}>
      <p className="font-condensed text-xs font-bold uppercase tracking-[0.18em] text-zinc-500">
        Archive · no match data captured
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <TitleSelector
          pathname="/stats"
          titles={allTitles}
          activeTitleSlug={gameTitle.slug}
          activeMode={gameMode}
        />
        <ModeFilter
          pathname="/stats"
          titleSlug={gameTitle.slug}
          activeMode={gameMode}
          modes={['all', '6s', '3s']}
        />
      </div>

      {/* Career Team Stats — the same redesigned presentation used on the
          active title, locked to this one archive title. Rows come from the
          reviewed, mode-filtered archive query above; error/empty/rows stay
          three distinct outcomes, none silently dropped. */}
      <div id="stats-team-history" className="scroll-mt-24">
        {teamRowsP.kind === 'error' ? (
          <TeamHistoryUnavailable />
        ) : teamRowsP.kind === 'empty' ? (
          <TeamHistoryTable rows={[]} lockedTitle={gameTitle.name} />
        ) : (
          <TeamHistoryTable
            rows={teamRowsP.rows.map((row) =>
              archiveRowToTeamHistoryInput(row, { id: gameTitle.id, name: gameTitle.name }),
            )}
            lockedTitle={gameTitle.name}
          />
        )}
      </div>
    </PageShell>
  )
}

// ─── Shared page shell (header) ──────────────────────────────────────────────

function PageShell({ gameTitle, children }: { gameTitle: GameTitle; children: React.ReactNode }) {
  return (
    <div className="space-y-8">
      <div className="flex items-baseline gap-3">
        <h1 className="font-condensed text-2xl font-semibold uppercase tracking-widest text-zinc-50">
          Stats
        </h1>
        <span className="font-condensed text-sm uppercase tracking-wider text-zinc-500">
          {gameTitle.name}
        </span>
      </div>

      {children}
    </div>
  )
}

function emptyShotLocations() {
  return {
    shotsIce: new Array(16).fill(0) as number[],
    goalsIce: new Array(16).fill(0) as number[],
    shotsNet: new Array(5).fill(0) as number[],
    goalsNet: new Array(5).fill(0) as number[],
  }
}
