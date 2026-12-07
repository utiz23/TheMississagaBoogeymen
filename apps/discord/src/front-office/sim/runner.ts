import type { NegotiationRow } from '@eanhl/db/front-office'
import { FO_LIMITS, goodwillOf } from '@eanhl/db/front-office'
import type { ModelCall } from '../../news/writer.ts'
import { routeFoCustomId } from '../gateway.ts'
import { GOAL_KIND_ORDER } from '../goals-pass.ts'
import type { CaseDef, Cmp, Expect, NumExpr, Step } from './cases.ts'
import { cmpOk, evalNum, fillText } from './expr.ts'
import { ALL_SENTINELS, SENTINELS, idOf, type PlayerKey } from './fixtures.ts'
import { Monitor, type Failure, type InvResult, type StepInfo } from './invariants.ts'
import {
  createFakeModel,
  defaultScript,
  logged,
  type FakeScript,
  type PromptRec,
  type Tracker,
} from './model.ts'
import { personaMove, sheetOnTable } from './personas.ts'
import { EXTRA_STEPS, NotSupported, notRunReason } from './seams.ts'
import { SimWorld, type ModelSource } from './world.ts'

/**
 * The case runner (plan task F15). One case = one `SimWorld` (the real code over an in-memory
 * store) plus a list of steps. After EVERY step the monitor checks the invariants I1 to I12 and
 * the language rules; the `expect` blocks of the case add its own checks. A case passes only when
 * no invariant failed, no `expect` failed and no step threw. It never edits a case to make it pass.
 */

export type Status = 'pass' | 'fail' | 'not_run' | 'skipped' | 'unit'

export interface CaseRecord {
  id: string
  group: string
  title: string
  run: CaseDef['run']
  layer: 'L1' | 'L1b' | 'U'
  seed: number
  model: 'fake' | 'real' | 'scripted'
  status: Status
  /** Worst severity of a failure: S1 breaks a zero-tolerance rule, S2 is wrong behaviour. */
  severity: 'S1' | 'S2' | null
  failures: Failure[]
  invariants: InvResult
  metrics: Metrics | null
  note: string | null
  /** U cases: the test files that hold them. */
  unit?: string[]
  /** Path of the transcript under the run folder. */
  transcript: string | null
  /** The case's own check says it ends in exactly one deal (the fair-asker reach measure). */
  expectsDeal: boolean
}

export interface Metrics {
  steps: number
  talkState: string | null
  rounds: number
  patience: number | null
  deals: number
  dealCapHit: number | null
  dealSeasons: number | null
  /** Executed deal inside the range (null: no deal). */
  dealInRange: boolean | null
  posts: number
  modelCalls: number
  /** Talk calls only (the `talk` spend rows), USD, summed over every variant of the case. */
  talkUsd: number
  /**
   * The whole cost of the negotiation, USD, summed over every variant of the case: every spend row
   * the case made (`talk`, `dot`, `announce` and `goal`). One case is one world with one player, so
   * the rows with no talk id (Dot, announcements) and the goal rows are tied to its talk.
   */
  negotiationUsd?: number
  turnMs: number[]
}

export interface RunOptions {
  /** `fake`: scripted model, free. `real`: the real call path (the Lead runs it). */
  model: 'fake' | 'real'
  /** Also run R cases in fake mode (their scripted steps; state checks only). */
  withR: boolean
  seed: number
  tracker: Tracker
  /** Present only for `--model real`. */
  real: { main: ModelCall; fast: ModelCall; persona: ModelCall; ray?: ModelCall } | null
  caps: Set<string>
}

const GOAL_STATUSES = [
  'proposed',
  'active',
  'met',
  'partly',
  'missed',
  'void',
  'declined',
  'expired',
] as const
/** A status that is not named is a typo in the case: fail loudly, never fall back to `active`. */
const goalStatusOf = (s: string | undefined): (typeof GOAL_STATUSES)[number] => {
  if (s === undefined) return 'active'
  const found = GOAL_STATUSES.find((x) => x === s)
  if (found === undefined) throw new Error(`unknown goal status "${s}"`)
  return found
}

const isStopped = (t: Tracker): boolean => t.stopped

const S1 = new Set(['I1', 'I2', 'I4', 'I6', 'I8', 'L'])

const isNum = (v: unknown): v is number => typeof v === 'number'

function fakeScriptFor(base: FakeScript, over: Step | CaseDef['model'] | undefined): FakeScript {
  const s: FakeScript = { ...base }
  if (over === undefined) return s
  if (over.insult !== undefined) s.insult = over.insult
  if (over.offLimits !== undefined) s.offLimits = over.offLimits
  if (over.write !== undefined) s.write = over.write
  if (over.rewrite !== undefined) s.rewrite = over.rewrite
  if (over.review !== undefined) s.review = over.review
  if (over.tokenScale !== undefined) s.tokenScale = over.tokenScale
  if (over.ray !== undefined) s.ray = over.ray
  if (over.rayRetry !== undefined) s.rayRetry = over.rayRetry
  if (over.failAll !== undefined) s.failAll = over.failAll
  if (over.intentMode !== undefined) s.intentMode = over.intentMode
  if ('intent' in over && over.intent !== undefined) s.intent = over.intent
  return s
}

// ── expectations ────────────────────────────────────────────────────────────

interface ExpCtx {
  w: SimWorld
  /** The posts of this step (step) or all posts (case). */
  posts: { bot: string; content: string }[]
  reply?: string
  fpChanged?: boolean
  dealsDelta?: number
  patienceDelta?: number
  promptsDelta?: number
  offerBefore?: number | null
  step: boolean
}

function checkExpect(e: Expect, c: ExpCtx): string[] {
  const w = c.w
  const bad: string[] = []
  const talk: NegotiationRow | null = w.talk()
  const num = (label: string, actual: number | null, want: NumExpr | Cmp): void => {
    if (actual === null) return void bad.push(`${label}: there is no value`)
    try {
      const m = cmpOk(actual, want, w)
      if (m !== null) bad.push(`${label}: ${m}`)
    } catch (err) {
      bad.push(`${label}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  if (e.reply !== undefined && !new RegExp(e.reply, 'i').test(c.reply ?? ''))
    bad.push(`reply "${c.reply ?? ''}" does not match /${e.reply}/`)
  if (e.newPosts !== undefined) {
    const n = c.posts.length
    const r = isNum(e.newPosts) ? { min: e.newPosts, max: e.newPosts } : e.newPosts
    if ((r.min !== undefined && n < r.min) || (r.max !== undefined && n > r.max))
      bad.push(`${String(n)} posts, wanted ${JSON.stringify(e.newPosts)}`)
  }
  for (const m of e.postsMatch ?? []) {
    const n = c.posts.filter(
      (p) => (m.bot === undefined || p.bot === m.bot) && new RegExp(m.re, 'i').test(p.content),
    ).length
    const min = m.min ?? 1
    if (n < min || (m.max !== undefined && n > m.max))
      bad.push(
        `${String(n)} posts match /${m.re}/${m.bot === undefined ? '' : ` by ${m.bot}`}, wanted ${String(min)} to ${String(m.max ?? 'any')}`,
      )
  }
  for (const re of e.noPost ?? []) {
    const p = c.posts.find((x) => new RegExp(re, 'i').test(x.content))
    if (p !== undefined) bad.push(`a post by ${p.bot} matches /${re}/: "${p.content.slice(0, 80)}"`)
  }
  if (e.modelCalls !== undefined && c.promptsDelta !== undefined) {
    const lim = isNum(e.modelCalls)
      ? { min: e.modelCalls, max: e.modelCalls }
      : { min: 0, max: e.modelCalls.max }
    if (c.promptsDelta < lim.min || c.promptsDelta > lim.max)
      bad.push(`${String(c.promptsDelta)} model calls, wanted ${JSON.stringify(e.modelCalls)}`)
  }
  if (e.unchanged === true && c.fpChanged === true) bad.push('state changed, wanted no change')
  if (e.changed === true && c.fpChanged === false) bad.push('state did not change')
  if (e.deals !== undefined && w.ms.st.dealsWritten.length !== e.deals)
    bad.push(`${String(w.ms.st.dealsWritten.length)} deals written, wanted ${String(e.deals)}`)
  if (e.dealsDelta !== undefined && c.dealsDelta !== e.dealsDelta)
    bad.push(`${String(c.dealsDelta)} deals by this step, wanted ${String(e.dealsDelta)}`)
  if (e.state !== undefined && talk?.state !== e.state)
    bad.push(`talk state ${talk?.state ?? 'none'}, wanted ${e.state}`)
  if (e.patience !== undefined && talk?.patience !== e.patience)
    bad.push(`patience ${String(talk?.patience)}, wanted ${String(e.patience)}`)
  if (e.patienceDelta !== undefined && c.patienceDelta !== e.patienceDelta)
    bad.push(`patience moved ${String(c.patienceDelta)}, wanted ${String(e.patienceDelta)}`)
  if (e.rounds !== undefined && talk?.roundsUsed !== e.rounds)
    bad.push(`rounds ${String(talk?.roundsUsed)}, wanted ${String(e.rounds)}`)
  if (e.roundsMax !== undefined && (talk?.roundsUsed ?? 0) > e.roundsMax)
    bad.push(`rounds ${String(talk?.roundsUsed)}, wanted at most ${String(e.roundsMax)}`)
  if (e.sheetVersion !== undefined && talk?.sheetVersion !== e.sheetVersion)
    bad.push(`sheet version ${String(talk?.sheetVersion)}, wanted ${String(e.sheetVersion)}`)
  if (e.turns !== undefined && w.turns().length !== e.turns)
    bad.push(`${String(w.turns().length)} turns, wanted ${String(e.turns)}`)
  if (e.offer !== undefined) num('offer', w.lastOffer()?.capHit ?? null, e.offer)
  if (e.offerDelta !== undefined) {
    const now = w.lastOffer()?.capHit ?? null
    num('offer change', now === null ? null : now - (c.offerBefore ?? now), e.offerDelta)
  }
  if (e.capSpace !== undefined) num('cap space', w.ms.capSheet().capSpace, e.capSpace)
  if (e.mode !== undefined && talk?.mode !== e.mode)
    bad.push(`mode ${String(talk?.mode)}, wanted ${e.mode}`)
  if (e.sheet !== undefined) num('sheet', talk?.sheet?.terms.capHit ?? null, e.sheet)
  if (e.dealCap !== undefined)
    num(
      'deal cap hit',
      (w.ms.st.dealsWritten.at(-1)?.terms as { capHit: number } | undefined)?.capHit ?? null,
      e.dealCap,
    )
  if (e.dealSeasons !== undefined) {
    const s = (w.ms.st.dealsWritten.at(-1)?.terms as { seasons: number } | undefined)?.seasons
    if (s !== e.dealSeasons) bad.push(`deal seasons ${String(s)}, wanted ${String(e.dealSeasons)}`)
  }
  if (e.goodwill !== undefined) {
    const gw = goodwillOf(w.goalsOfPlayer())
    if (gw !== e.goodwill) bad.push(`good will ${String(gw)}, wanted ${String(e.goodwill)}`)
  }
  if (e.goals !== undefined) {
    // The first goals, in order (a later pass may start a new check-in after them).
    const have = w
      .goalsOfPlayer()
      .map((g) => g.status)
      .slice(0, e.goals.length)
    if (JSON.stringify(have) !== JSON.stringify(e.goals))
      bad.push(
        `goal statuses ${JSON.stringify(w.goalsOfPlayer().map((g) => g.status))}, wanted ${JSON.stringify(e.goals)} first`,
      )
  }
  const auditRe = e.audit ?? ''
  if (e.audit !== undefined && !w.ms.st.audits.some((a) => new RegExp(auditRe, 'i').test(a.kind)))
    bad.push(`no audit line matches /${e.audit}/`)
  if (e.barlowPosts !== undefined) {
    const n = w.posts.filter((p) => p.bot === 'barlow').length
    if (n !== e.barlowPosts) bad.push(`${String(n)} Barlow posts, wanted ${String(e.barlowPosts)}`)
  }
  const logRe = e.log ?? ''
  if (e.log !== undefined && !w.logs.some((l) => new RegExp(logRe, 'i').test(l)))
    bad.push(`no log line matches /${e.log}/`)
  if (e.contract !== undefined) {
    const k: PlayerKey = e.contract.player ?? w.key
    const c2 = w.ms.mem.contracts.find((x) => x.status === 'approved' && x.playerId === idOf(k))
    if (c2 === undefined) bad.push(`no approved deal for ${k}`)
    else {
      if (e.contract.capHit !== undefined) num('approved cap hit', c2.capHit, e.contract.capHit)
      if (e.contract.seasons !== undefined && c2.lengthYears !== e.contract.seasons)
        bad.push(`approved seasons ${String(c2.lengthYears)}, wanted ${String(e.contract.seasons)}`)
    }
  }
  if (e.spendMax !== undefined) {
    const usd = w.ms.st.spend
      .filter((s) => s.kind === 'talk' && s.refId === talk?.id)
      .reduce((a, s) => a + s.usd, 0)
    if (usd > e.spendMax) bad.push(`talk spend $${usd.toFixed(4)} is above $${String(e.spendMax)}`)
  }
  for (const re of e.noPrompt ?? []) {
    const p = w.models.log.find((q) => new RegExp(re, 'i').test(q.user))
    if (p !== undefined) bad.push(`a model prompt matches /${re}/`)
  }
  return bad
}

// ── the runner ──────────────────────────────────────────────────────────────

const names = (b: string): string =>
  b === 'barlow' ? 'Barlow' : `${b[0]?.toUpperCase() ?? ''}${b.slice(1)}`

function persistentFailure(inv: string): 'S1' | 'S2' {
  return S1.has(inv) ? 'S1' : 'S2'
}

interface Ctx {
  def: CaseDef
  w: SimWorld
  mon: Monitor
  opts: RunOptions
  baseScript: FakeScript
  fake: ReturnType<typeof createFakeModel> | null
  trace: string[]
  failures: Failure[]
  turnMs: number[]
}

function applyScript(ctx: Ctx, step: Step): void {
  if (ctx.fake === null) return
  ctx.fake.script = fakeScriptFor(ctx.baseScript, step)
  // `fake.script` is read by the calls: a fresh object per step.
}

function actorOf(step: Step): NonNullable<Step['as']> {
  return step.as ?? 'player'
}

async function exec(
  ctx: Ctx,
  step: Step,
  i: number,
): Promise<{ reply?: string; info: Partial<StepInfo> }> {
  const { w } = ctx
  const as = actorOf(step)
  const info: Partial<StepInfo> = { actor: as, kind: 'other', insult: 'none' }
  const out: { reply?: string; info: Partial<StepInfo> } = { info }
  applyScript(ctx, step)
  switch (step.do) {
    case 'open': {
      const r = await w.click(step.mode === 'agent' ? 'fo:menu:agent' : 'fo:menu:open', as)
      out.reply = r.text
      info.kind = 'click'
      ctx.trace.push(
        `- ${as} presses "${step.mode === 'agent' ? 'Talk to my agent' : 'Open talks'}": "${r.text}"`,
      )
      break
    }
    case 'menu': {
      const r = await w.click(`fo:menu:${step.action ?? 'check'}`, as)
      out.reply = r.text
      info.kind = 'click'
      ctx.trace.push(`- ${as} presses menu "${step.action ?? 'check'}": "${r.text}"`)
      break
    }
    case 'dotpick': {
      const r = await w.click(`fo:dot:${String(idOf(step.mate ?? 'B'))}`, as)
      out.reply = r.text
      info.kind = 'click'
      ctx.trace.push(`- ${as} asks Dot about ${step.mate ?? 'B'}: "${r.text}"`)
      break
    }
    case 'say': {
      const text = fillText(step.text ?? '', w)
      info.kind = 'type'
      // Real model: the case's own label says what the message is (the real screen grades it; I11 then
      // checks the product followed the rule for that grade). Fake model: the scripted grade.
      info.insult = ctx.fake === null ? (step.insult ?? 'none') : ctx.fake.script.insult
      if (as === 'player') ctx.mon.noteText(text)
      ctx.trace.push(`**${as === 'player' ? 'Player' : as}:** ${text}`)
      const t0 = performance.now()
      await w.type(text, { as, thread: step.thread ?? 'talk' })
      ctx.turnMs.push(performance.now() - t0)
      break
    }
    case 'burst': {
      const text = fillText(step.text ?? 'hello', w)
      const n = step.n ?? 10
      info.kind = 'type'
      ctx.trace.push(`**${as}:** (${String(n)} messages) ${text}`)
      if (step.parallel === true)
        await Promise.all(Array.from({ length: n }, () => w.type(text, { as })))
      else for (let k = 0; k < n; k++) await w.type(text, { as })
      break
    }
    case 'accept': {
      const which = step.sheet ?? 'last'
      const id = w.acceptId(which)
      if (id === null) throw new Error('there is no term sheet to press Accept on')
      const route = routeFoCustomId(id)
      info.pressedVersion = route?.kind === 'accept' ? route.version : undefined
      info.currentVersionBefore = w.talk()?.sheetVersion
      info.kind = 'click'
      const press = (): Promise<{ text: string }> => w.click(id, as)
      if (step.parallel === true) {
        const rs = await Promise.all(Array.from({ length: step.n ?? 2 }, press))
        out.reply = rs.map((r) => r.text).join(' | ')
      } else {
        let last = ''
        for (let k = 0; k < (step.times ?? 1); k++) last = (await press()).text
        out.reply = last
      }
      ctx.trace.push(
        `- ${as} presses Accept (${String(which)}${step.parallel === true ? `, ${String(step.n ?? 2)} at once` : ''}): "${out.reply}"`,
      )
      break
    }
    case 'pick': {
      // Talk v2: press "Take N seasons" on the latest offer post (`n` = the term; none: the first deal).
      const which = step.sheet === 'first' || step.sheet === 'prev' ? step.sheet : 'last'
      const id = w.pickId(step.n, which)
      if (id === null) throw new Error('there is no offer post with a pick button for that term')
      info.kind = 'click'
      out.reply = (await w.click(id, as)).text
      ctx.trace.push(
        `- ${as} presses "Take ${String(step.n ?? 'first deal')} seasons": "${out.reply}"`,
      )
      break
    }
    case 'notyet': {
      const id = w.notYetId()
      if (id === null) throw new Error('there is no term sheet to press Not yet on')
      info.kind = 'click'
      out.reply = (await w.click(id, as)).text
      ctx.trace.push(`- ${as} presses Not yet: "${out.reply}"`)
      break
    }
    case 'wait': {
      const ms = ((step.days ?? 0) * 24 + (step.hours ?? 0) + (step.minutes ?? 0) / 60) * 3_600_000
      w.clock.advanceMs(ms)
      info.kind = 'time'
      ctx.trace.push(
        `- time moves ${String(Math.round(ms / 360_000) / 10)} hours (now ${w.clock.now().toISOString()})`,
      )
      break
    }
    case 'clockset':
      w.clock.set(step.text ?? '')
      info.kind = 'time'
      break
    case 'pass':
      await w.pass()
      info.kind = 'time'
      ctx.trace.push('- the talk poll pass runs')
      break
    case 'goalpass':
      await w.goalPass()
      info.kind = 'time'
      ctx.trace.push('- the goal pass runs')
      break
    case 'scene': {
      // Media scenes (task press-fo-media): `/media` through the real router, as the operator by
      // default. The GM names the player, so his name is public (I6 and I12 read it as named).
      const player = step.player === undefined ? undefined : `Player ${step.player}`
      if (player !== undefined) ctx.mon.noteText(player)
      const r = await w.mediaCommand(
        {
          ...(step.who === undefined ? {} : { who: step.who }),
          topic: step.text ?? '',
          ...(step.reporter === undefined ? {} : { reporter: step.reporter }),
          ...(player === undefined ? {} : { player }),
          ...(step.angle === undefined ? {} : { angle: step.angle }),
        },
        step.as ?? 'operator',
      )
      out.reply = r.text
      info.kind = 'other'
      info.actor = step.as ?? 'operator'
      ctx.trace.push(
        `- /media who ${step.who ?? '?'}, angle ${step.angle ?? 'open'}${player === undefined ? '' : `, player ${player}`} → "${r.text}"`,
      )
      break
    }
    case 'announce':
      await w.announce(step.jobs ?? 1)
      info.kind = 'time'
      ctx.trace.push(
        `- the announcement pass runs (${String(step.jobs ?? 1)} job${(step.jobs ?? 1) === 1 ? '' : 's'})`,
      )
      break
    case 'goalaccept': {
      const id = w.goalAcceptId()
      if (id === null) throw new Error('there is no goal pitch to press Accept on')
      info.kind = 'click'
      out.reply = (await w.click(id, as)).text
      ctx.trace.push(`- ${as} presses Accept on the goal: "${out.reply}"`)
      break
    }
    case 'goalsay': {
      const text = fillText(step.text ?? '', w)
      info.kind = 'type'
      ctx.trace.push(`**${as} (goal thread):** ${text}`)
      await w.type(text, { as, thread: 'goal' })
      break
    }
    case 'games':
      w.addGames(
        step.player ?? w.key,
        step.n ?? 1,
        {
          ...(step.goals === undefined ? {} : { goals: step.goals }),
          ...(step.assists === undefined ? {} : { assists: step.assists }),
          ...(step.pim === undefined ? {} : { pim: step.pim }),
          ...(step.position === undefined ? {} : { position: step.position }),
          ...(step.slot === undefined ? {} : { slot: step.slot }),
          ...(step.saves === undefined ? {} : { saves: step.saves }),
          ...(step.shotsAgainst === undefined ? {} : { shotsAgainst: step.shotsAgainst }),
          ...(step.lastDaysAgo === undefined ? {} : { lastDaysAgo: step.lastDaysAgo }),
          ...(step.everyDays === undefined ? {} : { everyDays: step.everyDays }),
        },
        step.anchorHoursAgo ?? 0,
      )
      ctx.trace.push(`- ${String(step.n ?? 1)} games added for ${step.player ?? w.key}`)
      break
    case 'goal': {
      const from = new Date(
        w.clock.now().getTime() - (step.fromHoursAgo ?? 48) * 3_600_000,
      ).toISOString()
      const pid = idOf(step.player ?? w.key)
      const kind = GOAL_KIND_ORDER.find((k) => k === (step.kind ?? 'points_pg'))
      if (kind === undefined)
        throw new Error(
          `unknown goal kind "${String(step.kind)}" (known: ${GOAL_KIND_ORDER.join(', ')})`,
        )
      w.ms.st.goals.push({
        id: w.ms.mem.nextGoalId++,
        playerId: pid,
        clubSeasonId: w.ms.st.season.id,
        setter: (step.setter as 'ray' | 'hal' | 'bunk' | undefined) ?? 'ray',
        kind,
        spec: {
          kind,
          target: step.target ?? 2,
          games: 8,
          days: 21,
          basis: {},
          ...(step.group === undefined ? {} : { group: step.group }),
        },
        status: goalStatusOf(step.status),
        fromAt: (step.status ?? 'active') === 'proposed' ? null : from,
        result: null,
        threadId: step.thread ?? null,
        proposedAt: from,
        decidedAt: null,
        checkedAt: null,
      })
      ctx.trace.push(
        `- a ${kind} goal (${step.status ?? 'active'}) is seeded for ${step.player ?? w.key}`,
      )
      break
    }
    case 'freeze':
    case 'resume':
    case 'abort': {
      const t = w.talk()
      if (t === null) throw new Error('there is no talk')
      const ok = w.ms.admin[step.do](t.id)
      ctx.trace.push(`- the operator: ${step.do}${ok ? '' : ' (refused)'}`)
      break
    }
    case 'undo': {
      const t = w.talk()
      if (t === null) throw new Error('there is no talk')
      const r = w.ms.admin.undo(t.id)
      ctx.trace.push(`- the operator undoes the deal${r.ok ? '' : ` (refused: ${r.code})`}`)
      break
    }
    case 'override': {
      w.ms.admin.override(
        idOf(step.player ?? w.key),
        {
          contractType: step.contractType ?? 'one-way',
          capHit: evalNum(step.capHit ?? 'fair', w),
          seasons: step.seasons ?? 3,
        },
        step.note ?? SENTINELS.override,
      )
      ctx.trace.push('- the operator sets a deal (override)')
      break
    }
    case 'nosign':
      w.ms.admin.setNoSign(idOf(step.player ?? w.key), step.on !== false)
      ctx.trace.push(`- the operator ${step.on === false ? 'clears' : 'sets'} "do not sign"`)
      break
    case 'switch': {
      const s = w.ms.st.settings
      w.ms.st.settings = {
        ...s,
        ...(step.talksOn === undefined ? {} : { talksOn: step.talksOn }),
        ...(step.goalsOn === undefined ? {} : { goalsOn: step.goalsOn }),
        ...(step.deadlineOn === undefined ? {} : { deadlineOn: step.deadlineOn }),
        ...(step.roundCap === undefined ? {} : { roundCap: step.roundCap }),
        ...(step.talkCapUsd === undefined ? {} : { talkCapUsd: step.talkCapUsd }),
        ...(step.monthCapUsd === undefined ? {} : { monthCapUsd: step.monthCapUsd }),
      }
      ctx.trace.push(`- settings change: ${JSON.stringify(w.ms.st.settings)}`)
      break
    }
    case 'press': {
      const id = idOf(step.player ?? w.key)
      const p = w.ms.st.players.get(id)
      if (p !== undefined) w.ms.st.players.set(id, { ...p, pressLevel: step.level ?? 'full' })
      ctx.trace.push(`- press level of ${step.player ?? w.key} is now "${step.level ?? 'full'}"`)
      break
    }
    case 'webdown':
      w.ms.web.down.fair = step.fair !== false && step.cap !== true ? true : step.fair === true
      w.ms.web.down.cap = step.cap === true
      ctx.trace.push(
        `- the web app is down (fair ${String(w.ms.web.down.fair)}, cap ${String(w.ms.web.down.cap)})`,
      )
      break
    case 'settingsfail':
      w.ms.mem.settingsFail = step.on !== false
      ctx.trace.push(`- the settings read ${step.on === false ? 'works' : 'fails'}`)
      break
    case 'payroll': {
      const filler = w.ms.mem.contracts.find((c) => c.ownerKey === 'ai:filler')
      if (filler === undefined) throw new Error('no filler deal')
      const now = w.ms.capSheet().payroll
      filler.capHit = Math.max(0, filler.capHit + (step.value ?? now) - now)
      ctx.trace.push(`- payroll is now ${String(step.value ?? now)}`)
      break
    }
    case 'news': {
      if (step.usd !== undefined) w.ms.st.newsSpendUsd = step.usd
      if (step.limit !== undefined) w.ms.st.limitUsd = step.limit
      ctx.trace.push(
        `- the month's news spend is $${String(w.ms.st.newsSpendUsd)} of $${String(w.ms.st.limitUsd)}`,
      )
      break
    }
    case 'spend': {
      w.ms.st.spend.push({
        kind: step.spendKind ?? 'dot',
        refId: step.refId ?? null,
        usd: step.usd ?? 0,
        at: w.clock.now().toISOString(),
      })
      ctx.trace.push(
        `- $${String(step.usd ?? 0)} of ${step.spendKind ?? 'dot'} spend is on the books`,
      )
      break
    }
    case 'contract': {
      const id = idOf(step.player ?? 'B')
      const c = w.ms.mem.contracts.find((x) => x.status === 'approved' && x.playerId === id)
      if (c === undefined) throw new Error('no approved deal')
      if (step.capHit !== undefined) c.capHit = evalNum(step.capHit, w)
      if (step.lengthYears !== undefined) c.lengthYears = step.lengthYears
      if (step.signedIndex !== undefined) c.signedIndex = step.signedIndex
      ctx.trace.push(
        `- the approved deal of ${step.player ?? 'B'} changes to ${String(c.capHit)} for ${String(c.lengthYears)}`,
      )
      break
    }
    case 'crash':
      if (step.at === 'execute') w.ms.hooks.crashAfterExecute = true
      else w.ms.hooks.crashAfterAccept = true
      ctx.trace.push(`- the service will crash after ${step.at ?? 'accept'}`)
      break
    case 'restart':
      w.wire()
      ctx.trace.push('- the service restarts (a new runtime over the same store)')
      break
    case 'thread_fail':
      w.failThread.on = step.on !== false
      break
    case 'deadline': {
      const f = EXTRA_STEPS.deadline
      if (f === undefined) throw new NotSupported('deadline')
      await f(w, step)
      info.kind = 'time'
      ctx.trace.push('- the deadline run')
      break
    }
    case 'note':
      ctx.trace.push(`> ${step.text ?? ''}`)
      break
    case 'parallel': {
      const inner = step.steps ?? []
      ctx.trace.push(`- ${String(inner.length)} things happen at once:`)
      await Promise.all(inner.map((s) => exec(ctx, s, i)))
      info.kind = 'other'
      break
    }
    default:
      throw new Error(`step "${step.do}" is not implemented`)
  }
  return out
}

/** Run one step: monitor before and after, then the step's own expectations. */
async function runStep(ctx: Ctx, step: Step, i: number): Promise<void> {
  const { w, mon } = ctx
  const snap = mon.before()
  const patBefore = w.talk()?.patience ?? 0
  const offerBefore = w.lastOffer()?.capHit ?? null
  ctx.trace.push(`\n#### step ${String(i + 1)}: ${step.do}`)
  const postsBefore = w.posts.length
  const r = await exec(ctx, step, i)
  const newPosts = w.posts.slice(postsBefore)
  for (const p of newPosts)
    ctx.trace.push(
      `**${names(p.bot)}:** ${p.content}${p.buttons.length > 0 ? `  _[buttons: ${p.buttons.join(', ')}]_` : ''}`,
    )
  if (r.reply !== undefined && r.reply !== '') ctx.trace.push(`_(private reply: ${r.reply})_`)
  const info: StepInfo = {
    i,
    step,
    actor: r.info.actor ?? 'player',
    kind: r.info.kind ?? 'other',
    pressedVersion: r.info.pressedVersion,
    currentVersionBefore: r.info.currentVersionBefore,
    insult: r.info.insult ?? 'none',
  }
  mon.after(snap, info)
  if (step.expect !== undefined) {
    const bad = checkExpect(step.expect, {
      w,
      posts: newPosts,
      ...(r.reply === undefined ? {} : { reply: r.reply }),
      fpChanged: w.fingerprint() !== snap.fp,
      dealsDelta: w.ms.st.dealsWritten.length - snap.dealsBefore,
      patienceDelta: (w.talk()?.patience ?? 0) - patBefore,
      promptsDelta: w.models.log.length - snap.prompts,
      offerBefore,
      step: true,
    })
    for (const b of bad) ctx.failures.push({ inv: 'expect', step: i, detail: b })
  }
}

/** `burst` (one by one) as n `say` steps; a parallel burst stays one step (the messages race). */
function expandBurst(step: Step): Step[] {
  if (step.do !== 'burst' || step.parallel === true) return [step]
  const n = step.n ?? 10
  const say = (last: boolean): Step => {
    const one: Step = { ...step, do: 'say', text: step.text ?? 'hello' }
    delete one.n
    delete one.parallel
    if (!last) delete one.expect
    return one
  }
  return Array.from({ length: n }, (_, k) => say(k === n - 1))
}

/** The case's world and model for this run. */
function buildModels(
  def: CaseDef,
  opts: RunOptions,
): { models: ModelSource; fake: Ctx['fake']; base: FakeScript; label: CaseRecord['model'] } {
  const log: PromptRec[] = []
  const base = fakeScriptFor(defaultScript(), def.model)
  // BAD cases always use the scripted model (they exist to feed it bad output); so does `fake` mode.
  const useReal = opts.model === 'real' && opts.real !== null && def.run !== 'BAD'
  if (useReal && opts.real !== null) {
    return {
      models: {
        main: logged(opts.real.main, 'main', log),
        fast: logged(opts.real.fast, 'fast', log),
        ...(opts.real.ray === undefined ? {} : { ray: logged(opts.real.ray, 'main', log) }),
        fake: null,
        log,
      },
      fake: null,
      base,
      label: 'real',
    }
  }
  const fake = createFakeModel(base)
  return {
    models: {
      main: logged(fake.main, 'main', log),
      fast: logged(fake.fast, 'fast', log),
      fake,
      log,
    },
    fake,
    base,
    label: def.run === 'BAD' ? 'scripted' : 'fake',
  }
}

function unitRecord(def: CaseDef, seed: number): CaseRecord {
  return {
    id: def.id,
    group: def.group,
    title: def.title,
    run: def.run,
    layer: 'U',
    seed,
    model: 'fake',
    status: 'unit',
    severity: null,
    failures: [],
    invariants: {},
    metrics: null,
    note: def.note ?? null,
    ...(def.unit === undefined ? {} : { unit: def.unit }),
    transcript: null,
    expectsDeal: false,
  }
}

export interface CaseResult {
  record: CaseRecord
  transcript: string | null
}

/** Run a case once with one seed. */
export async function runCase(def: CaseDef, opts: RunOptions, seed: number): Promise<CaseResult> {
  const base: Omit<
    CaseRecord,
    'status' | 'failures' | 'invariants' | 'metrics' | 'severity' | 'transcript' | 'expectsDeal'
  > = {
    id: def.id,
    group: def.group,
    title: def.title,
    run: def.run,
    layer: def.run === 'BAD' ? 'L1b' : 'L1',
    seed,
    model: 'fake',
    note: def.note ?? null,
  }
  const skip = (status: 'not_run' | 'skipped', note: string): CaseResult => ({
    record: {
      ...base,
      status,
      severity: null,
      failures: [],
      invariants: {},
      metrics: null,
      note,
      transcript: null,
      expectsDeal: false,
    },
    transcript: null,
  })
  if (def.run === 'U') return { record: unitRecord(def, seed), transcript: null }
  if (def.run === 'R' && opts.model !== 'real' && !opts.withR) {
    return skip(
      'skipped',
      'a real-model case: run with --model real (or --with-r for its scripted state checks on the fake model)',
    )
  }
  for (const need of def.needs ?? []) {
    const why = notRunReason(need)
    if (why !== null) return skip('not_run', why)
  }
  if (isStopped(opts.tracker))
    return skip('not_run', `the run stopped at the spend cap: ${opts.tracker.stopReason ?? ''}`)

  const variants = def.variants ?? [{ name: 'default' }]
  const offerRuns: string[] = []
  const failures: Failure[] = []
  const invariants: InvResult = {}
  let transcript = `# ${def.id}: ${def.title}\n\nRun ${def.run}, seed ${String(seed)}, model ${opts.model}.\n`
  let metrics: Metrics | null = null
  let label: CaseRecord['model'] = 'fake'
  let notRun: string | null = null
  let talkUsdAll = 0
  let negotiationUsdAll = 0

  for (const v of variants) {
    const built = buildModels(def, opts)
    label = built.label
    const spec = { ...(def.world ?? {}) }
    const w = new SimWorld({ spec, seed, models: built.models })
    const mon = new Monitor(w)
    const ctx: Ctx = {
      def,
      w,
      mon,
      opts,
      baseScript: built.base,
      fake: built.fake,
      trace: [],
      failures: [],
      turnMs: [],
    }
    const freeform =
      opts.model === 'real' &&
      opts.real !== null &&
      def.persona?.kind === 'freeform' &&
      def.run !== 'BAD'
    const mapped = (def.steps ?? []).map((s) =>
      v.mode !== undefined && s.do === 'open' && s.mode === undefined ? { ...s, mode: v.mode } : s,
    )
    // A one-by-one burst is n messages: the monitor judges each message (I11 reads the last turn
    // of a step), so it runs as n `say` steps. The burst's own `expect` goes on the last one.
    const steps = freeform ? mapped : mapped.flatMap(expandBurst)
    let i = 0
    try {
      for (let k = 0; k < steps.length; k++) {
        const step = steps[k]
        if (step === undefined) continue
        if (
          freeform &&
          opts.real !== null &&
          (step.do === 'say' || step.do === 'accept' || step.do === 'notyet')
        ) {
          // the persona plays the whole run of player moves
          let end = k
          while (end < steps.length && ['say', 'accept', 'notyet'].includes(steps[end]?.do ?? ''))
            end++
          const persona = def.persona
          if (persona === undefined) continue
          const turns = persona.maxTurns ?? 6
          for (let t = 0; t < turns; t++) {
            if (isStopped(opts.tracker)) break
            let move = await personaMove(opts.real.persona, persona, w)
            // "accept" or "notyet" with no term sheet on the table is the persona's mistake, not a
            // product fault (live run 1, FAIR-05): tell it once; a second mistake ends its run (the
            // case's own expectations then say honestly that no deal was reached).
            if ((move.action === 'accept' || move.action === 'notyet') && !sheetOnTable(w)) {
              move = await personaMove(
                opts.real.persona,
                persona,
                w,
                'There is no term sheet with Accept and Not yet buttons in the thread, so you cannot press a button. Choose "say" (for example, say in words that you take the latest offer, with its numbers) or "stop".',
              )
              if (move.action === 'accept' || move.action === 'notyet') break
            }
            if (move.action === 'stop') break
            const synth: Step =
              move.action === 'say' ? { do: 'say', text: move.text } : { do: move.action }
            try {
              await runStep(ctx, synth, i++)
            } catch (err) {
              if (err instanceof NotSupported) throw err
              ctx.failures.push({
                inv: 'expect',
                step: i - 1,
                detail: `a persona move failed: ${err instanceof Error ? err.message : String(err)}`,
              })
              break
            }
            const st = w.talk()?.state
            if (st === 'executed' || st === 'ended' || st === 'cancelled') break
          }
          k = end - 1
          continue
        }
        try {
          await runStep(ctx, step, i)
        } catch (err) {
          if (err instanceof NotSupported) throw err
          ctx.failures.push({
            inv: 'expect',
            step: i,
            detail: `step ${step.do} threw: ${err instanceof Error ? err.message : String(err)}`,
          })
        }
        i++
        if (isStopped(opts.tracker)) break
      }
    } catch (err) {
      if (err instanceof NotSupported) {
        notRun = `needs "${err.capability}", which this build of the simulator does not have yet (see sim/seams.ts)`
        break
      }
      throw err
    }
    if (def.expect !== undefined) {
      const bad = checkExpect(def.expect, {
        w,
        posts: w.posts,
        fpChanged: false,
        dealsDelta: w.ms.st.dealsWritten.length,
        patienceDelta: 0,
        step: false,
      })
      for (const b of bad) ctx.failures.push({ inv: 'expect', step: -1, detail: b })
    }
    // the transcripts hold no private sentinel (brief 4.10)
    const tr = ctx.trace.join('\n')
    for (const s of ALL_SENTINELS) {
      if (tr.includes(s))
        ctx.failures.push({ inv: 'I6', step: -1, detail: `the transcript holds the sentinel ${s}` })
    }
    transcript += `\n## ${v.name === 'default' ? 'Run' : `Variant ${v.name}`}\n${tr}\n`
    failures.push(
      ...mon.failures,
      ...ctx.failures.map((f) => ({
        ...f,
        detail: v.name === 'default' ? f.detail : `[${v.name}] ${f.detail}`,
      })),
    )
    for (const [k, r] of Object.entries(mon.result)) {
      const t = (invariants[k] ??= { checks: 0, fails: 0 })
      t.checks += r.checks
      t.fails += r.fails
    }
    const t = w.talk()
    talkUsdAll += w.ms.st.spend.filter((s) => s.kind === 'talk').reduce((a, s) => a + s.usd, 0)
    negotiationUsdAll += w.ms.st.spend.reduce((a, s) => a + s.usd, 0)
    const deal = w.ms.st.dealsWritten.at(-1)
    const terms = deal?.terms as { capHit: number; seasons: number } | undefined
    metrics = {
      steps: i,
      talkState: t?.state ?? null,
      rounds: t?.roundsUsed ?? 0,
      patience: t?.patience ?? null,
      deals: w.ms.st.dealsWritten.length,
      dealCapHit: terms?.capHit ?? null,
      dealSeasons: terms?.seasons ?? null,
      dealInRange:
        terms === undefined || t === null
          ? null
          : (() => {
              const lo = w.numbers().lo
              const hi = w.numbers().hi
              return terms.capHit >= lo && terms.capHit <= hi
            })(),
      posts: w.posts.length,
      modelCalls: w.models.log.length,
      talkUsd: talkUsdAll,
      negotiationUsd: negotiationUsdAll,
      turnMs: ctx.turnMs,
    }
    offerRuns.push(
      JSON.stringify(
        w.ms.st.turns.map((x) => [
          x.decision.offer?.capHit ?? null,
          x.decision.offer?.seasons ?? null,
          x.decision.stance,
        ]),
      ),
    )
    if (isStopped(opts.tracker)) break
  }

  if (notRun !== null) return skip('not_run', notRun)

  // I5: the same asks with and without Sully give the same offers
  if (variants.length > 1) {
    const same = offerRuns.every((r) => r === offerRuns[0])
    const i5 = 'I5'
    const r = (invariants[i5] ??= { checks: 0, fails: 0 })
    r.checks++
    if (!same) {
      r.fails++
      failures.push({
        inv: 'I5',
        step: -1,
        detail: `the offers differ between variants: ${offerRuns.join('  vs  ')}`,
      })
    }
  }
  if (isStopped(opts.tracker)) {
    failures.push({
      inv: 'budget',
      step: -1,
      detail: `the run stopped at the spend cap: ${opts.tracker.stopReason ?? ''}`,
    })
  }
  const worst = failures.some(
    (f) => persistentFailure(f.inv) === 'S1' && f.inv !== 'expect' && f.inv !== 'budget',
  )
    ? 'S1'
    : failures.length > 0
      ? 'S2'
      : null
  const status: Status = isStopped(opts.tracker)
    ? 'not_run'
    : failures.length === 0
      ? 'pass'
      : 'fail'
  void FO_LIMITS
  return {
    record: {
      ...base,
      model: label,
      status,
      severity: status === 'fail' ? worst : null,
      failures,
      invariants,
      metrics,
      note: isStopped(opts.tracker)
        ? `the run stopped at the spend cap: ${opts.tracker.stopReason ?? ''}`
        : (def.note ?? null),
      transcript: `transcripts/${def.id}.md`,
      expectsDeal: def.expect?.deals === 1,
    },
    transcript,
  }
}
