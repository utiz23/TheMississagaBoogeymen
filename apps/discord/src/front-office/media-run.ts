import { REPORTERS, REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import type { FoSettings } from '@eanhl/db/front-office'
import { isRetired } from '../news/assign.ts'
import { sendBotMessage, type BotMessage } from '../bot-rest.ts'
import type { ModelCall } from '../news/writer.ts'
import type { FoConfig, FoMediaConfig } from './config.ts'
import { createTargetCheck, restParentOf, type FoDiscordOps, type ParentOf } from './discord-ops.ts'
import {
  MEDIA_ANGLES,
  MEDIA_SPEAKERS,
  REFUSAL_TEXT,
  planScene,
  type MediaAngle,
  type MediaFacts,
  type MediaSpeaker,
  type SceneRequest,
} from './media-scene.ts'
import type { MediaStore } from './media-store.ts'
import { writeScene, type SceneLine, type SceneResult } from './media-writer.ts'
import type { FoPassStep } from './service.ts'
import type { FoCall, SpendVerdict } from './spend.ts'
import { FO_VOICES } from './voices.ts'

/**
 * Media scenes, the running part (task press-fo-media): the poster, the GM's `/media` command and
 * the automatic rule. Behind `FO_MEDIA_MODE` (config.ts): `off` does nothing at all; `trial` posts
 * only in the test channel; `live` only with a live front office.
 *
 * MANUAL: `/media who topic [reporter] [player] [angle]`, the GM only (the operator's user id, in
 * trial and in live). The topic is the GM's brief: the reporter gets its idea, never its words.
 *
 * AUTOMATIC (one poll step, behind `talks_on` like the rest of the front office):
 * - at most ONE scene per game night, `NIGHT_DONE_MS` after the night's last game (after the press
 *   work of the night) and at most `NIGHT_MAX_AGE_MS` after it. A Club Finals moment: Hal. Else the
 *   angle rotates (a member away: Bunk; a rumour: Ray; the night: Bunk), never the angle of the
 *   last scene twice in a row.
 * - at most ONE scene per Edmonton day after a contract event (a signing, a deadline deal, talks
 *   that ended): Ray.
 * A marker (an audit row) is written once the scene is written and before it is posted: a night or
 * a day is never posted twice, also after a restart. A post that fails is not tried again.
 *
 * A "Leave me out" player is never picked and never in a scene. Logs name ids and reasons, never
 * a line of the scene.
 */

export const NIGHT_DONE_MS = 3 * 3_600_000
export const NIGHT_MAX_AGE_MS = 20 * 3_600_000
export const CONTRACT_WINDOW_MS = 24 * 3_600_000
/** The automatic rule looks at the data at most this often. */
export const MEDIA_CHECK_EVERY_MS = 5 * 60_000
/** Wait between two posts of a scene (it reads like a scene, not a dump). */
export const MEDIA_POST_GAP_MS = 4_000

const EDMONTON = 'America/Edmonton'
const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** A stable number from a text (picks a reporter, a player, an angle). */
export function seedOf(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function edmontonDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: EDMONTON }).format(d)
}

// ── posting ──────────────────────────────────────────────────────────────────

export interface ReporterSender {
  send(reporter: ReporterId, channelId: string, msg: BotMessage): Promise<string>
  /** A thread a scene just started under the media channel: posts there need no parent read. */
  remember(threadId: string): void
}

/**
 * The reporters' sender: each reporter's own token, REST only, and the channel lock of the front
 * office (the media channel or a thread under it; anything else throws before a send).
 */
export function createReporterSender(args: {
  tokens: Partial<Record<ReporterId, string>>
  channelId: string
  parentOf?: ParentOf
  fetchImpl?: typeof fetch
}): ReporterSender {
  const fetchImpl = args.fetchImpl ?? fetch
  const anyToken = Object.values(args.tokens)[0] ?? ''
  const targets = createTargetCheck(
    args.channelId,
    args.parentOf ?? restParentOf(anyToken, fetchImpl),
  )
  return {
    async send(reporter, channelId, msg) {
      const token = args.tokens[reporter]
      if (token === undefined) throw new Error(`media: no token for reporter ${reporter}`)
      await targets.check(channelId)
      return sendBotMessage(token, channelId, msg, fetchImpl)
    },
    remember: (threadId) => targets.remember(threadId),
  }
}

export interface MediaPoster {
  foOps: Pick<FoDiscordOps, 'send' | 'thread'>
  reporters: ReporterSender
  channelId: string
  sleep: (ms: number) => Promise<void>
  gapMs?: number
}

const message = (content: string): BotMessage => ({ content, allowed_mentions: { parse: [] } })

/**
 * Posts a written scene: the first question in the channel (by the reporter), a thread on it
 * (started by the front office speaker), the rest in the thread. Throws on a failed post.
 */
export async function postScene(
  p: MediaPoster,
  scene: { title: string; lines: readonly SceneLine[] },
): Promise<{ threadId: string }> {
  const [first, ...rest] = scene.lines
  const speaker = scene.lines.find((l) => l.role === 'fo')
  if (first === undefined || first.role !== 'reporter' || speaker === undefined)
    throw new Error('media: a scene starts with a question and has an answer')
  const head = await p.reporters.send(first.bot as ReporterId, p.channelId, message(first.text))
  const threadId = await p.foOps.thread(
    speaker.bot as MediaSpeaker,
    p.channelId,
    head,
    scene.title.slice(0, 100),
  )
  p.reporters.remember(threadId)
  for (const l of rest) {
    await p.sleep(p.gapMs ?? MEDIA_POST_GAP_MS)
    if (l.role === 'reporter')
      await p.reporters.send(l.bot as ReporterId, threadId, message(l.text))
    else await p.foOps.send(l.bot as MediaSpeaker, threadId, message(l.text))
  }
  return { threadId }
}

// ── the runtime ──────────────────────────────────────────────────────────────

export interface MediaCommandOptions {
  who?: string
  topic?: string
  reporter?: string
  player?: string
  angle?: string
}

export interface MediaRuntimeDeps {
  media: FoMediaConfig
  gmUserId: string
  store: MediaStore
  call: ModelCall
  gate: (estimateUsd: number) => Promise<SpendVerdict>
  record: (call: FoCall) => Promise<number>
  /** Posts a written scene (`postScene` over the real ops). */
  post: (scene: { title: string; lines: readonly SceneLine[] }) => Promise<{ threadId: string }>
  log: (m: string) => void
  now: () => Date
}

export interface MediaRuntime {
  /** The `/media` command: a private reply. The scene runs after the reply. */
  onCommand(userId: string, opts: MediaCommandOptions): Promise<string>
  /** One automatic pass (the poll step). Never throws. */
  pass(settings: FoSettings): Promise<void>
  /** Resolves when the scene started by the last command is done (tests). */
  idle(): Promise<void>
}

export const MEDIA_OFF_TEXT = 'Media scenes are off (FO_MEDIA_MODE).'
export const MEDIA_GM_ONLY_TEXT = 'Only the GM can call a media scene.'
export const MEDIA_BUSY_TEXT = 'A scene is being written. Try again in a minute.'

export function createMediaRuntime(deps: MediaRuntimeDeps): MediaRuntime {
  const { store, log } = deps
  const reporters = REPORTER_IDS.filter(
    (id) => !isRetired(id) && deps.media.reporterTokens[id] !== undefined,
  )
  let busy = false
  let running: Promise<void> = Promise.resolve()
  let lastCheck = -Infinity

  const pickReporter = (seed: number): ReporterId | null =>
    reporters.length === 0 ? null : (reporters[seed % reporters.length] ?? null)

  async function names(): Promise<string[]> {
    try {
      return await store.rosterNames()
    } catch {
      return []
    }
  }

  /** Writes and posts one scene. `marker`: the claim key, written after the write and before the post. */
  async function run(req: SceneRequest, label: string, marker: string): Promise<SceneResult> {
    const result = await writeScene({
      req,
      call: deps.call,
      gate: deps.gate,
      record: deps.record,
      rosterNames: await names(),
    })
    if (!result.ok) {
      log(`[frontoffice] media ${label}: no scene (${result.why})`)
      return result
    }
    const posts = result.lines.length
    const summary = `scene ${label}: ${req.reporter} asks ${req.who}, angle ${req.angle}, ${String(posts)} posts`
    await store.addMarker(marker, summary)
    try {
      await deps.post(result)
      log(
        `[frontoffice] media ${label}: posted (${req.reporter} asks ${req.who}, ${req.angle}, ${String(posts)} posts)`,
      )
    } catch (err: unknown) {
      log(`[frontoffice] media ${label}: the post failed, not tried again (${reason(err)})`)
    }
    return result
  }

  function exclusive(job: () => Promise<unknown>): void {
    busy = true
    running = job()
      .then(() => undefined)
      .catch((err: unknown) => {
        log(`[frontoffice] media: ${reason(err)}`)
      })
      .finally(() => {
        busy = false
      })
  }

  async function factsFor(
    playerId: number | null,
    angle: MediaAngle,
    now: Date,
  ): Promise<MediaFacts> {
    const player = playerId === null ? null : await store.playerFacts(playerId, now)
    let night: MediaFacts['night'] = null
    let bigMoment: string | null = null
    if (angle === 'night' || angle === 'big_moment') {
      const n = await store.lastNight()
      if (n !== null) {
        night = {
          games: n.games,
          wins: n.wins,
          losses: n.losses,
          otl: n.otl,
          goalsFor: n.goalsFor,
          goalsAgainst: n.goalsAgainst,
        }
        bigMoment = await store.bigMoment(n.night)
      }
    }
    let contractEvent: MediaFacts['contractEvent'] = null
    if (angle === 'contract' && playerId !== null) {
      const ev = (await store.contractEvents(new Date(now.getTime() - 7 * 24 * 3_600_000))).find(
        (e) => e.playerId === playerId,
      )
      contractEvent = ev?.kind ?? null
    }
    return { player, night, bigMoment, contractEvent }
  }

  // ── manual ──
  async function onCommand(userId: string, o: MediaCommandOptions): Promise<string> {
    if (deps.media.mode === 'off') return MEDIA_OFF_TEXT
    if (userId !== deps.gmUserId) return MEDIA_GM_ONLY_TEXT
    const who = (o.who ?? '').trim().toLowerCase()
    if (who === 'dot') return REFUSAL_TEXT.dot_never
    if (!(MEDIA_SPEAKERS as readonly string[]).includes(who))
      return `Pick who answers: ${MEDIA_SPEAKERS.join(', ')}.`
    const angleRaw = (o.angle ?? 'open').trim().toLowerCase()
    if (!(MEDIA_ANGLES as readonly string[]).includes(angleRaw))
      return `Pick an angle: ${MEDIA_ANGLES.join(', ')}.`
    const angle = angleRaw as MediaAngle
    const now = deps.now()
    const seed = seedOf(`manual:${now.toISOString()}`)
    let reporter: ReporterId | null
    if (o.reporter !== undefined && o.reporter.trim() !== '') {
      const r = o.reporter.trim().toLowerCase() as ReporterId
      if (!(REPORTER_IDS as readonly string[]).includes(r)) return REFUSAL_TEXT.unknown_reporter
      if (isRetired(r)) return REFUSAL_TEXT.retired_reporter
      if (deps.media.reporterTokens[r] === undefined)
        return `${REPORTERS[r].name} has no bot token here (PRESS_TOKEN_${r.toUpperCase()}).`
      reporter = r
    } else reporter = pickReporter(seed)
    if (reporter === null) return MEDIA_OFF_TEXT
    let playerId: number | null = null
    if (o.player !== undefined && o.player.trim() !== '') {
      const p = await store.findPlayer(o.player)
      if (p === null) return 'No single player found by that name (gamertag or site name).'
      if (p.pressLevel === 'out') return REFUSAL_TEXT.press_out
      playerId = p.id
    }
    if (busy) return MEDIA_BUSY_TEXT
    const req: SceneRequest = {
      who: who as MediaSpeaker,
      angle,
      reporter,
      brief: (o.topic ?? '').slice(0, 1000),
      facts: await factsFor(playerId, angle, now),
      seed,
    }
    // Refusals of the plan (Hal off a big moment, Sully without a client) answer at once.
    const plan = planScene(req)
    if (!plan.ok) return REFUSAL_TEXT[plan.why]
    exclusive(() => run(req, 'manual', `manual:${now.toISOString()}`))
    const where = deps.media.mode === 'live' ? 'the live channel' : 'the test channel'
    return `Scene started: ${REPORTERS[reporter].name} asks ${FO_VOICES[req.who].name}. It posts in ${where} in a minute or two.`
  }

  // ── automatic ──
  async function contractScene(now: Date): Promise<boolean> {
    const events = await store.contractEvents(new Date(now.getTime() - CONTRACT_WINDOW_MS))
    const newest = events[0]
    if (newest === undefined) return false
    const marker = `contract:${edmontonDate(newest.at)}`
    if (await store.hasMarker(marker)) return false
    const order = { signed: 0, deadline: 1, talks_ended: 2 } as const
    for (const ev of [...events].sort((a, b) => order[a.kind] - order[b.kind])) {
      const row = await store.playerRow(ev.playerId)
      if (row === null || row.pressLevel === 'out') continue
      const seed = seedOf(marker)
      const reporter = pickReporter(seed)
      if (reporter === null) return false
      const facts = await factsFor(ev.playerId, 'contract', now)
      await run(
        {
          who: 'ray',
          angle: 'contract',
          reporter,
          brief: CONTRACT_BRIEF[ev.kind],
          facts: { ...facts, contractEvent: ev.kind },
          seed,
        },
        'contract',
        marker,
      )
      return true
    }
    // Every player of the day is "Leave me out": the day is spent, nothing is posted.
    await store.addMarker(marker, 'no scene: every player of the event asked to be left out')
    return false
  }

  async function nightScene(now: Date): Promise<void> {
    const n = await store.lastNight()
    if (n === null) return
    const age = now.getTime() - n.lastAt.getTime()
    if (age < NIGHT_DONE_MS || age > NIGHT_MAX_AGE_MS) return
    const marker = `night:${n.night}`
    if (await store.hasMarker(marker)) return
    const seed = seedOf(marker)
    const reporter = pickReporter(seed)
    if (reporter === null) return
    const base = { reporter, seed }

    if ((await store.bigMoment(n.night)) !== null) {
      const facts = await factsFor(null, 'big_moment', now)
      await run(
        { ...base, who: 'hal', angle: 'big_moment', brief: NIGHT_BRIEF.big_moment, facts },
        'night',
        marker,
      )
      return
    }

    const lastAngle = /angle (\w+)/.exec((await store.recentMarkers(1))[0] ?? '')?.[1] ?? ''
    const rotation: ('availability' | 'rumour' | 'night')[] = ['availability', 'rumour', 'night']
    const start = seed % rotation.length
    for (let i = 0; i < rotation.length; i++) {
      const angle = rotation[(start + i) % rotation.length]
      if (angle === undefined || angle === lastAngle) continue
      let playerId: number | null = null
      if (angle === 'availability') {
        playerId = await firstAllowed(await store.awayPlayers(now), ['full', 'easy'])
        if (playerId === null) continue
      } else if (angle === 'rumour') {
        const players = await store.nightPlayers(n.night)
        const turned =
          players.length === 0
            ? []
            : [...players.slice(seed % players.length), ...players.slice(0, seed % players.length)]
        playerId = await firstAllowed(turned, ['full'])
        if (playerId === null) continue
      }
      const who: MediaSpeaker = angle === 'rumour' ? 'ray' : 'bunk'
      const facts = await factsFor(playerId, angle, now)
      await run({ ...base, who, angle, brief: NIGHT_BRIEF[angle], facts }, 'night', marker)
      return
    }
  }

  async function firstAllowed(
    ids: readonly number[],
    levels: readonly ('full' | 'easy')[],
  ): Promise<number | null> {
    for (const id of ids) {
      const row = await store.playerRow(id)
      if (row !== null && (levels as readonly string[]).includes(row.pressLevel)) return id
    }
    return null
  }

  async function pass(settings: FoSettings): Promise<void> {
    if (deps.media.mode === 'off' || !settings.talksOn || busy) return
    const now = deps.now()
    if (now.getTime() - lastCheck < MEDIA_CHECK_EVERY_MS) return
    lastCheck = now.getTime()
    busy = true
    try {
      if (!(await contractScene(now))) await nightScene(now)
    } catch (err: unknown) {
      log(`[frontoffice] media pass: ${reason(err)}`)
    } finally {
      busy = false
    }
  }

  return { onCommand, pass, idle: () => running }
}

/** The automatic briefs (no number, no name: the facts carry those). */
const CONTRACT_BRIEF: Readonly<Record<'signed' | 'deadline' | 'talks_ended', string>> = {
  signed: 'The front office just signed this player. What does the deal mean for the club?',
  deadline: 'The deadline came and this player got the default deal. Where does that leave him?',
  talks_ended: 'The talks with this player ended without a deal. Where do things stand?',
}

const NIGHT_BRIEF: Readonly<Record<'availability' | 'rumour' | 'night' | 'big_moment', string>> = {
  availability:
    'This member has been away from games. When is he back? Is he missing more games than before?',
  rumour:
    'Float a small locker-room rumour about this player, inside the game. Label it as a rumour.',
  night: 'The last game night. What did the coach see?',
  big_moment: 'A big night for the club. The owner speaks.',
}

/** The poll step of the service. `resolve` gives null until the Discord side has started. */
export function mediaStep(resolve: () => MediaRuntime | null): FoPassStep {
  return {
    name: 'media',
    needs: 'talksOn',
    run: (s) => resolve()?.pass(s) ?? Promise.resolve(),
  }
}

/** The real poster for a config: the front office ops and the reporters, both locked to the media channel. */
export function mediaPosterFor(
  config: FoConfig,
  foOps: Pick<FoDiscordOps, 'send' | 'thread'>,
  sleep: (ms: number) => Promise<void>,
): MediaPoster | null {
  const m = config.media
  if (m === undefined || m.mode === 'off') return null
  return {
    foOps,
    reporters: createReporterSender({ tokens: m.reporterTokens, channelId: m.channelId }),
    channelId: m.channelId,
    sleep,
  }
}
