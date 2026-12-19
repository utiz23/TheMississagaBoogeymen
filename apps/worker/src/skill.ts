/**
 * Skill scores in the worker (task skill-store; plan Task 5): the three part scores and the new game
 * score of every skater line after each 6s game, and the Overall after each game. Nothing reads the
 * tables yet. The rules are `@eanhl/db/skill` (`RECIPE_V1`); the reads and writes are
 * `@eanhl/db/queries` (`skill.ts`, migration 0097).
 *
 * A fault here must never stop a game from being stored, the pass from being marked finished, or the
 * post: every hook goes through `skillStep`, which catches and logs. The queries are passed in
 * (`SkillDeps`), so the tests need no database; the real ones load on first use, so importing this
 * file does not need DATABASE_URL.
 */
import {
  buildReference,
  computeOveralls,
  gameParts,
  newGameScore,
  RECIPE_V1,
  type CountedGame,
  type PlayerOverall,
  type ReferenceGroup,
  type SkaterLine,
  type SkillRecipe,
} from '@eanhl/db/skill'
import type { MatchSkaters, NewSkillGameScore, SkillVersion, TitleSkater } from '@eanhl/db/queries'

export interface SkillDeps {
  getSkillVersionFor(gameTitleId: number): Promise<SkillVersion | null>
  getSkillVersionById(versionId: number): Promise<SkillVersion | null>
  createSkillVersion(
    gameTitleId: number,
    recipe: SkillRecipe,
    reference: ReferenceGroup,
  ): Promise<number>
  activateSkillVersion(versionId: number): Promise<void>
  getMatchSkaters(matchId: number): Promise<MatchSkaters | null>
  listTitleSkaters(gameTitleId: number): Promise<TitleSkater[]>
  replaceGameScores(versionId: number, matchId: number, rows: NewSkillGameScore[]): Promise<void>
  listGamesWithoutOverall(versionId: number, gameTitleId: number): Promise<number[]>
  listSkillCountedGames(
    versionId: number,
    gameTitleId: number,
    untilMatchId: number,
  ): Promise<CountedGame[]>
  insertOveralls(
    versionId: number,
    gameTitleId: number,
    afterMatchId: number,
    overalls: PlayerOverall[],
  ): Promise<void>
  listPlayerGamertags(playerIds: readonly number[]): Promise<Map<number, string>>
}

/** The real queries, loaded on first use (the db client needs DATABASE_URL at import time). */
async function realDeps(): Promise<SkillDeps> {
  const q = await import('@eanhl/db/queries')
  return {
    getSkillVersionFor: (id) => q.getSkillVersionFor(id),
    getSkillVersionById: (id) => q.getSkillVersionById(id),
    createSkillVersion: (id, recipe, ref) => q.createSkillVersion(id, recipe, ref),
    activateSkillVersion: (id) => q.activateSkillVersion(id),
    getMatchSkaters: (id) => q.getMatchSkaters(id),
    listTitleSkaters: (id) => q.listTitleSkaters(id),
    replaceGameScores: (v, m, rows) => q.replaceGameScores(v, m, rows),
    listGamesWithoutOverall: (v, t) => q.listGamesWithoutOverall(v, t),
    listSkillCountedGames: (v, t, until) => q.listSkillCountedGames(v, t, until),
    insertOveralls: (v, t, after, list) => q.insertOveralls(v, t, after, list),
    listPlayerGamertags: (ids) => q.listPlayerGamertags(ids),
  }
}

// ─── Never stop the pass ────────────────────────────────────────────────────────

/**
 * Runs one skill step and never throws: a failure only logs one line, `[skill] <label> failed:`.
 * Also catches a step that throws before it returns a promise.
 */
export async function skillStep(label: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`[skill] ${label} failed: ${msg}`)
  }
}

// ─── One game ───────────────────────────────────────────────────────────────────

type ScoredLine = Omit<NewSkillGameScore, 'side' | 'playerId' | 'eaPlayerId'>

/** The part scores and the game score of one line, or null: the line cannot be scored. */
function scoreLine(
  line: SkaterLine,
  v: Pick<SkillVersion, 'recipe' | 'reference'>,
): ScoredLine | null {
  const parts = gameParts(line, v.reference, v.recipe)
  if (parts === null) return null
  const gameScore = newGameScore(line, parts, v.reference, v.recipe)
  const numbers = [parts.offence, parts.defence, parts.possession, gameScore]
  // A number that is not finite is never stored: the line gets no row.
  if (!numbers.every(Number.isFinite)) return null
  return {
    positionGroup: parts.position,
    offence: parts.offence,
    defence: parts.defence,
    possession: parts.possession,
    ingredients: parts.ingredients,
    gameScore,
  }
}

/** The score rows of one game, both teams. Lines that cannot be scored get no row. */
export function scoreRows(
  game: Pick<MatchSkaters, 'us' | 'opp'>,
  v: Pick<SkillVersion, 'recipe' | 'reference'>,
): NewSkillGameScore[] {
  const out: NewSkillGameScore[] = []
  for (const l of game.us) {
    const s = scoreLine(l, v)
    if (s !== null) out.push({ side: 'us', playerId: l.playerId, eaPlayerId: null, ...s })
  }
  for (const l of game.opp) {
    const s = scoreLine(l, v)
    if (s !== null) out.push({ side: 'opp', playerId: null, eaPlayerId: l.eaPlayerId, ...s })
  }
  return out
}

/**
 * Stores the score rows of one game under the title's active version (the earlier title's, when the
 * title has none yet). Replaces what the game had. A 3s game, a DNF or an unknown game is
 * 'not counted'; with no version nothing is written.
 */
export async function storeGameSkill(
  matchId: number,
  deps?: SkillDeps,
): Promise<'stored' | 'no version' | 'not counted'> {
  const d = deps ?? (await realDeps())
  const game = await d.getMatchSkaters(matchId)
  if (game === null) return 'not counted'
  const version = await d.getSkillVersionFor(game.gameTitleId)
  if (version === null) return 'no version'
  await d.replaceGameScores(version.id, matchId, scoreRows(game, version))
  return 'stored'
}

// ─── The Overalls ───────────────────────────────────────────────────────────────

/**
 * Saves the Overalls after each game that has score rows but no saved Overalls yet, oldest first.
 * Each game uses only the counted games up to itself. A new game costs one calculation; a late game
 * (whose later Overalls `replaceGameScores` deleted) rebuilds everything after it.
 */
async function fillOveralls(
  version: SkillVersion,
  gameTitleId: number,
  d: SkillDeps,
): Promise<number> {
  const ids = await d.listGamesWithoutOverall(version.id, gameTitleId)
  for (const id of ids) {
    const counted = await d.listSkillCountedGames(version.id, gameTitleId, id)
    await d.insertOveralls(version.id, gameTitleId, id, computeOveralls(counted, version.recipe))
  }
  return ids.length
}

/** Returns the number of games filled in (0 with no version). */
export async function updateOveralls(gameTitleId: number, deps?: SkillDeps): Promise<number> {
  const d = deps ?? (await realDeps())
  const version = await d.getSkillVersionFor(gameTitleId)
  if (version === null) return 0
  return fillOveralls(version, gameTitleId, d)
}

// ─── The tool: skill-recompute ──────────────────────────────────────────────────

export interface SkillRecomputeArgs {
  titleSlug: string
  newVersion: boolean
  dryRun: boolean
}

const KNOWN_FLAGS = new Set(['--new-version', '--dry-run'])

/** `--title <slug> [--new-version] [--dry-run]`. Unknown arguments throw. */
export function parseSkillRecomputeArgs(argv: readonly string[]): SkillRecomputeArgs {
  let titleSlug: string | null = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv.at(i) ?? ''
    if (a === '--title') {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--'))
        throw new Error('--title needs a title slug, e.g. --title nhl27')
      titleSlug = next
      i++
    } else if (!KNOWN_FLAGS.has(a)) {
      throw new Error(`unknown argument: ${a}`)
    }
  }
  if (titleSlug === null) throw new Error('--title <slug> is needed, e.g. --title nhl27')
  return {
    titleSlug,
    newVersion: argv.includes('--new-version'),
    dryRun: argv.includes('--dry-run'),
  }
}

export interface RankedPlayer {
  playerId: number
  gamertag: string
  rank: number | null
  games: number
  overall: number | null
  offence: number | null
  defence: number | null
  possession: number | null
  positions: { position: string; games: number; overall: number | null }[]
}

export interface RecomputeResult {
  /** null: a dry run of a new version (nothing exists). */
  versionId: number | null
  recipeKey: string
  /** Games of the title that were scored. */
  games: number
  /** Score rows (dry run: that would be written). */
  scoreRows: number
  /** Games whose Overalls were saved (0 on a dry run). */
  overallsSaved: number
  /** Games stored after the new version went active (they came in meanwhile). */
  lateGames: number
  ranking: RankedPlayer[]
}

interface Prepared {
  matchIds: number[]
  rowsByMatch: Map<number, NewSkillGameScore[]>
  counted: CountedGame[]
}

/** Groups the skater lines by game and scores them in memory: the rows, and the counted games for the Overall. */
function prepare(
  skaters: readonly TitleSkater[],
  v: Pick<SkillVersion, 'recipe' | 'reference'>,
): Prepared {
  const byMatch = new Map<number, { us: MatchSkaters['us']; opp: MatchSkaters['opp'] }>()
  const countsIn = new Set<string>()
  for (const s of skaters) {
    const g = byMatch.get(s.matchId) ?? { us: [], opp: [] }
    if (s.side === 'us' && s.playerId !== null) {
      g.us.push({ playerId: s.playerId, ...s.line })
      if (s.countsInOverall) countsIn.add(`${String(s.matchId)}:${String(s.playerId)}`)
    } else if (s.side === 'opp' && s.eaPlayerId !== null) {
      g.opp.push({ eaPlayerId: s.eaPlayerId, ...s.line })
    }
    byMatch.set(s.matchId, g)
  }
  const matchIds = [...byMatch.keys()]
  const rowsByMatch = new Map<number, NewSkillGameScore[]>()
  const counted: CountedGame[] = []
  for (const id of matchIds) {
    const rows = scoreRows(
      byMatch.get(id) as { us: MatchSkaters['us']; opp: MatchSkaters['opp'] },
      v,
    )
    rowsByMatch.set(id, rows)
    for (const r of rows) {
      if (
        r.side === 'us' &&
        r.playerId !== null &&
        countsIn.has(`${String(id)}:${String(r.playerId)}`)
      ) {
        counted.push({
          playerId: r.playerId,
          matchId: id,
          position: r.positionGroup,
          offence: r.offence,
          defence: r.defence,
          possession: r.possession,
        })
      }
    }
  }
  return { matchIds, rowsByMatch, counted }
}

async function rankingOf(
  counted: readonly CountedGame[],
  recipe: SkillRecipe,
  d: SkillDeps,
): Promise<RankedPlayer[]> {
  const overalls = computeOveralls(counted, recipe)
  const names = await d.listPlayerGamertags(overalls.map((o) => o.playerId))
  return overalls.map((o) => ({
    playerId: o.playerId,
    gamertag: names.get(o.playerId) ?? `#${String(o.playerId)}`,
    rank: o.rank,
    games: o.games,
    overall: o.main?.overall ?? null,
    offence: o.main?.offence ?? null,
    defence: o.main?.defence ?? null,
    possession: o.main?.possession ?? null,
    positions: o.positions.map((p) => ({
      position: p.position,
      games: p.games,
      overall: p.numbers?.overall ?? null,
    })),
  }))
}

/**
 * `--new-version`: builds the comparison group from the saved games (throws when a position has
 * fewer than 100 opponent lines or a spread of 0), makes a new version, stores every game and its
 * Overalls under it, and only then makes it active; last, it stores any game that came in meanwhile.
 * Without it, the active version is calculated again. `--dry-run` calculates in memory and writes
 * nothing; with `--new-version` it reads no skill table, so it works before migration 0097.
 */
export async function recomputeTitle(
  opts: { titleId: number; newVersion: boolean; dryRun: boolean },
  deps?: SkillDeps,
): Promise<RecomputeResult> {
  const d = deps ?? (await realDeps())
  const skaters = await d.listTitleSkaters(opts.titleId)

  // The version the scores are computed from. A new version is made first (not active) and read BACK:
  // jsonb does not keep the order of the keys, the order of the weights changes the last digit of a
  // sum, and every later calculation (the worker after each game) uses the stored copy.
  let version: SkillVersion | null = null
  if (opts.newVersion) {
    const lines = skaters.map((s) => s.line)
    const opponents = skaters.filter((s) => s.side === 'opp').map((s) => s.line)
    // Throws when a position has fewer than 100 opponent lines or a spread of 0: nothing exists yet.
    const reference = buildReference(opponents, lines, RECIPE_V1)
    if (opts.dryRun) {
      version = { id: 0, gameTitleId: opts.titleId, recipe: RECIPE_V1, reference }
    } else {
      const id = await d.createSkillVersion(opts.titleId, RECIPE_V1, reference)
      version = await d.getSkillVersionById(id)
      if (version === null)
        throw new Error(`skill: the new version ${String(id)} cannot be read back`)
    }
  } else {
    version = await d.getSkillVersionFor(opts.titleId)
    if (version === null) {
      throw new Error(
        'no skill version for this title or an earlier one: run with --new-version first',
      )
    }
  }

  const p = prepare(skaters, version)
  const result: RecomputeResult = {
    versionId: opts.dryRun && opts.newVersion ? null : version.id,
    recipeKey: version.recipe.key,
    games: p.matchIds.length,
    scoreRows: [...p.rowsByMatch.values()].reduce((n, rows) => n + rows.length, 0),
    overallsSaved: 0,
    lateGames: 0,
    ranking: await rankingOf(p.counted, version.recipe, d),
  }
  if (opts.dryRun) return result

  // Oldest first. The first replace also clears the saved Overalls of this version for every later
  // game, so the fill after the loop rebuilds them from the start.
  for (const id of p.matchIds) {
    await d.replaceGameScores(version.id, id, p.rowsByMatch.get(id) ?? [])
  }
  result.overallsSaved = await fillOveralls(version, opts.titleId, d)

  if (opts.newVersion) {
    await d.activateSkillVersion(version.id)
    // The worker stored games under the old version while this ran: store them under the new one.
    const known = new Set(p.matchIds)
    const now = await d.listTitleSkaters(opts.titleId)
    const late = [...new Set(now.map((s) => s.matchId))].filter((id) => !known.has(id))
    for (const id of late) await storeGameSkill(id, d)
    result.lateGames = late.length
    if (late.length > 0) await updateOveralls(opts.titleId, d)
  }
  return result
}
