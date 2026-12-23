import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import {
  getPlayerProfileOverview,
  getPlayerCareerSeasons,
  getPlayerGamertagHistory,
  getPlayerGameLog,
  countPlayerGameLog,
  getPlayerEASeasonStats,
  getAllEASeasonStatsForGameTitle,
  getTeamAverageShotLocations,
  getTeamAverageGoalieShotLocations,
  getPlayerBuilds,
  getPlayerCareerActions,
  getPlayerCardProgress,
  listClubAwards,
  getPlayerArchiveSeasonDetail,
  getPlayerPositionSeasons,
  getClubSeasonLines,
  getPlayerPartners,
  getTitleProfiles,
} from '@eanhl/db/queries'
import { MemberLinks } from '@/components/ui/member-links'
import { getMemberGamertags } from '@/lib/member-gamertags'
import { resolvePlayerRoute } from '@/lib/player-route'
import type { GameMode } from '@eanhl/db'
import { GAME_MODE } from '@eanhl/db'
import { PlayerGameLogSection } from '@/components/roster/player-game-log-section'
import { ClubStatsTabs } from '@/components/roster/club-stats-tabs'
import { ContributionSection } from '@/components/roster/contribution-section'
import { OverallSection } from '@/components/roster/overall/overall-section'
import { PartnersSheet } from '@/components/roster/partners-sheet'
import { shouldShowPartners } from '@/components/roster/partners-model'
import { ProfileHero } from '@/components/roster/profile-hero'
import { CareerSeasonsTable } from '@/components/roster/career-seasons-table'
import { buildSeasonTable } from '@/components/roster/career-season-rows'
import { StatsRecordCard } from '@/components/roster/stats-record-card'
import { ShotMap } from '@/components/roster/shot-map'
import { BuildLocker } from '@/components/roster/build-locker'
import { toBuildLockerView } from '@/components/roster/build-locker-model'
import { CareerActionMap } from '@/components/roster/career-action-map'
import { shouldShowActionMap } from '@/components/roster/action-map-model'
import { PlayerBadges } from '@/components/badges/player-badges'
import { PlayerAwards } from '@/components/awards/player-awards'
import { buildPlayerAwards } from '@/components/awards/awards-model'
import { toClubAward } from '@/components/awards/club-awards'
import { LazyMount } from '@/components/ui/lazy-mount'
import { HeroCard } from '@/components/cards/hero-card'
import { buildLockerView } from '@/components/cards/locker-model'
import { cardFromProfile } from '@/components/cards/card-adapters'
import { Panel } from '@/components/ui/panel'
import { PlayerRail, type RailSheet } from '@/components/roster/player-rail'
import { formatDataDay } from '@/lib/format'
import { getViewer } from '@/lib/auth'
import { canEditPlayerCard } from '@/lib/card-permissions'
import { ProfileEditor } from '@/components/roster/profile-editor'
import { loadPlayerContract } from '@/lib/contracts/load'

export const revalidate = 3600

type SearchParams = Promise<Record<string, string | string[] | undefined>>

interface Props {
  /**
   * The URL segment: the gamertag slug (`/roster/stick-menace`). An id or an
   * earlier gamertag redirects there (lib/player-route.ts).
   */
  params: Promise<{ id: string }>
  searchParams: SearchParams
}

/** The current query string, kept across a redirect to the canonical URL. */
function queryString(sp: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(sp)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      qs.append(key, v)
    }
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

const LOG_PAGE_SIZE = 20

function parseGameMode(raw: string | string[] | undefined): GameMode | null {
  if (typeof raw !== 'string') return null
  return (GAME_MODE as readonly string[]).includes(raw) ? (raw as GameMode) : null
}

function parseLogPage(raw: string | string[] | undefined): number {
  if (typeof raw !== 'string') return 1
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

function parseRole(raw: string | string[] | undefined): 'skater' | 'goalie' | null {
  if (raw === 'skater') return 'skater'
  if (raw === 'goalie') return 'goalie'
  return null
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: segment } = await params

  try {
    const route = resolvePlayerRoute(segment, await getMemberGamertags())
    if (route.kind === 'redirect') return { title: 'Player — Club Stats' }
    if (route.kind === 'missing') return { title: 'Player Not Found — Club Stats' }
    const overview = await getPlayerProfileOverview(route.playerId)
    if (!overview) return { title: 'Player Not Found — Club Stats' }
    return { title: `${overview.player.gamertag} — Club Stats` }
  } catch {
    return { title: 'Player — Club Stats' }
  }
}

export default async function PlayerPage({ params, searchParams }: Props) {
  const { id: segment } = await params
  const sp = await searchParams
  const gameMode = parseGameMode(sp.mode)
  const logPage = parseLogPage(sp.logPage)
  const logOffset = (logPage - 1) * LOG_PAGE_SIZE
  const urlRole = parseRole(sp.role)

  // Only team members, present and past, have a player page (operator,
  // 2026-10-09), at `/roster/<gamertag slug>` (2026-10-24).
  let route: ReturnType<typeof resolvePlayerRoute>
  try {
    route = resolvePlayerRoute(segment, await getMemberGamertags())
  } catch {
    return <ErrorState message="Unable to load player data right now." />
  }
  if (route.kind === 'missing') notFound()
  if (route.kind === 'redirect') redirect(`${route.path}${queryString(sp)}`)
  const id = route.playerId
  const pagePath = `/roster/${segment}`

  let overview: Awaited<ReturnType<typeof getPlayerProfileOverview>> = null
  let careerSeasons: Awaited<ReturnType<typeof getPlayerCareerSeasons>> = []
  let eaStats: Awaited<ReturnType<typeof getPlayerEASeasonStats>> = []
  let history: Awaited<ReturnType<typeof getPlayerGamertagHistory>> = []
  let gameLog: Awaited<ReturnType<typeof getPlayerGameLog>> = []
  let gameLogTotal = 0

  try {
    ;[overview, careerSeasons, eaStats, history, gameLog, gameLogTotal] = await Promise.all([
      getPlayerProfileOverview(id),
      getPlayerCareerSeasons(id),
      getPlayerEASeasonStats(id),
      getPlayerGamertagHistory(id),
      getPlayerGameLog(id, gameMode, LOG_PAGE_SIZE, logOffset),
      countPlayerGameLog(id, gameMode),
    ])
  } catch {
    return <ErrorState message="Unable to load player data right now." />
  }

  // Build Locker v2 (spec Part 4): builds from reviewed game sheets.
  let builds: Awaited<ReturnType<typeof getPlayerBuilds>> = null
  try {
    builds = await getPlayerBuilds(id)
  } catch {
    builds = null
  }

  // Archive seasons' screenshot detail (PPG, dekes, breakaways, goalie
  // minutes …). A failure only blanks those columns to "—" in the season table.
  let archiveDetail: Awaited<ReturnType<typeof getPlayerArchiveSeasonDetail>> = []
  try {
    archiveDetail = await getPlayerArchiveSeasonDetail(id)
  } catch {
    archiveDetail = []
  }

  // Per-position season lines for the season table's Position pills. A
  // failure only disables the pills.
  let positionSeasons: Awaited<ReturnType<typeof getPlayerPositionSeasons>> | 'error' = 'error'
  try {
    positionSeasons = await getPlayerPositionSeasons(id)
  } catch {
    positionSeasons = 'error'
  }

  // Career Action Map (spec Part 5).
  let careerActions: Awaited<ReturnType<typeof getPlayerCareerActions>> = []
  try {
    careerActions = await getPlayerCareerActions(id)
  } catch {
    careerActions = []
  }

  // Player card, locker and badges (spec Parts 1–3). A failure drops only the
  // progression: the card shows tier 1 and the badges section shows locked.
  let cardProgress: Awaited<ReturnType<typeof getPlayerCardProgress>> | null = null
  try {
    cardProgress = await getPlayerCardProgress(id)
  } catch {
    cardProgress = null
  }

  // Who is looking: the card's own member (or an admin) may equip a theme.
  // Auth trouble must never take the player page down, so it reads as signed out.
  let viewer: Awaited<ReturnType<typeof getViewer>> = null
  try {
    viewer = await getViewer()
  } catch {
    viewer = null
  }
  const canEditCard = canEditPlayerCard(viewer, id)

  // Awards trophy case: club records and career milestones, ranked against
  // every player's season lines. A failure only hides the section.
  let clubLines: Awaited<ReturnType<typeof getClubSeasonLines>> = []
  try {
    clubLines = await getClubSeasonLines()
  } catch {
    clubLines = []
  }

  // Hand-entered trophies and banners (migration 0066). A failure only hides them.
  let clubAwardRecords: Awaited<ReturnType<typeof listClubAwards>> = []
  try {
    clubAwardRecords = await listClubAwards()
  } catch {
    clubAwardRecords = []
  }

  // Club Stats and both zone maps describe the player's newest EA title, so
  // the teammate pool and team baselines come from that same title.
  const focalEaRow = eaStats[0]

  let teamAverage: Awaited<ReturnType<typeof getTeamAverageShotLocations>> | null = null
  try {
    if (focalEaRow !== undefined) {
      teamAverage = await getTeamAverageShotLocations(focalEaRow.gameTitleId)
    }
  } catch {
    teamAverage = null
  }

  let teamGoalieAverage: Awaited<ReturnType<typeof getTeamAverageGoalieShotLocations>> | null = null
  try {
    if (focalEaRow !== undefined) {
      teamGoalieAverage = await getTeamAverageGoalieShotLocations(focalEaRow.gameTitleId)
    }
  } catch {
    teamGoalieAverage = null
  }

  let teammates: Awaited<ReturnType<typeof getAllEASeasonStatsForGameTitle>> = []
  try {
    if (focalEaRow !== undefined) {
      teammates = await getAllEASeasonStatsForGameTitle(focalEaRow.gameTitleId)
    }
  } catch {
    teammates = []
  }

  if (!overview) notFound()

  const { currentLocalSeason, currentEaSeason } = overview
  const hasNoLocalData = currentLocalSeason === null && gameLogTotal === 0

  // Role selection
  const hasSkaterData =
    (currentEaSeason?.skaterGp ?? 0) > 0 || (currentLocalSeason?.skaterGp ?? 0) > 0
  const hasGoalieData =
    (currentEaSeason?.goalieGp ?? 0) > 0 || (currentLocalSeason?.goalieGp ?? 0) > 0

  const selectedRole: 'skater' | 'goalie' =
    urlRole === 'goalie' && hasGoalieData
      ? 'goalie'
      : urlRole === 'skater' && hasSkaterData
        ? 'skater'
        : overview.primaryRole

  // Partners (line chemistry A4): the top member teammates by games together in the newest EA
  // title and the page's mode, skater view only. A failure only hides the sheet.
  let partners: Awaited<ReturnType<typeof getPlayerPartners>> | null = null
  try {
    if (selectedRole === 'skater' && focalEaRow !== undefined) {
      partners = await getPlayerPartners(id, focalEaRow.gameTitleId, gameMode)
    }
  } catch {
    partners = null
  }
  const showPartners = shouldShowPartners(partners)

  // Overall (spec 2026-12-21): the profiles the worker stored for the newest EA title, skater view
  // only. A failure only hides the sheet.
  let profiles: Awaited<ReturnType<typeof getTitleProfiles>> = []
  try {
    if (selectedRole === 'skater' && focalEaRow !== undefined) {
      profiles = await getTitleProfiles(focalEaRow.gameTitleId)
    }
  } catch {
    profiles = []
  }
  const showOverall = profiles.some((p) => p.playerId === id)

  // Pretend contract (task contracts-a): only an approved deal of a member (not an AI goalie).
  // A failed read hides the band, the tag and the panel; it never takes the page down.
  const contract = await loadPlayerContract(id)

  const heroCard = cardFromProfile({
    player: overview.player,
    season: overview.currentEaSeason,
    trendGames: overview.trendGames,
    career: careerSeasons,
    role: selectedRole,
    progress: cardProgress,
    contract: contract.kind === 'deal' ? contract.view : null,
  })

  // Card locker (spec Part 3): built here so its dates format once, on the server.
  const lockerView = buildLockerView({
    name: heroCard.front.name,
    tier: heroCard.front.tier,
    level: heroCard.front.level,
    equipped: heroCard.front.theme,
    mythicTheme: cardProgress?.standing?.mythicTheme ?? null,
    // AUTO unless the member's pick is what this card actually shows.
    auto: (cardProgress?.standing?.themePref ?? null) !== heroCard.front.theme,
    canEdit: canEditCard,
    pool: cardProgress?.standing?.pool ?? null,
    badges: cardProgress?.badges ?? [],
    events: cardProgress?.events ?? [],
    trackedSince: cardProgress?.standing?.trackedSince ?? null,
    seasonName: cardProgress?.gameTitle?.name ?? null,
  })

  const awards = buildPlayerAwards(clubLines, id, clubAwardRecords.map(toClubAward))

  // Case-file rail: one entry per section that actually renders below, in page order.
  const showShotMap = focalEaRow !== undefined
  const showActionMap = shouldShowActionMap(careerActions)
  const railSheets: RailSheet[] = [
    { id: 'sheet-hero', code: 'PRO', title: 'Roster Card' },
    { id: 'sheet-record', code: 'REC', title: 'Service Record' },
    ...(showOverall ? [{ id: 'sheet-overall', code: 'OVR', title: 'Overall' }] : []),
    ...(eaStats[0] !== undefined
      ? [{ id: 'sheet-club-stats', code: 'CST', title: 'Club Stats' }]
      : []),
    { id: 'sheet-contribution', code: 'CTW', title: 'Contribution' },
    ...(showPartners ? [{ id: 'sheet-partners', code: 'PRT', title: 'Partners' }] : []),
    ...(builds !== null ? [{ id: 'sheet-builds', code: 'LDT', title: 'Build Locker' }] : []),
    ...(showActionMap ? [{ id: 'sheet-action-map', code: 'CAM', title: 'Action Map' }] : []),
    ...(showShotMap ? [{ id: 'sheet-shot-map', code: 'SHM', title: 'Zone Map' }] : []),
    { id: 'sheet-badges', code: 'BDG', title: 'Badges' },
    ...(awards.items.length > 0 ? [{ id: 'sheet-awards', code: 'AWD', title: 'Awards' }] : []),
  ]
  const fileNo =
    overview.player.jerseyNumber !== null
      ? overview.player.jerseyNumber.toString().padStart(4, '0')
      : null

  return (
    <MemberLinks>
      <div className="relative space-y-8">
        <PlayerRail sheets={railSheets} gamertag={overview.player.gamertag} fileNo={fileNo} />

        <Link
          prefetch
          href="/roster"
          className="inline-flex items-center gap-1.5 font-condensed text-xs font-semibold uppercase tracking-wider text-zinc-500 transition-colors hover:text-zinc-300"
        >
          <span aria-hidden>←</span> Roster
        </Link>

        <div id="sheet-hero" className="scroll-mt-24">
          <ProfileHero
            overview={overview}
            career={careerSeasons}
            history={history}
            selectedRole={selectedRole}
            hasSkaterData={hasSkaterData}
            hasGoalieData={hasGoalieData}
            gameMode={gameMode}
            contract={contract}
            portrait={<HeroCard card={heroCard} locker={lockerView} />}
            editor={
              canEditCard ? (
                <ProfileEditor
                  playerId={id}
                  gamertag={overview.player.gamertag}
                  isAdmin={viewer?.role === 'admin'}
                  values={{
                    playerName: overview.player.playerName,
                    jerseyNumber: overview.player.jerseyNumber,
                    nationality: overview.player.nationality,
                    bio: overview.player.bio,
                    preferredPosition: overview.player.preferredPosition,
                    archetype: overview.player.archetype,
                    clubRoleLabel: overview.player.clubRoleLabel,
                    pressLevel: overview.player.pressLevel ?? 'full',
                  }}
                />
              ) : null
            }
          />
        </div>

        {hasNoLocalData && (
          <Panel className="px-4 py-3">
            <p className="font-condensed text-sm text-zinc-400">
              <span className="font-semibold uppercase tracking-wider text-zinc-300">
                No local match history yet.
              </span>{' '}
              This player is registered but has not appeared in a tracked match. EA season totals
              may still show while local sections stay empty.
            </p>
          </Panel>
        )}

        <div id="sheet-record" className="scroll-mt-24">
          <StatsRecordCard
            seasonTable={
              <CareerSeasonsTable
                table={buildSeasonTable(
                  careerSeasons,
                  eaStats,
                  archiveDetail,
                  selectedRole,
                  positionSeasons,
                )}
              />
            }
            gameLog={
              <PlayerGameLogSection
                pagePath={pagePath}
                gameMode={gameMode}
                rows={gameLog}
                total={gameLogTotal}
                logPage={logPage}
                totalPages={Math.ceil(gameLogTotal / LOG_PAGE_SIZE)}
                showMode={gameMode === null}
              />
            }
          />
        </div>

        {showOverall && focalEaRow !== undefined && (
          <div id="sheet-overall" className="scroll-mt-24">
            <OverallSection
              playerId={id}
              titleName={focalEaRow.gameTitleName}
              profiles={profiles}
            />
          </div>
        )}

        {eaStats[0] !== undefined && (
          <div id="sheet-club-stats" className="scroll-mt-24">
            <ClubStatsTabs
              season={eaStats[0]}
              gamertag={overview.player.gamertag}
              teammates={teammates}
              role={selectedRole}
            />
          </div>
        )}

        <div id="sheet-contribution" className="scroll-mt-24">
          <ContributionSection
            selectedRole={selectedRole}
            skaterSeason={eaStats[0] ?? null}
            teammates={teammates}
            playerId={overview.player.id}
            gamertag={overview.player.gamertag}
            gameTitleName={eaStats[0]?.gameTitleName}
            updatedAt={eaStats[0]?.lastFetchedAt}
          />
        </div>

        {showPartners && partners !== null && (
          <div id="sheet-partners" className="scroll-mt-24">
            <PartnersSheet
              gamertag={overview.player.gamertag}
              partners={partners}
              scope={`${focalEaRow?.gameTitleName ?? ''} · ${gameMode ?? 'all modes'}`}
            />
          </div>
        )}

        {builds !== null && (
          <div id="sheet-builds" className="scroll-mt-24">
            <BuildLocker view={toBuildLockerView(builds)} gamertag={overview.player.gamertag} />
          </div>
        )}

        {showActionMap && (
          <div id="sheet-action-map" className="scroll-mt-24">
            <LazyMount minHeight={660} minHeightSmall={1200} label="Career Action Map">
              <CareerActionMap events={careerActions} gamertag={overview.player.gamertag} />
            </LazyMount>
          </div>
        )}

        {showShotMap && (
          <div id="sheet-shot-map" className="scroll-mt-24">
            {selectedRole === 'skater' && focalEaRow !== undefined && (
              <ShotMap
                role="skater"
                player={focalEaRow.shotLocations}
                teamAverage={teamAverage ?? emptyShotLocations()}
                hasData={teamAverage !== null && focalEaRow.shotLocations !== null}
                titleName={focalEaRow.gameTitleName}
                gamertag={overview.player.gamertag}
                playerGp={focalEaRow.skaterGp}
                updatedDate={formatDataDay(focalEaRow.lastFetchedAt)}
              />
            )}
            {selectedRole === 'goalie' && focalEaRow !== undefined && (
              <ShotMap
                role="goalie"
                player={focalEaRow.goalieShotLocations}
                teamAverage={teamGoalieAverage ?? emptyShotLocations()}
                hasData={teamGoalieAverage !== null && focalEaRow.goalieShotLocations !== null}
                titleName={focalEaRow.gameTitleName}
                gamertag={overview.player.gamertag}
                playerGp={focalEaRow.goalieGp}
                updatedDate={formatDataDay(focalEaRow.lastFetchedAt)}
              />
            )}
          </div>
        )}

        <div id="sheet-badges" className="scroll-mt-24">
          <LazyMount minHeight={720} label="Badges">
            <PlayerBadges
              gamertag={overview.player.gamertag}
              seasonName={cardProgress?.gameTitle?.name ?? null}
              aiGoalie={cardProgress?.aiGoalie ?? false}
              rows={cardProgress?.badges ?? []}
            />
          </LazyMount>
        </div>

        {awards.items.length > 0 && (
          <div id="sheet-awards" className="scroll-mt-24">
            <PlayerAwards gamertag={overview.player.gamertag} awards={awards} />
          </div>
        )}
      </div>
    </MemberLinks>
  )
}

function emptyShotLocations() {
  return {
    shotsIce: new Array(16).fill(0),
    goalsIce: new Array(16).fill(0),
    shotsNet: new Array(5).fill(0),
    goalsNet: new Array(5).fill(0),
  }
}

function ErrorState({ message }: { message: string }) {
  return (
    <Panel className="flex min-h-[12rem] items-center justify-center">
      <p className="font-condensed text-sm uppercase tracking-wider text-zinc-500">{message}</p>
    </Panel>
  )
}
