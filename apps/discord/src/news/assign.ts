import {
  FEATURE_REPORTER,
  REPORTER_IDS,
  likelyReplyPair,
  mulberry32,
  takeCritics,
  weightedPick,
  type BuzzPlan,
  type FeatureKind,
  type GameArticleKind,
  type NewsFacts,
  type NewsGameFacts,
  type NewsTake,
  type NewsTopFact,
  type ReporterId,
} from '@eanhl/db/news'
import { classifyNight, type GameSituation, type NightSituation } from './situation.ts'

/**
 * What an item was, for the rotation queues (spec §12.4): the first post of a
 * game is its `recap`; a later post is a `reaction`; a night article is a
 * `night` recap; a big game's article is a `game` article (C3a.8); a weekly
 * piece is a `feature`. Each kind has its own queue.
 */
export type ActivityKind = 'recap' | 'reaction' | 'night' | 'game' | 'feature'

/** Items the desk already wrote (live or test), for the frequency limits and the queues. */
export type Activity = {
  reporter: ReporterId
  night: string | null
  createdAt: Date
  kind: ActivityKind
  /** A reply's target reporter (C3a.8: a pair used recently weighs less); absent otherwise. */
  replyTo?: ReporterId | null
}[]

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Reporters who are retired for good (June Halberd, cut 2026-11-29). They are never picked, never
 * answer and are never asked, whether or not a `news_reporter_switch` row exists. Their old posts
 * and their reporter page stay as history, so they stay in `REPORTERS` and `REPORTER_IDS`.
 */
export const RETIRED_REPORTERS: readonly ReporterId[] = ['halberd']

/** True when `r` is retired for good. */
export const isRetired = (r: ReporterId): boolean => RETIRED_REPORTERS.includes(r)

/** The switched-off list plus the retired reporters (no duplicates): what every picker excludes. */
export function withRetired(disabled: readonly ReporterId[]): ReporterId[] {
  return [...new Set<ReporterId>([...disabled, ...RETIRED_REPORTERS])]
}

/**
 * The reporters who fit each game. The list order breaks ties in the queue
 * (rev 2: Gord Pettibone fits the losses, Lyle Bergstrom the big games).
 */
export const GAME_PREFERENCE: Record<GameSituation, readonly ReporterId[]> = {
  ot_win: ['vale', 'barlow', 'bergstrom', 'rink'],
  ot_loss: ['mercer', 'barlow', 'quill', 'pettibone'],
  blowout_loss: ['mercer', 'quill', 'voss', 'pettibone'],
  goalie_steal: ['voss', 'quill', 'bergstrom', 'vale', 'rink'],
  // C3a.8: Vale writes about more than overtime games.
  quiet_win: ['quill', 'barlow', 'vale'],
  routine_win: ['barlow', 'quill', 'vale'],
  loss: ['barlow', 'mercer', 'quill', 'pettibone'],
}

export const NIGHT_PREFERENCE: Record<NightSituation, readonly ReporterId[]> = {
  sweep: ['vale', 'barlow', 'bergstrom'],
  winning: ['barlow', 'bergstrom', 'voss'],
  even: ['quill', 'mercer'],
  losing: ['quill', 'barlow', 'pettibone'],
  winless: ['mercer', 'barlow', 'pettibone'],
  single: ['barlow', 'quill', 'voss'],
}

/** Always allowed, so every pick ends with someone. */
export const FALLBACK: readonly ReporterId[] = ['barlow', 'quill', 'bergstrom']

/** The weekly feature rotation without Father Rink (spec §12.3). */
const FEATURE_ROTATION: readonly FeatureKind[] = ['trend', 'spotlight', 'notes', 'bigpicture']

/**
 * Dex Mercer: at most 1 item per night and 3 per 7 days. Father Rink: 1 per
 * 14 days. Others: always. `historic` waives both limits (spec §5.2).
 */
export function isAllowed(
  r: ReporterId,
  now: Date,
  night: string | null,
  activity: Activity,
  historic = false,
): boolean {
  if (historic) return true
  if (r === 'mercer') {
    const mine = activity.filter((a) => a.reporter === 'mercer')
    if (night !== null && mine.some((a) => a.night === night)) return false
    const weekAgo = now.getTime() - 7 * DAY_MS
    return mine.filter((a) => a.createdAt.getTime() > weekAgo).length < 3
  }
  if (r === 'rink') {
    const cutoff = now.getTime() - 14 * DAY_MS
    return !activity.some((a) => a.reporter === 'rink' && a.createdAt.getTime() > cutoff)
  }
  return true
}

/** When `r` last wrote an item of `kind`; -Infinity when never (never = oldest). */
function lastOf(r: ReporterId, kind: ActivityKind, activity: Activity): number {
  let last = -Infinity
  for (const a of activity) {
    if (a.reporter === r && a.kind === kind) last = Math.max(last, a.createdAt.getTime())
  }
  return last
}

/**
 * The queue (spec §12.4): among the allowed fitting reporters, the one whose
 * last item of `kind` is oldest; a tie goes to the earlier one in the list.
 * When no fitting reporter is allowed, the same rule runs over the fallback.
 */
function pickFromQueue(
  list: readonly ReporterId[],
  kind: ActivityKind,
  now: Date,
  night: string | null,
  activity: Activity,
  exclude: readonly ReporterId[],
  historic = false,
): ReporterId {
  for (const pool of [list, FALLBACK, REPORTER_IDS]) {
    let best: ReporterId | null = null
    let bestAt = Infinity
    for (const r of pool) {
      if (isRetired(r) || exclude.includes(r) || !isAllowed(r, now, night, activity, historic))
        continue
      const at = lastOf(r, kind, activity)
      if (best === null || at < bestAt) {
        best = r
        bestAt = at
      }
    }
    if (best !== null) return best
  }
  throw new Error('news assign: no reporter available')
}

/**
 * The recap post (post 1) goes to the fitting reporter whose last recap is
 * oldest. Father Rink is kept for nights and features: never on a game's
 * post list, except on a historic game (C3a.8).
 */
export function assignRecap(
  s: GameSituation,
  now: Date,
  night: string,
  activity: Activity,
  historic = false,
  disabled: readonly ReporterId[] = [],
): ReporterId {
  const list = GAME_PREFERENCE[s].filter((r) => historic || r !== 'rink')
  const exclude = historic ? disabled : [...disabled, 'rink' as const]
  return pickFromQueue(list, 'recap', now, night, activity, exclude, historic)
}

/**
 * Angles of the extra posts (spec §12.14: "a player, a number, a reply, a
 * joke, the big picture"; C3a.8 adds `history`, `counterpoint`, `mode` and a
 * reporter `take`, so a historic game's 8 extra posts never share an angle).
 * `reply` and `counterpoint` answer an earlier post of the game.
 */
export const POST_ANGLES = [
  'player',
  'number',
  'reply',
  'joke',
  'big picture',
  'history',
  'counterpoint',
  'mode',
  'take',
] as const
export type PostAngle = 'recap' | (typeof POST_ANGLES)[number]

/** What each angle asks of the post (the prompt's words). */
export const ANGLE_TEXT: Record<PostAngle, string> = {
  recap:
    'the recap: the result and the score, who scored for the Boogeymen, and exactly one key number besides the score',
  player: "one player's night, from his line on the sheet",
  number: 'one number on the sheet and what it says',
  reply: 'a reply to the post named below: argue with one number from the sheet',
  joke: 'a joke or a quip about the game, built on one fact from the sheet',
  'big picture':
    'the big picture: what the game means for the season, from the record, streak or norms',
  history: 'history: a record, a streak, a rematch or a milestone on the sheet',
  counterpoint:
    'a counterpoint to the post named below: the other side of the same game, with a number',
  mode: "the game mode: the reporter's opinion of 3s or 6s, tied to this game's numbers; the post stays about this game only and draws no rule or lesson about the mode",
  take: "the reporter's take on a player (listed below), backed by the take's data angle",
}

/** Angles each reporter is good at: they weigh 2x in the draw. */
const ANGLE_FIT: Record<ReporterId, readonly PostAngle[]> = {
  barlow: ['number', 'counterpoint'],
  voss: ['player', 'big picture'],
  mercer: ['counterpoint', 'reply', 'take'],
  halberd: ['number', 'reply'],
  vale: ['joke', 'player', 'mode'],
  quill: ['number', 'counterpoint', 'reply'],
  rink: ['history', 'big picture'],
  pettibone: ['joke', 'take', 'mode'],
  bergstrom: ['big picture', 'mode', 'history'],
}

/** Draw weights (Claude's call, spec §12.11). */
export const PAIR_WEIGHT_RELATIONSHIP = 3
export const PAIR_WEIGHT_RECENT = 0.2
/** A pair is "recent" when it is among this many latest replies. */
export const RECENT_REPLY_PAIRS = 6
/** A reporter who fits the game's situation weighs this much more for an extra post. */
export const FIT_WEIGHT = 2
/** Vale writes about more than overtime games (spec §12.12-8). */
export const VALE_WEIGHT = 1.5

/** One post of a game: who writes it, from which angle, on which top fact. */
export interface PostAssignment {
  reporter: ReporterId
  angle: PostAngle
  /** The index of the earlier post this one answers (reply, counterpoint), else null. */
  replyTo: number | null
  /** The `topFacts` id this post builds on (one point per post: `pointKeys`), else null. */
  factId: string | null
  /** The due take this post may voice (angle `take`, critics only), else null. */
  takeId: number | null
  /**
   * The take this post pushes back on: its defender answers the critic's post
   * of this game (a reply), never voicing the take (C3a fix I4). Absent otherwise.
   */
  pushesBack?: number
}

/** Reply pairs among the latest `RECENT_REPLY_PAIRS` replies of the activity. */
export function recentPairs(activity: Activity): Set<string> {
  const replies = activity
    .filter((a) => a.replyTo !== undefined && a.replyTo !== null)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, RECENT_REPLY_PAIRS)
  return new Set(replies.map((a) => `${a.reporter}>${a.replyTo!}`))
}

/**
 * How much a reply from `from` to `to` weighs (spec §12.11). Cast v2: every direction among the
 * eight has a written line now, so the 3x goes to the pairs marked `likely` (`likelyReplyPair`).
 */
export function pairWeight(from: ReporterId, to: ReporterId, recent: ReadonlySet<string>): number {
  let w = likelyReplyPair(from, to) ? PAIR_WEIGHT_RELATIONSHIP : 1
  if (recent.has(`${from}>${to}`)) w *= PAIR_WEIGHT_RECENT
  return w
}

/** Team stats that are one point, whatever the side (shots for and against are "the shots"). */
const STAT_POINT: Record<string, string> = {
  shotsFor: 'shots',
  shotsAgainst: 'shots',
  hitsFor: 'hits',
  hitsAgainst: 'hits',
}
/** Words of a pattern fact ("the Boogeymen out-shot the opponent as usual") and their team stat. */
const PATTERN_POINT: readonly [RegExp, string][] = [
  [/time on attack/, 'timeOnAttack'],
  [/shot/, 'shots'],
  [/hit/, 'hits'],
  [/power play|penalt/, 'powerPlay'],
  [/faceoff/, 'faceoffs'],
  [/pass/, 'passPct'],
]

/**
 * The points a top fact makes (task 2026-12-24 angle rule). Two facts that share a key make one
 * point, so no two posts of a game get them: one player (or opponent, or AI goalie) per post, one
 * pay-vs-play story, one pair record, one team stat (a label and a pattern on the same stat), one
 * result line (blowout, shutout, surprise, a season-best score), one team streak. The keys come from the fact's `subject` and the stable
 * id shapes of the web's fact ranker (`apps/web/src/lib/news/rank-facts.ts`); an id they do not know
 * is its own point.
 */
export function pointKeys(f: NewsTopFact): string[] {
  const keys: string[] = []
  if (f.subject !== null) keys.push(`who:${f.subject}`)
  const part = f.id.replace(/^g\d+:/, '')
  const label = /^label:(\w+)$/.exec(part)
  const pattern = /^pattern:(.*)$/.exec(part)
  if (/(^|:)pay:|^contracts:|(^|:)contract-year$/.test(part)) keys.push('contracts')
  else if (part.startsWith('chemistry:')) keys.push('chemistry')
  else if (label !== null) keys.push(`stat:${STAT_POINT[label[1]!] ?? label[1]!}`)
  else if (pattern !== null) {
    const hit = PATTERN_POINT.find(([re]) => re.test(pattern[1]!))
    keys.push(hit === undefined ? `pattern:${pattern[1]!}` : `stat:${hit[1]}`)
  } else if (
    /^(blowout|shutout|surprise|result:\w+|ended-early)$/.test(part) ||
    /^team:(most goals in|biggest|worst) /.test(part)
  ) {
    keys.push('result')
  } else if (/^team:longest |^thread:(winning|losing)-streak@/.test(part)) keys.push('streak')
  else if (part.startsWith('night:')) keys.push('night')
  if (keys.length === 0) keys.push(`fact:${f.id}`)
  return keys
}

/**
 * For each post, the top facts on its point that no post was given (the same player, the same pay
 * story...): they are that post's alone, so no other post repeats its point. In post order; an empty
 * list for a post without a fact. A fact goes to the first post whose point it shares.
 */
export function samePointFacts(
  facts: Pick<NewsFacts, 'topFacts'>,
  posts: readonly Pick<PostAssignment, 'factId'>[],
): string[][] {
  const assigned = new Set(posts.flatMap((p) => (p.factId === null ? [] : [p.factId])))
  const taken = new Set<string>()
  return posts.map((p) => {
    const own = facts.topFacts.find((f) => f.id === p.factId)
    if (own === undefined) return []
    const keys = new Set(pointKeys(own))
    const out = facts.topFacts
      .filter(
        (f) => !assigned.has(f.id) && !taken.has(f.id) && pointKeys(f).some((k) => keys.has(k)),
      )
      .map((f) => f.id)
    for (const id of out) taken.add(id)
    return out
  })
}

/**
 * The posts of one game (C3a.8): post 1 is the recap (rotation queue), posts
 * 2..N are distinct reporters drawn with weights (fit for the situation 2x,
 * Vale 1.5x), each with its own angle and a top fact on its own point (`pointKeys`); a reply or counterpoint
 * answers an earlier post, its target drawn by pair weights (relationship
 * 3x, a pair used recently 0.2x). Mercer and Rink limits hold, except on a
 * historic game (all nine post); Rink is on a game's list only when historic.
 * A due take whose critic is drawn gives that post the `take` angle; its
 * defender, when drawn later, replies to that post (C3a fix I4). Seeded
 * from the match id, so a rerun gives the same posts.
 */
export function assignGamePosts(args: {
  game: NewsGameFacts
  facts: NewsFacts
  situation: GameSituation
  plan: Pick<BuzzPlan, 'level' | 'posts'>
  now: Date
  night: string
  activity: Activity
  /** Takes due on the sheet's players (`dueTakes`). */
  takes?: readonly NewsTake[]
  /** Reporters who may not write (benched); never empties the cast. */
  disabled?: readonly ReporterId[]
}): PostAssignment[] {
  const { game, situation, plan, now, night, activity } = args
  const historic = plan.level === 'historic'
  const disabled = args.disabled ?? []
  const rng = mulberry32((game.matchId * 2654435761) >>> 0)
  // One point per post (task 2026-12-24 angle rule): the next top fact whose point no earlier post
  // has; none left ⇒ null (the post finds its own point on the sheet), never a used point again.
  const usedPoints = new Set<string>()
  const nextFact = (): string | null => {
    const f = args.facts.topFacts.find((x) => !pointKeys(x).some((k) => usedPoints.has(k)))
    if (f === undefined) return null
    for (const k of pointKeys(f)) usedPoints.add(k)
    return f.id
  }

  const recap = assignRecap(situation, now, night, activity, historic, disabled)
  const posts: PostAssignment[] = [
    { reporter: recap, angle: 'recap', replyTo: null, factId: nextFact(), takeId: null },
  ]
  const fits = GAME_PREFERENCE[situation]
  const pool = REPORTER_IDS.filter(
    (r) =>
      r !== recap &&
      !isRetired(r) &&
      !disabled.includes(r) &&
      (historic || r !== 'rink') &&
      isAllowed(r, now, night, activity, historic),
  )
  const usedAngles = new Set<PostAngle>()
  const recent = recentPairs(activity)
  const takes = [...(args.takes ?? [])]
  const voiced: { take: NewsTake; index: number }[] = []
  const want = Math.min(plan.posts, 1 + pool.length)
  while (posts.length < want) {
    const remaining = pool.filter((r) => !posts.some((p) => p.reporter === r))
    const reporter = weightedPick(
      remaining.map(
        (r) => [r, (fits.includes(r) ? FIT_WEIGHT : 1) * (r === 'vale' ? VALE_WEIGHT : 1)] as const,
      ),
      rng,
    )
    // Only a critic voices a take; its defender answers the critic's post (C3a fix I4).
    const take = takes.find((t) => takeCritics(t).includes(reporter))
    const defended = voiced.find((v) => v.take.defender === reporter)
    let angle: PostAngle
    let replyTo: number | null = null
    let pushesBack: number | undefined
    if (take !== undefined && !usedAngles.has('take')) {
      angle = 'take'
    } else if (defended !== undefined) {
      angle = !usedAngles.has('reply')
        ? 'reply'
        : !usedAngles.has('counterpoint')
          ? 'counterpoint'
          : 'reply'
      replyTo = defended.index
      pushesBack = defended.take.id
    } else {
      const open = POST_ANGLES.filter((a) => a !== 'take' && !usedAngles.has(a))
      angle =
        open.length === 0
          ? 'reply'
          : weightedPick(
              open.map((a) => [a, ANGLE_FIT[reporter].includes(a) ? 2 : 1] as const),
              rng,
            )
    }
    usedAngles.add(angle)
    if (replyTo === null && (angle === 'reply' || angle === 'counterpoint')) {
      replyTo = weightedPick(
        posts.map((p, i) => [i, pairWeight(reporter, p.reporter, recent)] as const),
        rng,
      )
    }
    const takeId = angle === 'take' && take !== undefined ? take.id : null
    if (takeId !== null) {
      takes.splice(takes.indexOf(take!), 1)
      voiced.push({ take: take!, index: posts.length })
    }
    posts.push({
      reporter,
      angle,
      replyTo,
      factId: angle === 'take' ? null : nextFact(),
      takeId,
      ...(pushesBack === undefined ? {} : { pushesBack }),
    })
  }
  return posts
}

/** Who writes a big game's articles (spec §12.18-1): queue + fit. */
export const GAME_STORY_PREFERENCE: Record<GameSituation, readonly ReporterId[]> = {
  ot_win: ['vale', 'barlow', 'bergstrom'],
  ot_loss: ['barlow', 'quill', 'mercer'],
  blowout_loss: ['barlow', 'quill', 'mercer'],
  goalie_steal: ['barlow', 'voss', 'bergstrom'],
  quiet_win: ['barlow', 'quill', 'bergstrom'],
  routine_win: ['barlow', 'vale', 'bergstrom'],
  loss: ['barlow', 'quill', 'mercer'],
}
const SPOTLIGHT_WRITERS: readonly ReporterId[] = ['voss', 'bergstrom', 'barlow']
const COLUMN_WRITERS: readonly ReporterId[] = ['bergstrom', 'mercer', 'pettibone', 'quill', 'rink']

/**
 * The writers of a big game's articles, distinct, from the `game` queue among
 * the reporters who fit (a game story: the beat and analysis desks; a
 * spotlight: Voss first; a column: the columnists, Rink when his limit allows
 * or the game is historic).
 */
export function assignGameArticles(args: {
  kinds: readonly GameArticleKind[]
  situation: GameSituation
  historic: boolean
  now: Date
  night: string
  activity: Activity
  disabled?: readonly ReporterId[]
}): { kind: GameArticleKind; reporter: ReporterId }[] {
  const out: { kind: GameArticleKind; reporter: ReporterId }[] = []
  const disabled = args.disabled ?? []
  for (const kind of args.kinds) {
    const list =
      kind === 'game'
        ? GAME_STORY_PREFERENCE[args.situation]
        : kind === 'spotlight'
          ? SPOTLIGHT_WRITERS
          : COLUMN_WRITERS
    const exclude = [...disabled, ...out.map((o) => o.reporter)]
    const reporter = pickFromQueue(
      list,
      'game',
      args.now,
      args.night,
      args.activity,
      exclude,
      args.historic,
    )
    out.push({ kind, reporter })
  }
  return out
}

/**
 * The night recap: the night queue among the reporters who fit the night,
 * never the writer of the previous night recap. Father Rink keeps his own
 * trigger: a sweep or winless night of 4+ games is his when his 14-day limit
 * allows (he writes "now and then", so the queue would almost never reach him).
 */
export function assignNightRecap(
  facts: NewsFacts,
  now: Date,
  activity: Activity,
  disabled: readonly ReporterId[] = [],
): ReporterId {
  const situation = classifyNight(facts)
  const list = NIGHT_PREFERENCE[situation]
  let previous: { reporter: ReporterId; at: number } | null = null
  for (const a of activity) {
    if (a.kind !== 'night') continue
    const at = a.createdAt.getTime()
    if (previous === null || at >= previous.at) previous = { reporter: a.reporter, at }
  }
  const rinkNight = (situation === 'sweep' || situation === 'winless') && facts.games.length >= 4
  if (
    rinkNight &&
    !disabled.includes('rink') &&
    previous?.reporter !== 'rink' &&
    isAllowed('rink', now, facts.key, activity)
  ) {
    return 'rink'
  }
  try {
    return pickFromQueue(
      list,
      'night',
      now,
      facts.key,
      activity,
      previous === null ? disabled : [...disabled, previous.reporter],
    )
  } catch (err: unknown) {
    // Only the previous writer is left (the others are benched): he writes again.
    if (previous === null) throw err
    return pickFromQueue(list, 'night', now, facts.key, activity, disabled)
  }
}

/**
 * The next weekly feature kind: trend → spotlight → notes → bigpicture, then
 * Father Rink's column as every 5th feature when he is allowed (else trend
 * again), then trend. No previous feature ⇒ trend.
 */
export function nextFeatureKind(last: FeatureKind | null, rinkAllowed: boolean): FeatureKind {
  if (last === null || last === 'rink') return 'trend'
  if (last === 'bigpicture') return rinkAllowed ? 'rink' : 'trend'
  return FEATURE_ROTATION[FEATURE_ROTATION.indexOf(last) + 1]!
}

/** The kind and the writer of the next weekly feature. */
export function assignFeature(
  lastKind: FeatureKind | null,
  now: Date,
  activity: Activity,
  disabled: readonly ReporterId[] = [],
): { kind: FeatureKind; reporter: ReporterId } {
  const rinkAllowed = isAllowed('rink', now, null, activity) && !disabled.includes('rink')
  // A benched writer's kind is skipped: the rotation moves on to the next kind.
  let from = lastKind
  for (let i = 0; i < 6; i++) {
    const kind = nextFeatureKind(from, rinkAllowed)
    if (!disabled.includes(FEATURE_REPORTER[kind]))
      return { kind, reporter: FEATURE_REPORTER[kind] }
    from = kind
  }
  throw new Error('news assign: no feature writer is switched on')
}

/**
 * The prediction the new feature must judge (spec §12.6: "last week's
 * prediction"): the last feature's prediction only when that feature covered
 * the week right before `weekStart`. After a week without games the old
 * prediction was about a week that was never played, so there is none.
 */
export function predictionToJudge(
  weekStart: string,
  last: { prediction: string | null; weekStart: string | null } | null,
): string | null {
  if (last === null || last.prediction === null || last.weekStart === null) return null
  const [y, m, d] = weekStart.split('-').map(Number)
  const previous = new Date(Date.UTC(y!, m! - 1, d! - 7)).toISOString().slice(0, 10)
  return last.weekStart === previous ? last.prediction : null
}
