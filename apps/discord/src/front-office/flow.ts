import {
  FO_LIMITS,
  ceilingOf,
  dealOptions,
  goodwillOf,
  currentDealAt,
  openingPlan,
  ownStatsOf,
  sheetHash,
  sheetOf,
  validateSheet,
  type DealTerms,
  type FoSettings,
  type Mode,
  type NegotiationRow,
  type NegotiationState,
} from '@eanhl/db/front-office'
import { formatUsd } from './checks.ts'
import type { FoBotId } from './config.ts'
import { guardPress, type GuardReason } from './guards.ts'
import {
  dotId,
  type FoCtx,
  type FoHandlers,
  type FoMessageHandler,
  type FoReply,
  type FoRoute,
  type MenuAction,
} from './gateway.ts'
import { deadlineAt, edmontonFriendly } from './deadline.ts'
import { foThreadName } from './threads.ts'
import {
  SHEET_FAILED_TEXT,
  foldTurns,
  makeCtx,
  makeRt,
  post,
  rosterOf,
  runTurn,
  say,
  speak,
  typingTrigger,
  whyFacts,
  type FoFlowDeps,
  type Rt,
  type StoredDecision,
  type StoredWhy,
} from './turn.ts'
import { runCapCheck, sheetLabels, sheetMessage } from './sheet-post.ts'
import { foTemplateLine, writeFoLine } from './writer.ts'
import { cardOpening } from './card-turn.ts'
import { journalText } from './cards/journal.ts'
import { createTypingGate } from '../typing.ts'
import type { TalkPassRow } from './store.ts'
import type { CapSheetView } from './web.ts'

/**
 * The talk flow outside one message (plan task F9): the `/deal` menu (Open talks, Ask Dot, Check my
 * deal, Talk to my agent), the Accept and Not yet buttons, the frozen note and the poll pass
 * (silence nudge, idle, the end at patience 0). `createFoRuntime` wires them to one set of
 * dependencies; the gateway takes `handlers`, `message` and `frozenNote` from it.
 *
 * What binds (design 8.1): only the Accept button, by `acceptSheet` (the talk's own player, the
 * current sheet version and hash) and then `executeAgreedDeal` (one idempotent transaction). A
 * TRIAL talk (FO_MODE is not exactly `live`) runs everything up to Accept and then writes no deal.
 */

// ── fixed texts (no numbers, no names) ─────────────────────────────────────

export const NOT_MEMBER_TEXT = 'The front office talks only to team members.'
export const LEFT_OUT_TEXT =
  'You chose "Leave me out", so the front office cannot open talks with you. Ask the operator to change that.'
export const NO_SEASON_TEXT = 'Talks are not open yet. The season has no end date.'
export const TOO_LATE_TEXT =
  'It is too close to the deadline to open talks. The deadline signing will run as planned.'
export const NO_DEAL_TEXT =
  'You have no approved deal, so there is nothing to talk about. The operator handles that.'
export const HAD_TALKS_TEXT = 'You already had your talks this season.'
export const MONEY_TEXT = 'The front office budget is used up for now. Try again later.'
export const NO_FAIR_TEXT = 'The front office has no deal data for you yet.'
export const UNAVAILABLE_TEXT =
  'The front office could not read your numbers. Try again in a minute.'
export const OPEN_FAILED_TEXT = 'The talks could not be opened. Try again in a minute.'
export const STALE_TEXT = 'That sheet is no longer open.'
export const FROZEN_TEXT = 'These talks are paused. Nothing moves until they reopen.'
export const DONE_TEXT = 'Done.'
export const BLOCKED_STALE_TEXT =
  'Your deal changed while talks ran, so this sheet cannot be used. Nothing was written.'
export const BLOCKED_CAP_TEXT =
  'The cap check stopped this deal. Dot has posted the numbers. Nothing was written.'
export const BLOCKED_TEXT = 'This sheet cannot be used. Nothing was written.'
/**
 * The private reply to an Accept in trial. The thread line (`TRIAL_LINE`) says everything; this only
 * answers the button, so the player does not read the same sentence twice (FIX-F).
 */
export const TRIAL_ACK_TEXT = 'Received.'
export const TRIAL_LINE =
  'Trial: the Accept was received. No deal was written. This talk stays open.'
export const PICK_SHEET_TEXT = 'Your term sheet is in the thread. Read it, then press Accept.'
export const PICK_SAME_TEXT = 'That term sheet is already on the table.'
export const PICK_CAP_TEXT = 'The cap check stopped that deal. Dot has posted the numbers.'
export const NOT_YET_TEXT = 'No problem. That sheet is closed. Tell Ray what you want.'
export const DOT_LIMIT_TEXT = 'Dot has answered three questions today. Ask again tomorrow.'
export const DOT_NOBODY_TEXT = 'Dot has no teammates to compare with right now.'
export const DOT_PICK_TEXT = 'Which teammate? Dot states his cap hit and term next to yours.'
export const DOT_SILENT_TEXT = 'Dot has no answer for you right now.'
export const NO_CHECK_TEXT = 'You have no approved deal.'

export const DOT_PER_DAY = 3

// ── the runtime ────────────────────────────────────────────────────────────

export interface FoRuntime {
  handlers: FoHandlers & Required<Pick<FoHandlers, 'onDotPick' | 'onPick'>>
  message: FoMessageHandler
  /** The one fixed note of a frozen talk (the gateway calls it when a guard answers `frozen`). */
  frozenNote: (talk: NegotiationRow) => Promise<void>
  /** The poll pass: the silence nudge, idle, the end at patience 0. Registered as a service step. */
  pass: (settings: FoSettings) => Promise<void>
}

const reasonText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const LIVE: readonly NegotiationState[] = [
  'open',
  'offered',
  'accepted',
  'parked',
  'frozen',
  'idle',
]

/** What the database writes as `ended_reason` when the operator aborts or reopens a talk (queries/front-office.ts). */
const ABORT_NOTE = 'aborted by the operator'
const REOPEN_NOTE = '(reopened by the operator)'

const JOIN_BOTS: readonly FoBotId[] = ['dot', 'bunk', 'hal', 'sully']

/** The Edmonton calendar day of an instant, `YYYY-MM-DD` (the Dot limit is per day). */
function edmontonDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

const usdWords = (n: number): string => `${formatUsd(n)} a season`

export function createFoRuntime(deps: FoFlowDeps): FoRuntime {
  const rt: Rt = makeRt(deps)
  const { store, ops, web, config, log } = deps
  const opening = new Set<number>()
  const picking = new Set<number>()
  const dotUse = new Map<number, { day: string; n: number }>()
  const frozenNoted = new Set<number>()

  async function playerOf(userId: string) {
    const id = await store.playerIdOfDiscordUser(userId)
    return id === null ? null : store.getPlayer(id)
  }

  // ── Open talks / Talk to my agent ───────────────────────────────────────

  async function openTalks(ctx: FoCtx, mode: Mode): Promise<FoReply> {
    const player = await playerOf(ctx.userId)
    if (!player?.isMember) return { text: NOT_MEMBER_TEXT }
    if (player.pressLevel === 'out') return { text: LEFT_OUT_TEXT }
    if (opening.has(player.id)) return { text: UNAVAILABLE_TEXT }
    opening.add(player.id)
    try {
      return await openTalksFor(player, mode)
    } finally {
      opening.delete(player.id)
    }
  }

  async function openTalksFor(
    player: NonNullable<Awaited<ReturnType<typeof playerOf>>>,
    mode: Mode,
  ): Promise<FoReply> {
    const now = deps.now()
    const season = await store.getClubSeason()
    if (season?.endsAt == null) return { text: NO_SEASON_TEXT }
    // The deadline is the season end minus 24 hours; talks open at least 12 hours before it.
    const deadline = new Date(season.endsAt).getTime() - FO_LIMITS.deadlineLeadHours * 3_600_000
    if (now.getTime() > deadline - FO_LIMITS.minHoursBeforeDeadline * 3_600_000)
      return { text: TOO_LATE_TEXT }
    const contract = await store.getApprovedContract(player.id)
    if (contract === null) return { text: NO_DEAL_TEXT }

    // One formal talk per player per club season.
    const mine = (await store.listTalksForPass()).filter(
      (t) =>
        t.playerId === player.id &&
        t.clubSeasonId === season.id &&
        t.origin === 'talks' &&
        t.state !== 'cancelled',
    )
    const live = mine.find((t) => LIVE.includes(t.state))
    if (live !== undefined) return reopenLive(live, mode)
    if (mine.length > 0) return { text: HAD_TALKS_TEXT }

    // Money first (a new talk needs the month under 80%).
    const gate = await rt.gateFor(null, 'new')(0.1)
    if (!gate.ok) return { text: MONEY_TEXT }

    // The frozen fair deal. A failed read is never "no history".
    const fair = await web.fairDeal(player.id)
    if (fair.status === 'none') return { text: NO_FAIR_TEXT }
    if (fair.status === 'unavailable') return { text: UNAVAILABLE_TEXT }
    const snap = fair.snapshot

    const goals = await store.listGoalsFor(player.id, season.id)
    const coach = await store.getCoachWord(player.id)
    const gw = goodwillOf(goals)
    // Talk v2: the player's own record, frozen with the talk (his numbers this season against his
    // career line). A failed read is "no line": Ray and Sully then say nothing about numbers.
    const why: StoredWhy = {}
    try {
      const games = await store.listCountedGames(player.id, season.startsAt)
      const stats = ownStatsOf(snap.inputs, games)
      if (stats !== null) why.stats = stats
    } catch (err: unknown) {
      log(
        `[frontoffice] open talks: player ${String(player.id)}: no season numbers (${reasonText(err)})`,
      )
    }
    if (gw > 0) why.goalEffect = 'up'
    else if (gw < 0) why.goalEffect = 'down'
    // Talk v2 fix: Ray may name a goal to the agent only when the player has one (met, missed, open).
    if (goals.some((g) => g.status === 'proposed' || g.status === 'active')) why.goalOpen = true
    const ceiling = ceilingOf(snap, gw, coach, snap.fair.seasons)
    // Open at the current deal (operator 2026-12-04): K, the base deal's cap hit on the opening term.
    const currentCap = currentDealAt(contract, snap.fair.seasons, snap, gw, coach)
    const plan = openingPlan(ceiling, snap, currentCap)
    const offer: DealTerms = {
      contractType: snap.fair.contractType,
      capHit: plan.capHit,
      seasons: snap.fair.seasons,
    }
    if (!validateSheet(offer, snap).ok) {
      log(
        `[frontoffice] open talks: player ${String(player.id)}: the opening offer is not a legal sheet`,
      )
      return { text: OPEN_FAILED_TEXT }
    }

    // The slot first, then the thread: a lost race (`exists`) must not leave an empty thread in the
    // channel, and a failed post must not burn the player's one talk of the season. The row starts
    // with no thread; the thread id is written after Ray's post.
    const opened = await store.openNegotiation({
      playerId: player.id,
      clubSeasonId: season.id,
      origin: 'talks',
      mode,
      baseContractId: contract.id,
      snapshot: snap,
      threadId: null,
      patience: FO_LIMITS.patienceStart,
    })
    if (!opened.ok) {
      log(`[frontoffice] open talks: player ${String(player.id)}: a talk already exists`)
      return { text: HAD_TALKS_TEXT }
    }

    // The thread: Ray posts a root message in the channel and starts the thread on it.
    const channel = config.channelId
    const mention = player.discordId
    let threadId: string
    let talk: NegotiationRow
    try {
      const rootId = await ops.send('ray', channel, {
        content: `${mention === null ? player.name : `<@${mention}>`} opened contract talks.`,
        allowed_mentions: mention === null ? { parse: [] } : { parse: [], users: [mention] },
      })
      threadId = await ops.thread('ray', channel, rootId, foThreadName(player.name))
      talk = await store.updateNegotiation(opened.row.id, { threadId })
    } catch (err: unknown) {
      // F9: "a failed thread start leaves no talk". `cancelled` frees the slot. If even this fails
      // the abandoned-opening sweep in the poll pass cancels the row later.
      log(`[frontoffice] open talks: talk ${String(opened.row.id)}: ${reasonText(err)}`)
      try {
        await store.cancelUnstartedTalk(opened.row.id, 'the thread did not start')
      } catch (cancelErr: unknown) {
        log(
          `[frontoffice] open talks: talk ${String(opened.row.id)}: not cancelled (${reasonText(cancelErr)})`,
        )
      }
      throw err
    }
    // Talk v2: the opening comes as two deals (the offer, and the same offer at a second term).
    const options = dealOptions({ snap, goodwill: gw, coach, offer, offers: [] })
    const stored: StoredDecision = {
      stance: 'hold',
      offer,
      reasonKeys: [],
      patienceDelta: 0,
      allowedNumbers: [
        ...new Set([offer.capHit, offer.seasons, ...options.flatMap((o) => [o.capHit, o.seasons])]),
      ],
      sullyLine: 'none',
      halLine: false,
      wild: false,
      ask: null,
      options,
      why,
    }
    // Talk v3: the opening lines are written first, so the stored opening turn holds them (the
    // interaction journal). With the ladder engine the turn row comes first, as before.
    const cardsOn = (config.talkEngine ?? 'ladder') === 'cards'
    if (!cardsOn)
      await store.appendTurn({ negotiationId: talk.id, round: 0, intent: 'chat', decision: stored })

    // The other bots join the thread (best effort: a failed join is logged, the talk goes on).
    for (const bot of JOIN_BOTS) {
      try {
        await ops.join(bot, threadId)
      } catch (err: unknown) {
        log(`[frontoffice] talk ${String(talk.id)}: ${bot} could not join (${reasonText(err)})`)
      }
    }
    const c = await makeCtx(rt, talk, player, null, 0)
    const openingKey =
      plan.kind === 'above' ? 'opening_above' : plan.kind === 'max' ? 'opening_max' : 'opening'
    // Talk v2: before the player is asked anything, his agent and Ray speak in the thread. Sully
    // argues with the player's own numbers (or concedes a down year), Ray answers, Sully ends it.
    // Nothing here names a deal, and nothing binds. Then Ray posts the opening deals.
    const exchange = whyFacts(why)
    if (cardsOn) {
      // Talk v3: Sully's case and Ray's opening are AI calls that read the cards. A call that gives
      // nothing usable leaves the fixed template. The deals are code's, as before.
      const typing = createTypingGate(typingTrigger(ops, 'sully', threadId))
      typing.start()
      let written: Awaited<ReturnType<typeof cardOpening>> | null = null
      try {
        written = await cardOpening({
          rt,
          c,
          talk,
          player,
          season,
          options,
          kind: plan.kind,
          goodwill: gw,
          coach,
        })
      } catch (err: unknown) {
        log(`[frontoffice] talk ${String(talk.id)}: opening cards failed (${reasonText(err)})`)
      } finally {
        typing.stop()
      }
      const sullyText =
        written?.sully ??
        foTemplateLine(
          {
            speaker: 'sully',
            key: 'gm_sully',
            present: c.present,
            player: { name: c.name, gamertag: player.gamertag, pressLevel: player.pressLevel },
            facts: exchange,
            playerText: null,
            askedNames: [],
            rosterNames: c.rosterNames,
          },
          0,
        )
      const lines = [
        ...(sullyText === null ? [] : [{ who: 'sully' as const, text: journalText(sullyText) }]),
        ...(written?.ray == null ? [] : [{ who: 'ray' as const, text: journalText(written.ray) }]),
      ]
      await store.appendTurn({
        negotiationId: talk.id,
        round: 0,
        intent: 'chat',
        decision: {
          ...stored,
          journal: { lines, table: options, event: 'opening' },
          ...(written === null
            ? {}
            : {
                ai: {
                  by: written.ray === null ? ('ladder' as const) : ('model' as const),
                  calls: written.calls,
                  ...(written.reason === '' ? {} : { reason: written.reason }),
                },
                seen: written.seen,
              }),
        } as StoredDecision,
      })
      if (sullyText !== null)
        await speak(rt, c, { speaker: 'sully', key: 'gm_sully', text: sullyText })
      await speak(rt, c, {
        speaker: 'ray',
        key: openingKey,
        decision: stored,
        facts: { ...exchange, termTrade: options.length > 1 },
        ...(options.length > 1 ? { options: { terms: options, seq: 1 } } : {}),
        ...(written?.ray == null ? { templateOnly: true } : { text: written.ray }),
      })
      return { text: `Your talks are open: <#${threadId}>` }
    }
    await speak(rt, c, { speaker: 'sully', key: 'gm_sully', facts: exchange })
    await speak(rt, c, { speaker: 'ray', key: 'gm_ray', facts: exchange })
    await speak(rt, c, { speaker: 'sully', key: 'gm_sully_close' })
    await speak(rt, c, {
      speaker: 'ray',
      key: openingKey,
      decision: stored,
      facts: { ...exchange, termTrade: options.length > 1 },
      ...(options.length > 1 ? { options: { terms: options, seq: 1 } } : {}),
    })
    if (mode === 'agent') {
      await speak(rt, c, { speaker: 'sully', key: 'agent_round', decision: stored })
    }
    return { text: `Your talks are open: <#${threadId}>` }
  }

  /** The player already has a live talk: point to it; "Talk to my agent" also puts Sully on it. */
  async function reopenLive(talk: TalkPassRow, mode: Mode): Promise<FoReply> {
    const where =
      talk.threadId === null
        ? 'Your talks are already open.'
        : `Your talks are open here: <#${talk.threadId}>`
    if (
      mode === 'agent' &&
      talk.mode !== 'agent' &&
      (talk.state === 'open' || talk.state === 'offered')
    ) {
      await store.updateNegotiation(talk.id, { mode: 'agent' })
      const player = await store.getPlayer(talk.playerId)
      if (player !== null) {
        const turns = await store.listTurns(talk.id)
        const last =
          [...turns].reverse().find((t) => t.decision.offer !== null)?.decision.offer ?? null
        const c = await makeCtx(rt, { ...talk, mode: 'agent' }, player, null, talk.roundsUsed)
        await speak(rt, c, {
          speaker: 'sully',
          key: 'agent_round',
          ...(last === null
            ? {}
            : {
                decision: {
                  stance: 'hold',
                  offer: last,
                  reasonKeys: [],
                  allowedNumbers: [last.capHit, last.seasons],
                },
              }),
        })
      }
      return { text: `Sully is on it. ${where}` }
    }
    return { text: where }
  }

  // ── Check my deal / Ask Dot ─────────────────────────────────────────────

  /** A fixed card from the cap sheet: type, cap hit, seasons left, last season. No model, no talk. */
  async function checkMyDeal(ctx: FoCtx): Promise<FoReply> {
    const player = await playerOf(ctx.userId)
    if (!player?.isMember) return { text: NOT_MEMBER_TEXT }
    const r = await web.capSheet()
    if (r.status !== 'ok') return { text: UNAVAILABLE_TEXT }
    const deal = r.sheet.deals.find((d) => d.playerId === player.id)
    if (deal === undefined) return { text: NO_CHECK_TEXT }
    const last = r.sheet.payrollBySeason.find((s) => s.k === deal.yearsLeft - 1)?.label
    const left = `${String(deal.yearsLeft)} ${deal.yearsLeft === 1 ? 'season' : 'seasons'} left`
    return {
      text: `Your deal: ${deal.contractType}, ${usdWords(deal.capHit)}, ${left}${
        last === null || last === undefined ? '' : `, last season ${last}`
      }.`,
    }
  }

  async function askDotMenu(ctx: FoCtx): Promise<FoReply> {
    const player = await playerOf(ctx.userId)
    if (!player?.isMember) return { text: NOT_MEMBER_TEXT }
    if (player.pressLevel === 'out') return { text: DOT_SILENT_TEXT }
    const r = await web.capSheet()
    if (r.status !== 'ok') return { text: UNAVAILABLE_TEXT }
    const mates = r.sheet.deals
      .filter((d) => d.playerId !== null && !d.isAi && d.playerId !== player.id)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 25)
    if (mates.length === 0) return { text: DOT_NOBODY_TEXT }
    const rows: unknown[] = []
    for (let i = 0; i < mates.length; i += 5) {
      rows.push({
        type: 1,
        components: mates.slice(i, i + 5).map((m) => ({
          type: 2,
          style: 2,
          label: m.name.slice(0, 80),
          custom_id: dotId(m.playerId ?? 0),
        })),
      })
    }
    return { text: DOT_PICK_TEXT, components: rows }
  }

  async function askDotPick(ctx: FoCtx, mateId: number): Promise<FoReply> {
    const player = await playerOf(ctx.userId)
    if (!player?.isMember) return { text: NOT_MEMBER_TEXT }
    if (player.pressLevel === 'out') return { text: DOT_SILENT_TEXT }
    const day = edmontonDay(deps.now())
    const used = dotUse.get(player.id)
    const n = used?.day === day ? used.n : 0
    if (n >= DOT_PER_DAY) return { text: DOT_LIMIT_TEXT }
    const r = await web.capSheet()
    if (r.status !== 'ok') return { text: UNAVAILABLE_TEXT }
    const own = r.sheet.deals.find((d) => d.playerId === player.id)
    const other = r.sheet.deals.find((d) => d.playerId === mateId && !d.isAi)
    if (own === undefined || other === undefined || mateId === player.id)
      return { text: STALE_TEXT }
    dotUse.set(player.id, { day, n: n + 1 })
    const info = rosterOf(r.sheet)
    const line = await dotCompareLine(player, own, other, r.sheet, info.names)
    return { text: line ?? DOT_SILENT_TEXT }
  }

  async function dotCompareLine(
    player: NonNullable<Awaited<ReturnType<typeof playerOf>>>,
    own: CapSheetView['deals'][number],
    other: CapSheetView['deals'][number],
    sheet: CapSheetView,
    rosterNames: string[],
  ): Promise<string | null> {
    const last = (d: CapSheetView['deals'][number]): string | undefined => {
      const label = sheet.payrollBySeason.find((s) => s.k === d.yearsLeft - 1)?.label
      return label ?? undefined
    }
    const lastLabel = (d: CapSheetView['deals'][number]): { lastSeasonLabel?: string } => {
      const l = last(d)
      return l === undefined ? {} : { lastSeasonLabel: l }
    }
    const deal = (d: CapSheetView['deals'][number], who: 'own' | 'named') => ({
      who,
      ...(who === 'named' ? { name: d.name } : {}),
      contractType: d.contractType === 'one-way' ? ('one-way' as const) : ('two-way' as const),
      capHit: d.capHit,
      seasonsLeft: d.yearsLeft,
      ...lastLabel(d),
    })
    const r = await writeFoLine({
      input: {
        speaker: 'dot',
        key: 'compare',
        present: ['dot'],
        player: { name: own.name, pressLevel: player.pressLevel },
        facts: { deals: [deal(own, 'own'), deal(other, 'named')] },
        askedNames: [other.name],
        rosterNames,
      },
      call: deps.call,
      record: rt.record,
      spend: { kind: 'dot', refId: null, gate: rt.gateFor(null, 'new') },
    })
    return r.text
  }

  // ── Accept and Not yet ──────────────────────────────────────────────────

  async function pressGuard(
    ctx: FoCtx,
    talkId: number,
    /** Accept only: a talk already `accepted` or `executed` still answers (a second click, a retry after a crash). */
    again = false,
    /** Pick only: a talk with no sheet yet (`open`) may be pressed too. */
    allowOpen = false,
  ): Promise<{ talk: NegotiationRow } | { reply: FoReply }> {
    const talk = await store.getNegotiation(talkId)
    const sender = await store.playerIdOfDiscordUser(ctx.userId)
    const verdict: GuardReason = guardPress({ senderPlayerId: sender }, talk, ctx.settings)
    const repeat =
      again &&
      verdict === 'wrong_state' &&
      talk !== null &&
      (talk.state === 'accepted' || talk.state === 'executed')
    const openPick = allowOpen && verdict === 'wrong_state' && talk?.state === 'open'
    if ((verdict === 'ok' || repeat || openPick) && talk !== null) {
      if (talk.origin !== 'talks') return { reply: { text: STALE_TEXT } }
      return { talk }
    }
    return { reply: { text: verdict === 'frozen' ? FROZEN_TEXT : STALE_TEXT } }
  }

  async function onAccept(
    ctx: FoCtx,
    route: Extract<FoRoute, { kind: 'accept' }>,
  ): Promise<FoReply> {
    const g = await pressGuard(ctx, route.talkId, true)
    if ('reply' in g) return g.reply
    const { talk } = g
    const hash = talk.sheetHash
    // The button names a version and the first 8 characters of the hash; the sheet must be this one.
    if (
      hash === null ||
      talk.sheet === null ||
      talk.sheetVersion !== route.version ||
      !hash.startsWith(route.hash8)
    ) {
      return { text: STALE_TEXT }
    }
    if (ctx.config.mode !== 'live') {
      // Trial: everything up to Accept ran; no deal is written (Lead decision).
      await store.audit('fo_trial_accept', {
        target: `talk ${String(talk.id)}`,
        summary: `Talk ${String(talk.id)} trial Accept on sheet ${String(talk.sheetVersion)}: no deal written`,
      })
      await say(rt, talk, 'ray', TRIAL_LINE)
      return { text: TRIAL_ACK_TEXT }
    }
    // B1: the Accept itself (locks the row; the wrong user, an old sheet or a closed talk change nothing).
    const acc = await store.acceptSheet({
      talkId: talk.id,
      userId: ctx.userId,
      version: route.version,
      hash,
    })
    if (!acc.ok) return { text: STALE_TEXT }
    const exec = await store.executeAgreedDeal(talk.id, 'player')
    switch (exec.status) {
      case 'executed':
      case 'already_done':
        return { text: DONE_TEXT }
      case 'blocked_stale':
        await blockedLine(talk)
        return { text: BLOCKED_STALE_TEXT }
      case 'blocked_cap': {
        await dotBlocked(talk, exec)
        await blockedLine(talk)
        return { text: BLOCKED_CAP_TEXT }
      }
      case 'blocked_range':
        await blockedLine(talk)
        return { text: BLOCKED_TEXT }
      case 'not_accepted':
        return { text: BLOCKED_TEXT }
    }
  }

  /**
   * The talk is `blocked` (a final state): Ray tells the thread the talks are over. The database
   * moved the talk accepted -> blocked once; only that call gets here, so the line is said once.
   */
  async function blockedLine(talk: TalkPassRow): Promise<void> {
    const player = await store.getPlayer(talk.playerId)
    if (player === null || !player.isMember || player.pressLevel === 'out') return
    const c = await makeCtx(rt, talk, player, null, talk.roundsUsed)
    await speak(rt, c, { speaker: 'ray', key: 'blocked' })
  }

  /** Dot posts the true numbers when the execution transaction found the cap broken. */
  async function dotBlocked(
    talk: NegotiationRow,
    exec: { season: number; payroll: number; over: number },
  ): Promise<void> {
    const player = await store.getPlayer(talk.playerId)
    if (player === null || talk.sheet === null) return
    const cs = await web.capSheet()
    const label =
      cs.status === 'ok'
        ? cs.sheet.payrollBySeason.find((s) => s.k === exec.season - cs.sheet.currentIndex)?.label
        : undefined
    const c = await makeCtx(rt, talk, player, null, talk.roundsUsed)
    await speak(rt, c, {
      speaker: 'dot',
      key: 'cap_blocked',
      deal: talk.sheet.terms,
      facts: {
        cap: {
          payroll: exec.payroll,
          cap: exec.payroll - exec.over,
          overBy: exec.over,
          ...(label === null || label === undefined ? {} : { seasonLabel: label }),
        },
      },
    })
  }

  // ── Take N seasons (talk v2) ────────────────────────────────────────────

  /**
   * One of the two deals of Ray's latest offer post. The same path as a typed "I'll take the 2
   * years": the deal must be one the code offered (the latest options post, same player), the cap
   * check runs first, then the code-made term sheet. Nothing binds until Accept.
   */
  async function onPick(ctx: FoCtx, route: Extract<FoRoute, { kind: 'pick' }>): Promise<FoReply> {
    const g = await pressGuard(ctx, route.talkId, false, true)
    if ('reply' in g) return g.reply
    const { talk } = g
    if (talk.state !== 'open' && talk.state !== 'offered') return { text: STALE_TEXT }
    // One pick at a time per talk: a second press while one runs is dropped.
    if (picking.has(talk.id)) return { text: STALE_TEXT }
    picking.add(talk.id)
    try {
      return await pickFor(talk, route)
    } finally {
      picking.delete(talk.id)
    }
  }

  async function pickFor(
    talk: NegotiationRow,
    route: Extract<FoRoute, { kind: 'pick' }>,
  ): Promise<FoReply> {
    const player = await store.getPlayer(talk.playerId)
    if (player === null || !player.isMember || player.pressLevel === 'out')
      return { text: STALE_TEXT }
    const hist = foldTurns(await store.listTurns(talk.id))
    // Only the buttons of the latest offer post work, and only for a deal that post showed.
    if (hist.optionPosts !== route.seq || hist.latestOptions === null) return { text: STALE_TEXT }
    const picked = hist.latestOptions.find((o) => o.seasons === route.seasons)
    if (picked === undefined || !validateSheet(picked, talk.snapshot).ok)
      return { text: STALE_TEXT }
    if (talk.state === 'offered' && talk.sheet !== null && sameTermsOf(talk.sheet.terms, picked))
      return { text: PICK_SAME_TEXT }
    const season = await store.getClubSeason()
    if (season === null) return { text: STALE_TEXT }
    const cs = await web.capSheet()
    if (cs.status !== 'ok') return { text: UNAVAILABLE_TEXT }
    const out = runCapCheck(cs.sheet, talk.playerId, picked)
    if (out === null) return { text: SHEET_FAILED_TEXT }
    const c = await makeCtx(rt, talk, player, null, talk.roundsUsed)
    const view = {
      stance: 'agree' as const,
      offer: picked,
      reasonKeys: [],
      allowedNumbers: [picked.capHit, picked.seasons],
    }
    if (!out.ok) {
      await speak(rt, c, {
        speaker: 'dot',
        key: 'cap_blocked',
        decision: { ...view, stance: 'hold' },
        facts: {
          cap: {
            payroll: out.payroll,
            cap: out.cap,
            overBy: out.over,
            ...(out.seasonLabel === null ? {} : { seasonLabel: out.seasonLabel }),
          },
        },
      })
      return { text: PICK_CAP_TEXT }
    }
    const version = talk.sheetVersion + 1
    const labels = sheetLabels(cs.sheet, picked.seasons, season.label)
    const sheet = sheetOf(talk.id, version, picked, labels.start, labels.end)
    const hash = sheetHash(talk.id, version, picked, talk.clubSeasonId)
    const set = await store.setSheet({ talkId: talk.id, version, sheet, hash })
    if (!set.ok) {
      log(`[frontoffice] talk ${String(talk.id)}: the term sheet was refused (${set.code})`)
      return { text: STALE_TEXT }
    }
    // The pick is a decision of the player like a typed "I take it": a turn row, no round, no patience.
    const storedPick: StoredDecision = {
      stance: 'agree',
      offer: picked,
      reasonKeys: [],
      patienceDelta: 0,
      allowedNumbers: view.allowedNumbers,
      sullyLine: 'none',
      halLine: false,
      wild: false,
      ask: null,
    }
    await store.appendTurn({
      negotiationId: talk.id,
      round: talk.roundsUsed,
      intent: 'accept_attempt',
      decision: storedPick,
    })
    await store.updateNegotiation(talk.id, { lastPlayerAt: deps.now().toISOString() })
    await speak(rt, c, { speaker: 'ray', key: 'agree', decision: view })
    if (talk.threadId !== null)
      await post(rt, talk.id, 'ray', talk.threadId, sheetMessage(sheet, hash))
    return { text: PICK_SHEET_TEXT }
  }

  async function onNotYet(
    ctx: FoCtx,
    route: Extract<FoRoute, { kind: 'notyet' }>,
  ): Promise<FoReply> {
    const g = await pressGuard(ctx, route.talkId)
    if ('reply' in g) return g.reply
    const { talk } = g
    if (talk.sheetVersion !== route.version) return { text: STALE_TEXT }
    // The sheet is closed; the talk goes back to `open`. A new sheet needs a new agreement.
    await store.updateNegotiation(talk.id, { state: 'open' })
    return { text: NOT_YET_TEXT }
  }

  // ── the handlers the gateway takes ──────────────────────────────────────

  const handlers: FoRuntime['handlers'] = {
    onMenu: (ctx: FoCtx, action: MenuAction) => {
      switch (action) {
        case 'open':
          return openTalks(ctx, 'self')
        case 'agent':
          return openTalks(ctx, 'agent')
        case 'check':
          return checkMyDeal(ctx)
        case 'dot':
          return askDotMenu(ctx)
      }
    },
    onDotPick: (ctx, route) => askDotPick(ctx, route.playerId),
    onAccept,
    onNotYet,
    onPick,
  }

  const message: FoMessageHandler = async (_deps, _config, msg) => {
    await runTurn(rt, msg.talk, msg.text, msg.settings)
  }

  async function frozenNote(talk: NegotiationRow): Promise<void> {
    if (frozenNoted.has(talk.id)) return
    frozenNoted.add(talk.id)
    await say(rt, talk, 'ray', FROZEN_TEXT)
  }

  // ── the poll pass ───────────────────────────────────────────────────────

  const HOUR = 3_600_000
  const MAX_ACTIONS_PER_PASS = 5

  /** A talk accepted this long ago with no deal is a crash's leftover, not an Accept in progress. */
  const SWEEP_AFTER_MS = 60_000
  const ABANDONED_OPENING_MS = 10 * 60_000

  /**
   * The accepted-talk sweeper (live mode only, never in trial). The Accept handler writes the accept
   * and then the deal in two steps; a crash between them leaves a talk `accepted` with no deal, and
   * nothing else would finish it (the deadline run skips `talk_accepted` on purpose: it leaves that
   * talk to this sweep). `executeAgreedDeal` is idempotent (`already_done` when done). A blocked
   * result (stale, cap, range) is left as the database set it: the talk is `blocked`, audited by
   * the database itself, and is not `accepted` any more, so it is not tried again. Logs the id only.
   */
  async function sweepAccepted(rows: readonly TalkPassRow[], now: Date): Promise<void> {
    if (config.mode !== 'live') return
    for (const t of rows) {
      if (t.state !== 'accepted' || t.origin !== 'talks' || t.acceptedBy === null) continue
      if (t.acceptedAt === null) continue
      if (now.getTime() - new Date(t.acceptedAt).getTime() < SWEEP_AFTER_MS) continue
      try {
        const exec = await store.executeAgreedDeal(t.id, t.acceptedBy)
        log(`[frontoffice] sweep: talk ${String(t.id)}: ${exec.status}`)
        if (exec.status.startsWith('blocked')) await blockedLine(t)
      } catch (err: unknown) {
        log(`[frontoffice] sweep: talk ${String(t.id)}: ${reasonText(err)}`)
      }
    }
  }

  /**
   * A talk row with no thread, no round and no sheet that is older than a few minutes is an opening
   * the service never finished (it crashed between the insert and the thread). It is cancelled so
   * the player's slot is free again. A fresh one (an opening in progress) is left alone.
   */
  async function sweepAbandonedOpenings(rows: readonly TalkPassRow[], now: Date): Promise<void> {
    for (const t of rows) {
      if (t.origin !== 'talks' || t.state !== 'open' || t.threadId !== null) continue
      if (t.roundsUsed !== 0 || t.sheetVersion !== 0) continue
      if (now.getTime() - new Date(t.openedAt).getTime() < ABANDONED_OPENING_MS) continue
      try {
        const done = await store.cancelUnstartedTalk(t.id, 'the thread did not start')
        if (done) log(`[frontoffice] sweep: talk ${String(t.id)}: abandoned opening cancelled`)
      } catch (err: unknown) {
        log(`[frontoffice] sweep: talk ${String(t.id)}: ${reasonText(err)}`)
      }
    }
  }

  /**
   * The operator closes a talk on the admin page: Abort, or Reopen (an undone or overridden talk
   * freed so the player may open new talks). The web side posts nothing, so the pass says it once in
   * the thread. The state is the operator's, so the marker lives here, in memory: the first pass of
   * a process only learns which talks are closed already (a deploy must not wake old threads), and a
   * talk is announced once per process. A talk closed while the process is down is not announced.
   */
  const closedSeen = new Set<number>()
  let closedLearned = false

  const closedKind = (t: TalkPassRow): 'aborted' | 'reopened' | null => {
    if (t.origin !== 'talks' || t.state !== 'cancelled' || t.threadId === null) return null
    const why = t.endedReason ?? ''
    if (why.endsWith(REOPEN_NOTE)) return 'reopened'
    return why === ABORT_NOTE ? 'aborted' : null
  }

  async function closedByOperator(rows: readonly TalkPassRow[]): Promise<void> {
    for (const t of rows) {
      const kind = closedKind(t)
      if (kind === null || closedSeen.has(t.id)) continue
      closedSeen.add(t.id) // claimed before the post: never twice in this process
      if (!closedLearned) continue
      try {
        const player = await store.getPlayer(t.playerId)
        if (player === null || !player.isMember || player.pressLevel === 'out') continue
        const c = await makeCtx(rt, t, player, null, t.roundsUsed)
        await speak(rt, c, { speaker: 'ray', key: kind })
      } catch (err: unknown) {
        log(`[frontoffice] pass: talk ${String(t.id)}: closing line: ${reasonText(err)}`)
      }
    }
    closedLearned = true
  }

  async function pass(_settings: FoSettings): Promise<void> {
    const now = deps.now()
    let actions = 0
    const rows = await store.listTalksForPass()
    await sweepAccepted(rows, now)
    await sweepAbandonedOpenings(rows, now)
    await closedByOperator(rows)
    for (const t of rows) {
      if (actions >= MAX_ACTIONS_PER_PASS) break
      if (
        t.origin !== 'talks' ||
        (t.state !== 'open' && t.state !== 'offered') ||
        t.threadId === null
      )
        continue
      const since = new Date(t.lastPlayerAt ?? t.openedAt).getTime()
      const age = now.getTime() - since
      try {
        if (t.patience <= 0 && age >= FO_LIMITS.silenceNudgeHours * HOUR) {
          // At patience 0 the final offer stands for 24 hours, then the talk ends.
          actions++
          await store.updateNegotiation(t.id, { state: 'ended', endedReason: 'patience' })
          await endLine(t)
        } else if (age >= FO_LIMITS.idleHours * HOUR) {
          actions++
          // The state change is the claim: an idle talk is not looked at again, so the pause line
          // is said once. It is lost, never doubled, if the post fails.
          await store.updateNegotiation(t.id, { state: 'idle', endedReason: 'silence' })
          await idleLine(t, now)
        } else if (age >= FO_LIMITS.silenceNudgeHours * HOUR) {
          const turns = await store.listTurns(t.id)
          if (turns.some((x) => x.decision.sullyLine === 'nudge')) continue
          actions++
          await nudge(t)
        }
      } catch (err: unknown) {
        log(`[frontoffice] pass: talk ${String(t.id)}: ${reasonText(err)}`)
      }
    }
  }

  async function nudge(t: TalkPassRow): Promise<void> {
    const player = await store.getPlayer(t.playerId)
    if (player === null || !player.isMember || player.pressLevel === 'out') return
    const c = await makeCtx(rt, t, player, null, t.roundsUsed)
    // The turn row first: the nudge is said once, even if a later pass runs before the post lands.
    await store.appendTurn({
      negotiationId: t.id,
      round: t.roundsUsed,
      intent: 'chat',
      decision: {
        stance: 'hold',
        offer: null,
        reasonKeys: [],
        patienceDelta: 0,
        allowedNumbers: [],
        sullyLine: 'nudge',
        halLine: false,
      },
    })
    await speak(rt, c, { speaker: 'sully', key: 'nudge' })
  }

  /** Ray parks the talk: it resumes when the player writes, until the season deadline. */
  async function idleLine(t: TalkPassRow, now: Date): Promise<void> {
    const player = await store.getPlayer(t.playerId)
    if (player === null || !player.isMember || player.pressLevel === 'out') return
    const season = await store.getClubSeason()
    const deadline = season === null ? null : deadlineAt(season)
    const label =
      deadline !== null && deadline.getTime() > now.getTime()
        ? `${edmontonFriendly(deadline)} Edmonton time`
        : null
    const c = await makeCtx(rt, t, player, null, t.roundsUsed)
    await speak(rt, c, {
      speaker: 'ray',
      key: 'idle',
      ...(label === null ? {} : { facts: { deadlineLabel: label } }),
    })
  }

  async function endLine(t: TalkPassRow): Promise<void> {
    const player = await store.getPlayer(t.playerId)
    if (player === null || !player.isMember || player.pressLevel === 'out') return
    const c = await makeCtx(rt, t, player, null, t.roundsUsed)
    await speak(rt, c, { speaker: 'ray', key: 'ended' })
  }

  return { handlers, message, frozenNote, pass }
}

function sameTermsOf(a: DealTerms, b: DealTerms): boolean {
  return a.contractType === b.contractType && a.capHit === b.capHit && a.seasons === b.seasons
}
