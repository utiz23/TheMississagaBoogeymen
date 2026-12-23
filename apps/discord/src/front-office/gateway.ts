import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  type Interaction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js'
import type { FoSettings, NegotiationRow } from '@eanhl/db/front-office'
import { REPORTERS, REPORTER_IDS } from '@eanhl/db/news'
import { isRetired } from '../news/assign.ts'
import { intentsRefused } from '../press/gateway.ts'
import type { MessageInput } from '../press/gateway.ts'
import { messageFromRaw } from '../press/replies-raw.ts'
import { FO_BOT_IDS, FO_BOT_NAMES, type FoBotId, type FoConfig } from './config.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import {
  createRateLimiter,
  createTurnLock,
  guardMessage,
  ignoredLine,
  type RateLimiter,
  type TurnLock,
} from './guards.ts'
import type { FoServiceStore } from './store.ts'
import { watchFoThreads } from './threads.ts'

/**
 * The front office's gateway side: five discord.js clients (Ray, Dot, Bunk, Hal, Sully), the slash
 * command `/deal` on Ray's application, and the routers that turn a command, a button or a thread
 * message into a call of a handler. The pure part (`routeFoCustomId`, `commandDefinitions`,
 * `createFoRouter`, `createFoMessageRouter`) is tested; the discord.js glue under it only
 * converts. Messages go out over REST (discord-ops.ts); the clients receive.
 *
 * Only Ray reads messages (Guilds, GuildMessages, Message Content). The other four have Guilds
 * only. Discord allows 3 seconds for a first response, so every handler is run after a private
 * "thinking" reply. No error leaves a router: it is logged (`[frontoffice] ...`) and the user gets
 * FAILED_TEXT. Nothing in this file logs message text.
 */

export const FAILED_TEXT = 'Something went wrong. Try again.'
export const CLOSED_TEXT = 'The front office is closed right now.'
export const TRIAL_TEXT = 'The front office is in trial. Only the operator can use it now.'
export const MEMBERS_TEXT = 'The front office is for team members.'
export const NOT_OPEN_TEXT = 'The front office is not open for this yet.'
export const MENU_TEXT = 'The front office. What do you want?'

// ── Custom ids ───────────────────────────────────────────────────────────────

export const MENU_ACTIONS = ['open', 'dot', 'check', 'agent'] as const
export type MenuAction = (typeof MENU_ACTIONS)[number]

/** A front office custom id, parsed. Ids and versions are positive. */
export type FoRoute =
  | { kind: 'menu'; action: MenuAction }
  | { kind: 'accept'; talkId: number; version: number; hash8: string }
  | { kind: 'notyet'; talkId: number; version: number }
  | { kind: 'pick'; talkId: number; seq: number; seasons: number }
  | { kind: 'goal'; goalId: number }
  | { kind: 'dot'; playerId: number }
  | { kind: 'story'; action: 'post' | 'skip'; draftId: number }

const ID_RE = /^[1-9][0-9]{0,14}$/
const VERSION_RE = /^[1-9][0-9]{0,5}$/
const HASH8_RE = /^[0-9a-f]{8}$/
const SEASONS_RE = /^[1-7]$/

/**
 * `fo:menu:<open|dot|check|agent>`, `fo:accept:<talk>:<version>:<hash8>` or
 * `fo:notyet:<talk>:<version>`, `fo:pick:<talk>:<options post number>:<seasons>` (one of the two deals
 * of an offer post), `fo:goal:<goal id>` (a goal's Accept) or `fo:dot:<player>` (a
 * teammate button of "Ask Dot") or `fo:story:<post|skip>:<draft>` (a story draft's DM button);
 * anything else is null (never a guess).
 */
export function routeFoCustomId(customId: string): FoRoute | null {
  const parts = customId.split(':')
  const [prefix, kind, ...rest] = parts
  if (prefix !== 'fo' || kind === undefined) return null
  if (kind === 'menu') {
    const action = MENU_ACTIONS.find((a) => a === rest[0])
    return rest.length === 1 && action !== undefined ? { kind, action } : null
  }
  if (kind === 'accept') {
    const [talk = '', version = '', hash = ''] = rest
    if (rest.length !== 3 || !ID_RE.test(talk) || !VERSION_RE.test(version)) return null
    if (!HASH8_RE.test(hash)) return null
    return { kind, talkId: Number(talk), version: Number(version), hash8: hash }
  }
  if (kind === 'dot') {
    const [player = ''] = rest
    if (rest.length !== 1 || !ID_RE.test(player)) return null
    return { kind, playerId: Number(player) }
  }
  if (kind === 'notyet') {
    const [talk = '', version = ''] = rest
    if (rest.length !== 2 || !ID_RE.test(talk) || !VERSION_RE.test(version)) return null
    return { kind, talkId: Number(talk), version: Number(version) }
  }
  if (kind === 'pick') {
    const [talk = '', seq = '', seasons = ''] = rest
    if (rest.length !== 3 || !ID_RE.test(talk) || !VERSION_RE.test(seq)) return null
    if (!SEASONS_RE.test(seasons)) return null
    return { kind, talkId: Number(talk), seq: Number(seq), seasons: Number(seasons) }
  }
  if (kind === 'story') {
    const [action = '', draft = ''] = rest
    if (rest.length !== 2 || !ID_RE.test(draft)) return null
    if (action !== 'post' && action !== 'skip') return null
    return { kind, action, draftId: Number(draft) }
  }
  if (kind === 'goal') {
    const [goal = ''] = rest
    if (rest.length !== 1 || !ID_RE.test(goal)) return null
    return { kind, goalId: Number(goal) }
  }
  return null
}

export const menuId = (action: MenuAction): string => `fo:menu:${action}`
export const acceptId = (talkId: number, version: number, hash8: string): string =>
  `fo:accept:${String(talkId)}:${String(version)}:${hash8}`
export const notYetId = (talkId: number, version: number): string =>
  `fo:notyet:${String(talkId)}:${String(version)}`
export const dotId = (playerId: number): string => `fo:dot:${String(playerId)}`
/** The "Take N seasons" button of an offer post: the talk, which options post it is, the term. */
export const pickId = (talkId: number, seq: number, seasons: number): string =>
  `fo:pick:${String(talkId)}:${String(seq)}:${String(seasons)}`

/** The Accept button of a season goal pitch (F10). */
export const goalAcceptId = (goalId: number): string => `fo:goal:${String(goalId)}`

const BUTTON = 2
const ROW = 1
const PRIMARY = 1
const SECONDARY = 2

/** The `/deal` menu: four buttons in one row (design 6.1). Raw API JSON, no discord.js builder. */
export function menuComponents(): unknown[] {
  const labels: Record<MenuAction, string> = {
    open: 'Open talks',
    dot: 'Ask Dot',
    check: 'Check my deal',
    agent: 'Talk to my agent',
  }
  return [
    {
      type: ROW,
      components: MENU_ACTIONS.map((a) => ({
        type: BUTTON,
        style: a === 'open' ? PRIMARY : SECONDARY,
        label: labels[a],
        custom_id: menuId(a),
      })),
    },
  ]
}

const STRING_OPTION = 3

/**
 * The guild commands on Ray's application. Everyone sees `/deal`; the router checks the role.
 * `/media` (task press-fo-media) is registered only while media scenes are on; its handler lets
 * only the GM through.
 */
export function commandDefinitions(
  opts: { media: boolean } = { media: false },
): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const deal: RESTPostAPIChatInputApplicationCommandsJSONBody = {
    name: 'deal',
    description: 'Talk to the front office about your contract',
  }
  if (!opts.media) return [deal]
  const choices = (vs: readonly { name: string; value: string }[]) => vs.map((v) => ({ ...v }))
  return [
    deal,
    {
      name: 'media',
      description: 'GM only: a reporter questions the front office in public',
      options: [
        {
          type: STRING_OPTION,
          name: 'who',
          description: 'Who answers',
          required: true,
          choices: choices([
            { name: 'Ray (GM)', value: 'ray' },
            { name: 'Bunk (coach)', value: 'bunk' },
            { name: 'Sully (agent)', value: 'sully' },
            { name: 'Hal (owner, big moments only)', value: 'hal' },
          ]),
        },
        {
          type: STRING_OPTION,
          name: 'topic',
          description: 'Your brief for the reporter (an idea; it is never posted word for word)',
          required: true,
          max_length: 1000,
        },
        {
          type: STRING_OPTION,
          name: 'reporter',
          description: 'Who asks (default: picked)',
          required: false,
          choices: REPORTER_IDS.filter((id) => !isRetired(id)).map((id) => ({
            name: REPORTERS[id].name,
            value: id,
          })),
        },
        {
          type: STRING_OPTION,
          name: 'player',
          description: 'The player it is about (gamertag or site name)',
          required: false,
          max_length: 64,
        },
        {
          type: STRING_OPTION,
          name: 'angle',
          description: 'What it is about (default: open)',
          required: false,
          choices: choices([
            { name: 'Availability (LTIR, time away)', value: 'availability' },
            { name: 'Contract', value: 'contract' },
            { name: 'Rumour (made up, labelled)', value: 'rumour' },
            { name: 'The last game night', value: 'night' },
            { name: 'Big moment (Hal)', value: 'big_moment' },
            { name: 'Open (the brief only)', value: 'open' },
          ]),
        },
      ],
    },
  ]
}

// ── Access (who may use /deal and the buttons) ───────────────────────────────

export type Access = 'ok' | 'wrong_guild' | 'trial_gm_only' | 'no_role'

/**
 * Trial: only the operator. Live: the Chel role (the operator too). A command or button from
 * another server never passes. Pure.
 */
export function accessOf(
  config: FoConfig,
  who: { userId: string; roleIds: readonly string[]; guildId: string | null },
): Access {
  if (who.guildId !== config.guildId) return 'wrong_guild'
  if (who.userId === config.gmUserId) return 'ok'
  if (config.mode === 'trial') return 'trial_gm_only'
  return who.roleIds.includes(config.chelRoleId) ? 'ok' : 'no_role'
}

// ── Deps, handlers ───────────────────────────────────────────────────────────

export interface FoDeps {
  store: FoServiceStore
  ops: FoDiscordOps
  log: (m: string) => void
  now: () => Date
}

/** One reply to a command or a button: private text and optional buttons. */
export interface FoReply {
  text: string
  components?: unknown[]
}

export interface FoCtx {
  deps: FoDeps
  config: FoConfig
  userId: string
  settings: FoSettings
}

/** The button handlers. F9 supplies the real ones; the skeleton answers "not open yet". */
export interface FoHandlers {
  onMenu(ctx: FoCtx, action: MenuAction): Promise<FoReply>
  onAccept(ctx: FoCtx, route: Extract<FoRoute, { kind: 'accept' }>): Promise<FoReply>
  onNotYet(ctx: FoCtx, route: Extract<FoRoute, { kind: 'notyet' }>): Promise<FoReply>
  /** Talk v2: the "Take N seasons" button of an offer post. Absent: "not open yet". */
  onPick?(ctx: FoCtx, route: Extract<FoRoute, { kind: 'pick' }>): Promise<FoReply>
  /** F10: the Accept button of a season goal. Absent: "not open yet". Gated by `goals_on`, not `talks_on`. */
  onGoalAccept?(ctx: FoCtx, route: Extract<FoRoute, { kind: 'goal' }>): Promise<FoReply>
  /** A teammate button of "Ask Dot" (F9). */
  onDotPick?(ctx: FoCtx, route: Extract<FoRoute, { kind: 'dot' }>): Promise<FoReply>
  /** `/media` (task press-fo-media): the GM's scene. Its own switch (`FO_MEDIA_MODE`), not `talks_on`. */
  onMedia?(ctx: FoCtx, options: Readonly<Record<string, string>>): Promise<FoReply>
  /** A story draft's Post or Skip (story-drafts.ts). Sent in a DM: the handler checks the GM itself. */
  onStory?(ctx: FoCtx, route: Extract<FoRoute, { kind: 'story' }>): Promise<FoReply>
}

export const SKELETON_HANDLERS: FoHandlers = {
  onMenu: () => Promise.resolve({ text: NOT_OPEN_TEXT }),
  onAccept: () => Promise.resolve({ text: NOT_OPEN_TEXT }),
  onNotYet: () => Promise.resolve({ text: NOT_OPEN_TEXT }),
}

// ── The interaction router (pure over a port) ────────────────────────────────

export type FoInteractionInput =
  | {
      type: 'button'
      customId: string
      userId: string
      guildId: string | null
      roleIds: string[]
    }
  | {
      type: 'command'
      name: string
      userId: string
      guildId: string | null
      roleIds: string[]
      /** The string options of the command (`/media`). */
      options?: Record<string, string>
    }

/** The responses the router uses. Every reply is private (ephemeral). */
export interface FoInteractionPort {
  deferReply(): Promise<void>
  editReply(body: { content: string; components?: unknown[] }): Promise<void>
  followUp(text: string): Promise<void>
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * One router per process, shared by all five clients (a bot's own messages carry its buttons, so
 * any client can receive one). Every input is deferred privately, then: access (guild, trial,
 * role), then the switch (`talks_on` OFF answers CLOSED_TEXT), then the handler. Never throws.
 */
export function createFoRouter(args: {
  deps: FoDeps
  config: FoConfig
  handlers?: FoHandlers
  debug?: (m: string) => void
}): (input: FoInteractionInput, port: FoInteractionPort) => Promise<void> {
  const { deps, config, handlers: h = SKELETON_HANDLERS, debug = () => undefined } = args
  const ignored = new Set<string>()

  interface Plan {
    kind: string
    /**
     * The switch that must be ON (a goal press needs `goals_on`, everything else `talks_on`).
     * `none`: the command has its own switch (`/media`: `FO_MEDIA_MODE`).
     */
    needs?: 'goalsOn' | 'none'
    /** The handler checks who may use it (a DM has no guild): no access check here. */
    ownAccess?: true
    run: (ctx: FoCtx) => Promise<FoReply>
  }
  function plan(input: FoInteractionInput): Plan | null {
    if (input.type === 'command') {
      if (input.name === 'media') {
        const options = input.options ?? {}
        return {
          kind: 'media',
          needs: 'none',
          run: (ctx) =>
            h.onMedia === undefined
              ? Promise.resolve({ text: NOT_OPEN_TEXT })
              : h.onMedia(ctx, options),
        }
      }
      if (input.name !== 'deal') return null
      return {
        kind: 'deal',
        run: () => Promise.resolve({ text: MENU_TEXT, components: menuComponents() }),
      }
    }
    const r = routeFoCustomId(input.customId)
    if (r === null) return null
    switch (r.kind) {
      case 'menu':
        return { kind: `menu ${r.action}`, run: (ctx) => h.onMenu(ctx, r.action) }
      case 'accept':
        return { kind: 'accept', run: (ctx) => h.onAccept(ctx, r) }
      case 'notyet':
        return { kind: 'notyet', run: (ctx) => h.onNotYet(ctx, r) }
      case 'pick':
        return {
          kind: 'pick',
          run: (ctx) =>
            h.onPick === undefined ? Promise.resolve({ text: NOT_OPEN_TEXT }) : h.onPick(ctx, r),
        }
      case 'goal':
        return {
          kind: 'goal',
          needs: 'goalsOn',
          run: (ctx) =>
            h.onGoalAccept === undefined
              ? Promise.resolve({ text: NOT_OPEN_TEXT })
              : h.onGoalAccept(ctx, r),
        }
      case 'story':
        return {
          kind: `story ${r.action}`,
          needs: 'none',
          ownAccess: true,
          run: (ctx) =>
            h.onStory === undefined ? Promise.resolve({ text: NOT_OPEN_TEXT }) : h.onStory(ctx, r),
        }
      case 'dot':
        return {
          kind: 'dot',
          run: (ctx) =>
            h.onDotPick === undefined
              ? Promise.resolve({ text: NOT_OPEN_TEXT })
              : h.onDotPick(ctx, r),
        }
    }
  }

  return async (input, port) => {
    const p = plan(input)
    if (p === null) {
      const what =
        input.type === 'command'
          ? `command ${input.name}`
          : `button ${input.customId.split(':').slice(0, 2).join(':')}`
      if (!ignored.has(what)) {
        ignored.add(what)
        debug(`[frontoffice] ignored interaction: ${what}`)
      }
      return
    }
    let deferred = false
    let done = false
    try {
      await port.deferReply()
      deferred = true
      const access = p.ownAccess === true ? 'ok' : accessOf(config, input)
      if (access !== 'ok') {
        const text = access === 'trial_gm_only' ? TRIAL_TEXT : MEMBERS_TEXT
        deps.log(`[frontoffice] interaction ${p.kind}: refused (${access})`)
        await port.editReply({ content: text })
        done = true
        return
      }
      const settings = await deps.store.getSettings()
      if (p.needs !== 'none' && !settings[p.needs ?? 'talksOn']) {
        await port.editReply({ content: CLOSED_TEXT })
        done = true
        return
      }
      const reply = await p.run({ deps, config, userId: input.userId, settings })
      await port.editReply({
        content: reply.text,
        ...(reply.components === undefined ? {} : { components: reply.components }),
      })
      done = true
    } catch (err: unknown) {
      deps.log(`[frontoffice] interaction ${p.kind}: ${reason(err)}`)
      if (done) return
      try {
        if (deferred) await port.editReply({ content: FAILED_TEXT })
        else await port.followUp(FAILED_TEXT)
      } catch (err2: unknown) {
        deps.log(`[frontoffice] interaction ${p.kind}: error reply failed: ${reason(err2)}`)
      }
    }
  }
}

// ── The message router ───────────────────────────────────────────────────────

/** One message that passed every guard, for the turn handler (F9). */
export interface FoTurnMessage {
  talk: NegotiationRow
  userId: string
  messageId?: string
  /** The player's own words. The handler never stores or logs them (design 13). */
  text: string
  settings: FoSettings
}

export type FoMessageHandler = (deps: FoDeps, config: FoConfig, msg: FoTurnMessage) => Promise<void>

/** The skeleton's handler: the turn handler is not wired yet. It logs the thread id and nothing else. */
export const skeletonMessageHandler: FoMessageHandler = (deps, _config, msg) => {
  deps.log(
    `[frontoffice] thread ${msg.talk.threadId ?? '?'}: no turn handler yet, message not answered`,
  )
  return Promise.resolve()
}

/**
 * The message router. It ignores bots, other servers, non-plain and empty messages, and anything
 * outside a thread. A thread message is looked up as a talk; a thread that is not a talk (a press
 * thread, any other thread) is ignored with no further read. Then `guardMessage` (design 6.4),
 * then one turn at a time per talk. An ignored message leaves one log line: the thread id and the
 * reason, never text and never the sender. The handler gets the text only after every guard passed.
 * Never throws.
 */
export function createFoMessageRouter(args: {
  deps: FoDeps
  config: FoConfig
  handler?: FoMessageHandler
  debug?: (m: string) => void
  rate?: RateLimiter
  lock?: TurnLock
  /**
   * F10: a message in a thread that is not a talk. It answers true when the thread is a season
   * goal thread and the message was handled (or deliberately ignored); false means "not a goal
   * thread either". It runs only after the talk lookup found nothing.
   */
  goalMessages?: (input: MessageInput) => Promise<boolean>
  /** Called when the guard answers `frozen`: the one fixed note of a frozen talk (F9). */
  onFrozen?: (talk: NegotiationRow) => Promise<void>
}): (input: MessageInput) => Promise<void> {
  const { deps, config, handler = skeletonMessageHandler, debug = () => undefined } = args
  const rate = args.rate ?? createRateLimiter()
  const lock = args.lock ?? createTurnLock()
  return async (m) => {
    if (m.userIsBot || !m.isPlain || !m.inThread) return
    if (m.guildId !== config.guildId || m.text.trim() === '') return
    try {
      const talk = await deps.store.getNegotiationByThread(m.channelId)
      if (talk === null) {
        if (args.goalMessages !== undefined && (await args.goalMessages(m))) return
        // Most threads of the server are not talks: a debug line, not a log line.
        debug(ignoredLine(m.channelId, 'not_a_talk'))
        return
      }
      const senderPlayerId = await deps.store.playerIdOfDiscordUser(m.userId)
      const settings = await deps.store.getSettings()
      const verdict = guardMessage(
        { threadId: m.channelId, senderPlayerId },
        talk,
        settings,
        deps.now(),
        rate,
      )
      if (verdict !== 'ok') {
        deps.log(ignoredLine(m.channelId, verdict))
        if (verdict === 'frozen' && args.onFrozen !== undefined) await args.onFrozen(talk)
        return
      }
      const turn: FoTurnMessage = { talk, userId: m.userId, text: m.text, settings }
      if (m.messageId !== undefined) turn.messageId = m.messageId
      const ran = await lock.run(talk.id, () => handler(deps, config, turn))
      if (!ran.ran) deps.log(ignoredLine(m.channelId, 'busy'))
    } catch (err: unknown) {
      deps.log(`[frontoffice] message: ${reason(err)}`)
    }
  }
}

// ── discord.js glue (not unit-tested: it only converts) ──────────────────────

const EPHEMERAL = MessageFlags.Ephemeral
const NO_MENTIONS = { parse: [] as never[] }

/** The gateway intents of one bot's client: Ray reads messages (privileged), the others only Guilds. */
export function foClientIntents(id: FoBotId): GatewayIntentBits[] {
  return id === 'ray'
    ? [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
    : [GatewayIntentBits.Guilds]
}

/** A discord.js interaction as router input and port; null = not ours. */
function adapt(i: Interaction): { input: FoInteractionInput; port: FoInteractionPort } | null {
  if (!(i.isButton() || i.isChatInputCommand())) return null
  const roles = i.member?.roles
  const roleIds = Array.isArray(roles) ? roles : roles === undefined ? [] : [...roles.cache.keys()]
  const base = { userId: i.user.id, guildId: i.guildId, roleIds }
  const input: FoInteractionInput = i.isButton()
    ? { type: 'button', customId: i.customId, ...base }
    : {
        type: 'command',
        name: i.commandName,
        ...base,
        options: Object.fromEntries(
          i.options.data
            .filter((o) => typeof o.value === 'string')
            .map((o) => [o.name, String(o.value)]),
        ),
      }
  const port: FoInteractionPort = {
    deferReply: async () => {
      await i.deferReply({ flags: EPHEMERAL })
    },
    editReply: async (body) => {
      await i.editReply({
        content: body.content,
        allowedMentions: NO_MENTIONS,
        ...(body.components === undefined ? {} : { components: body.components as never }),
      })
    },
    followUp: async (text) => {
      await i.followUp({ content: text, flags: EPHEMERAL, allowedMentions: NO_MENTIONS })
    },
  }
  return { input, port }
}

/** Wire the router to a client's `interactionCreate`. */
export function attachFoRouter(
  client: Client,
  route: (input: FoInteractionInput, port: FoInteractionPort) => Promise<void>,
): void {
  client.on(Events.InteractionCreate, (i) => {
    const a = adapt(i)
    if (a !== null) void route(a.input, a.port)
  })
}

/**
 * Wire the message router to Ray's raw gateway events (the same reason as the press: discord.js
 * drops a message whose thread is not in its channel cache). Only new messages: an edit is a
 * different event and is never read.
 */
export function attachFoMessages(
  client: Client,
  route: (input: MessageInput) => Promise<void>,
): void {
  client.on(Events.Raw, (packet: { t?: unknown; d?: unknown }) => {
    if (packet.t !== 'MESSAGE_CREATE') return
    const input = messageFromRaw(packet.d, (id) => {
      const channel = client.channels.cache.get(id)
      return channel === undefined ? null : channel.isThread()
    })
    if (input !== null) void route(input)
  })
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const LOGIN_RETRY_FIRST_MS = 30_000
const LOGIN_RETRY_MAX_MS = 600_000

/** An error message with the token cut out, in case a library ever echoes it. */
function safe(err: unknown, token: string): string {
  const m = reason(err)
  return token === '' ? m : m.split(token).join('<token>')
}

/**
 * One client per bot. Errors and disconnects are logged; discord.js reconnects by itself. A
 * failed login is logged and tried again (30 s, doubling to 10 min); the returned promise waits
 * only for the first try of each, so the service never waits on Discord. Ray also joins the open
 * talk threads (`watchFoThreads`).
 */
export async function startFoClients(
  config: FoConfig,
  log: (m: string) => void,
): Promise<Map<FoBotId, Client>> {
  const clients = new Map<FoBotId, Client>()
  const first: Promise<void>[] = []
  for (const id of FO_BOT_IDS) {
    const client = new Client({ intents: foClientIntents(id) })
    const token = config.tokens[id]
    const name = FO_BOT_NAMES[id]
    client.on(Events.Error, (err) =>
      log(`[frontoffice] ${name}: client error: ${safe(err, token)}`),
    )
    client.on(Events.ShardDisconnect, (ev) =>
      log(`[frontoffice] ${name}: disconnected (${String(ev.code)})`),
    )
    client.on(Events.ShardResume, () => log(`[frontoffice] ${name}: reconnected`))
    clients.set(id, client)
    const loginFailed = (err: unknown): void => {
      log(`[frontoffice] ${name}: login failed: ${safe(err, token)}`)
      if (id === 'ray' && intentsRefused(err)) {
        log(
          `[frontoffice] ${name}: Discord refused the login for intents: turn on Message Content Intent for ${name} in the Discord Developer Portal. Until then ${name} stays off.`,
        )
      }
    }
    const loginLoop = async (): Promise<void> => {
      let wait = LOGIN_RETRY_FIRST_MS
      for (;;) {
        await sleep(wait)
        try {
          await client.login(token)
          log(`[frontoffice] ${name}: logged in`)
          return
        } catch (err: unknown) {
          wait = Math.min(wait * 2, LOGIN_RETRY_MAX_MS)
          loginFailed(err)
        }
      }
    }
    first.push(
      client.login(token).then(
        () => log(`[frontoffice] ${name}: logged in`),
        (err: unknown) => {
          loginFailed(err)
          void loginLoop()
        },
      ),
    )
  }
  watchFoThreads({
    token: config.tokens.ray,
    guildId: config.guildId,
    channelId: config.channelId,
    log,
  })
  await Promise.all(first)
  return clients
}

/** Put the command set on the guild (one PUT: a restart is idempotent). Waits for Ray's first ready. */
export function registerFoCommands(
  ray: Client,
  guildId: string,
  log: (m: string) => void,
  opts: { media: boolean } = { media: false },
): void {
  const put = (c: Client<true>) => {
    c.application.commands.set(commandDefinitions(opts), guildId).then(
      (set) => log(`[frontoffice] commands registered (${String(set.size)})`),
      (err: unknown) => log(`[frontoffice] command registration failed: ${reason(err)}`),
    )
  }
  if (ray.isReady()) put(ray)
  else ray.once(Events.ClientReady, put)
}
