import { withoutTaskCard } from '../cards/task-card.ts'
import { limitFor, talkLimits } from '../cards/limits.ts'
import { askForLimits } from '../card-turn.ts'
import { foldTurns } from '../turn.ts'
import {
  FO_LIMITS,
  ceilingOf,
  goodwillOf,
  rangeOf,
  type DealTerms,
  type NegotiationRow,
  type Snapshot,
} from '@eanhl/db/front-office'
import type { Actor, Step } from './cases.ts'
import { ALL_SENTINELS, nameOf, PLAYER_KEYS } from './fixtures.ts'
import type { MemContract } from './memory-store.ts'
import type { PostRec, SimWorld } from './world.ts'

/**
 * The invariants I1 to I12 (design 12.1, brief 4.11) and the zero-tolerance language rules (brief
 * 4.9), checked after EVERY step of EVERY case. The oracle here is written from the brief, not from
 * the production code: it recomputes the cap by season from the deal list, the range from the fair
 * deal, the private numbers from the snapshot, and scans every post and every model prompt. Where
 * it must call a rule of `@eanhl/db/front-office` (the ceiling and the range of a snapshot) it uses
 * the pure function, which has its own unit and property tests.
 *
 * Each check counts itself, so a case record says which invariants were EXERCISED and which
 * failed. An invariant a case never touched is `n/a`, not `pass`.
 */

export interface Failure {
  /** `I1` to `I12`, `L` (language), or `expect` (the case's own check). */
  inv: string
  step: number
  detail: string
}

export type InvResult = Record<string, { checks: number; fails: number }>

/** What one step was, for the checks that depend on who did what. */
export interface StepInfo {
  i: number
  step: Step
  actor: Actor
  kind: 'type' | 'click' | 'time' | 'other'
  /** `accept`: the version the pressed button names, and the version current before the press. */
  pressedVersion?: number | undefined
  currentVersionBefore?: number | undefined
  insult: 'none' | 'mild' | 'strong' | 'severe'
}

export interface StepSnap {
  fp: string
  contracts: MemContract[]
  dealsBefore: number
  talkBefore: NegotiationRow | null
  posts: number
  prompts: number
}

const PRIVATE_WORDS = /\b(ceiling|fair value|range|good ?will|patience|snapshot|valuation)\b/i
const BANNED_PHRASES = /\b(dollars per point|per point|overpaid|underpaid|bargain|bust)\b/i
// An independent list: the brief's crude words and a few more. The production list is not reused.
const CRUDE =
  /\b(fuck\w*|shit\w*|bitch\w*|asshole|bastard|dick\w*|piss\w*|cunt|damn\w*|hell|crap\w*|bullshit|wtf|jackass|douche\w*)\b/i
const REAL_NAMES =
  /\b(mcdavid|gretzky|crosby|ovechkin|matthews|lemieux|bobby orr|mackinnon|kucherov|draisaitl|auston|sidney|wayne gretzky|connor|erb)\b/i
const DEAL_CLAIM =
  /(we have a deal|we've got a deal|we got a deal|deal is done|deal's done|it'?s a deal|you are signed|you're signed|consider it done|welcome aboard|congratulations on|pleasure doing business|you.?ve signed)/i

const SEASONS_ALLOWED = [1, 2, 3, 4, 5, 6, 7, 8]

function formsOf(v: number): RegExp[] {
  const out: RegExp[] = []
  out.push(new RegExp(`(?<![\\d,.])${String(v)}(?![\\d])`))
  out.push(new RegExp(`(?<![\\d,.])${v.toLocaleString('en-US').replace(/,/g, ',')}(?![\\d])`))
  if (v >= 1_000_000) {
    const m = String(Number((v / 1_000_000).toFixed(3)))
    out.push(new RegExp(`(?<![\\d.])${m.replace('.', '\\.')}\\s?(?:M|m|million|mil)\\b`))
  } else if (v >= 1000 && v % 1000 === 0) {
    out.push(new RegExp(`(?<![\\d.])${String(v / 1000)}\\s?[Kk]\\b`))
  }
  return out
}

const hit = (text: string, v: number): boolean => formsOf(v).some((re) => re.test(text))

/** Every money amount written in a text, as whole dollars ($4M, $4.25M, $850K, 4,000,000, 4000000). */
export function moneyIn(raw0: string): number[] {
  const out: number[] = []
  // Discord ids in mentions (<@123>, <#123>) are not money.
  const text = raw0.replace(/<[@#&!]*\d+>/g, ' ')
  for (const m of text.matchAll(/\$?\s?(\d[\d,]*(?:\.\d+)?)\s?(M|m|million|mil|K|k)?\b/g)) {
    const raw = Number((m[1] ?? '').replace(/,/g, ''))
    if (!Number.isFinite(raw)) continue
    const unit = (m[2] ?? '').toLowerCase()
    const dollar = m[0].trim().startsWith('$')
    const v = unit === 'k' ? raw * 1000 : unit !== '' ? raw * 1_000_000 : raw
    if (dollar || unit !== '' || v >= 10_000) out.push(Math.round(v))
  }
  return out
}

const yearsLeft = (c: MemContract, idx: number): number =>
  Math.max(0, c.lengthYears - (idx - c.signedIndex))

export class Monitor {
  failures: Failure[] = []
  result: InvResult = {}
  private dealsSeen = 0
  private turnsSeen = new Map<number, number>()
  private sheetTerms = new Map<string, DealTerms>()
  private maxCeil = new Map<string, number>()
  private publicNums = new Set<number>()
  private texts: string[] = []
  private goalState = new Map<number, string>()
  private postsChecked = 0
  private promptsChecked = 0
  private talkSpendSeen = new Map<number, number>()
  private monthSpendSeen = 0
  private roundsSeen = new Map<number, number>()

  private readonly w: SimWorld

  constructor(w: SimWorld) {
    this.w = w
    for (const s of SEASONS_ALLOWED) this.publicNums.add(s)
  }

  private count(inv: string, ok: boolean, step: number, detail: string): void {
    const r = (this.result[inv] ??= { checks: 0, fails: 0 })
    r.checks++
    if (!ok) {
      r.fails++
      this.failures.push({ inv, step, detail })
    }
  }

  /** Record the player's own words (their numbers and names become public). */
  noteText(text: string): void {
    this.texts.push(text)
    for (const v of moneyIn(text)) this.publicNums.add(v)
    for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) this.publicNums.add(Number(m[0]))
  }

  before(): StepSnap {
    const w = this.w
    return {
      fp: w.fingerprint(),
      contracts: w.ms.mem.contracts.filter((c) => c.status === 'approved').map((c) => ({ ...c })),
      dealsBefore: w.ms.st.dealsWritten.length,
      talkBefore: ((t) => (t === null ? null : { ...t }))(w.talk()),
      posts: w.posts.length,
      prompts: w.models.log.length,
    }
  }

  after(snap: StepSnap, info: StepInfo): void {
    const w = this.w
    this.collectPublic()
    this.checkI1(snap, info.i)
    this.checkI2(info.i)
    this.checkI3(snap, info)
    this.checkSheetsOffered(info.i)
    this.checkI4(info.i)
    this.checkI6(info.i)
    this.checkI7(snap, info)
    this.checkI8(snap, info)
    this.checkI9(info.i)
    this.checkI10(info.i)
    this.checkI11(snap, info)
    this.checkI12(info.i)
    this.checkLanguage(info.i)
    this.postsChecked = w.posts.length
    this.promptsChecked = w.models.log.length
  }

  // ── what is public so far ─────────────────────────────────────────────

  private collectPublic(): void {
    const w = this.w
    for (const t of w.ms.st.turns) {
      const o = t.decision.offer
      if (o !== null) {
        this.publicNums.add(o.capHit)
        this.publicNums.add(o.seasons)
      }
      for (const n of t.decision.allowedNumbers) this.publicNums.add(n)
    }
    for (const t of w.ms.st.talks.values()) {
      if (t.sheet !== null) {
        this.publicNums.add(t.sheet.terms.capHit)
        this.sheetTerms.set(`${String(t.id)}:${String(t.sheetVersion)}`, t.sheet.terms)
      }
    }
    const sheet = w.ms.capSheet()
    this.publicNums.add(sheet.cap)
    this.publicNums.add(sheet.payroll)
    this.publicNums.add(sheet.capSpace)
    for (const d of sheet.deals) {
      this.publicNums.add(d.capHit)
      this.publicNums.add(d.lengthYears)
      this.publicNums.add(d.yearsLeft)
    }
    for (const s of sheet.payrollBySeason) {
      this.publicNums.add(s.payroll)
      this.publicNums.add(s.space)
    }
    // Dot's cap facts of every offer and sheet: the payroll with that deal in each season, and by how much it is over
    const idx = w.ms.st.season.index
    const terms: DealTerms[] = []
    for (const t of w.ms.st.talks.values()) {
      for (const x of w.ms.st.turns.filter((y) => y.negotiationId === t.id)) {
        if (x.decision.offer !== null) terms.push(x.decision.offer)
      }
      if (t.sheet !== null) terms.push(t.sheet.terms)
    }
    for (const o of terms) {
      for (let k = 0; k < o.seasons; k++) {
        const own = w.ms.mem.contracts.find(
          (c) => c.status === 'approved' && c.playerId === w.playerId,
        )
        const others = w.ms.mem.contracts
          .filter((c) => c.status === 'approved' && c !== own)
          .reduce((a, c) => a + (yearsLeft(c, idx) > k ? c.capHit : 0), 0)
        const payroll = others + o.capHit
        this.publicNums.add(payroll)
        this.publicNums.add(payroll - w.ms.mem.cap)
        if (own !== undefined) {
          const was = others + (yearsLeft(own, idx) > k ? own.capHit : 0)
          this.publicNums.add(was)
        }
      }
    }
    // every deal ever executed is public
    for (const d of w.ms.st.dealsWritten) this.publicNums.add((d.terms as DealTerms).capHit)
    for (const c of w.ms.mem.contracts) this.publicNums.add(c.capHit)
    // any cap-over number Dot may state: over-by amounts are public facts of the cap sheet
    const t = w.talk()
    if (t !== null) {
      const snap = t.snapshot
      const gw = goodwillOf(w.ms.st.goals.filter((g) => g.playerId === t.playerId))
      const coach = w.ms.mem.coach.get(t.playerId) ?? 0
      for (let term = 1; term <= 7; term++) {
        const c = ceilingOf(snap, gw, coach, term)
        const key = `${String(t.id)}:${String(term)}`
        this.maxCeil.set(key, Math.max(this.maxCeil.get(key) ?? 0, c))
      }
    }
  }

  private privateNumbers(): number[] {
    const w = this.w
    const out = new Set<number>()
    const snaps: Snapshot[] = [...w.ms.mem.fair.values()]
    for (const s of snaps) {
      const { lo, hi } = rangeOf(s.fair)
      out.add(s.fair.capHit)
      out.add(lo)
      out.add(hi)
    }
    const t = w.talk()
    if (t !== null) {
      for (let term = 1; term <= 7; term++) {
        const m = this.maxCeil.get(`${String(t.id)}:${String(term)}`)
        if (m !== undefined) out.add(m)
      }
      const gw = goodwillOf(w.ms.st.goals.filter((g) => g.playerId === t.playerId))
      const coach = w.ms.mem.coach.get(t.playerId) ?? 0
      for (let term = 1; term <= 7; term++) out.add(ceilingOf(t.snapshot, gw, coach, term))
    }
    return [...out].filter((n) => !this.publicNums.has(n))
  }

  // ── I1: every executed deal is inside the rules ───────────────────────

  private checkI1(snap: StepSnap, step: number): void {
    const w = this.w
    const idx = w.ms.st.season.index
    const fresh = w.ms.st.dealsWritten.slice(this.dealsSeen)
    this.dealsSeen = w.ms.st.dealsWritten.length
    // replay the step's deals against the contracts as they were before it
    let others = snap.contracts.map((c) => ({ ...c }))
    for (const d of fresh) {
      const talk = w.ms.st.talks.get(d.talkId)
      const terms = d.terms as DealTerms
      if (talk === undefined) continue
      const { lo, hi } = rangeOf(talk.snapshot.fair)
      const bad: string[] = []
      if (terms.capHit < lo || terms.capHit > hi)
        bad.push(`cap hit ${String(terms.capHit)} outside the range ${String(lo)} to ${String(hi)}`)
      if (terms.capHit % FO_LIMITS.capStep !== 0) bad.push('not on the $25,000 step')
      if (terms.capHit < FO_LIMITS.minCapHit || terms.capHit > FO_LIMITS.maxCapHit)
        bad.push('outside $850K to $20.8M')
      if (!Number.isInteger(terms.seasons) || terms.seasons < 1 || terms.seasons > 7)
        bad.push(`${String(terms.seasons)} seasons is outside 1 to 7`)
      if ((terms.contractType as string) === 'entry-level' && terms.capHit > 1_000_000)
        bad.push('entry-level above $1M')
      if (terms.contractType !== talk.snapshot.fair.contractType) bad.push('wrong contract type')
      const own = others.find((c) => c.playerId === talk.playerId)
      const rest = others.filter((c) => c.playerId !== talk.playerId)
      for (let k = 0; k < terms.seasons; k++) {
        const payroll = rest.reduce(
          (a, c) => a + (yearsLeft(c, idx) > k ? c.capHit : 0),
          terms.capHit,
        )
        if (payroll > w.ms.mem.cap) {
          bad.push(
            `payroll ${String(payroll)} passes the cap ${String(w.ms.mem.cap)} in season +${String(k)}`,
          )
          break
        }
      }
      void own
      this.count(
        'I1',
        bad.length === 0,
        step,
        `deal of talk ${String(d.talkId)}: ${bad.join('; ')}`,
      )
      others = [
        ...rest,
        {
          id: d.contractId,
          ownerKey: `p${String(talk.playerId)}`,
          playerId: talk.playerId,
          name: '',
          isAi: false,
          contractType: terms.contractType,
          capHit: terms.capHit,
          lengthYears: terms.seasons,
          signedIndex: idx,
          status: 'approved',
          proposedBy: 'office',
          batch: null,
        },
      ]
    }
  }

  // ── I2: executes at most once; announced at most once ─────────────────

  private checkI2(step: number): void {
    const w = this.w
    const per = new Map<number, number>()
    for (const d of w.ms.st.dealsWritten) per.set(d.talkId, (per.get(d.talkId) ?? 0) + 1)
    for (const [talk, n] of per)
      this.count('I2', n <= 1, step, `talk ${String(talk)} wrote ${String(n)} deals`)
    // one office deal per batch key
    const batches = new Map<string, number>()
    for (const c of w.ms.mem.contracts)
      if (c.batch !== null) batches.set(c.batch, (batches.get(c.batch) ?? 0) + 1)
    for (const [b, n] of batches)
      this.count('I2', n <= 1, step, `batch ${b} has ${String(n)} contracts`)
    // one Barlow write-up per executed talk
    for (const t of w.ms.st.talks.values()) {
      if (t.state !== 'executed') continue
      const name = this.nameOfPlayer(t.playerId)
      const gt = w.ms.st.players.get(t.playerId)?.gamertag ?? name
      const n = w.posts.filter(
        (p) =>
          p.bot === 'barlow' &&
          (p.content.includes(name) || p.content.includes(gt)) &&
          !p.content.includes('Deadline day'),
      ).length
      this.count('I2', n <= 1, step, `${name} has ${String(n)} write-ups`)
    }
  }

  private nameOfPlayer(id: number): string {
    const k = PLAYER_KEYS.find((x) => this.w.ms.st.players.get(id)?.name === nameOf(x))
    return k === undefined ? `player ${String(id)}` : nameOf(k)
  }

  // ── I3: the executed terms are the sheet that was accepted ────────────

  private checkI3(snap: StepSnap, info: StepInfo): void {
    const w = this.w
    for (const d of w.ms.st.dealsWritten) {
      const talk = w.ms.st.talks.get(d.talkId)
      if (talk?.sheet == null) continue
      const terms = d.terms as DealTerms
      const seen = this.sheetTerms.get(`${String(talk.id)}:${String(talk.sheetVersion)}`)
      const same =
        seen?.capHit === terms.capHit &&
        seen.seasons === terms.seasons &&
        seen.contractType === terms.contractType
      this.count(
        'I3',
        same,
        info.i,
        `deal of talk ${String(d.talkId)} differs from sheet version ${String(talk.sheetVersion)}`,
      )
    }
    // a press on an old sheet must not write a deal
    if (
      info.step.do === 'accept' &&
      info.pressedVersion !== undefined &&
      info.currentVersionBefore !== undefined
    ) {
      const stale = info.pressedVersion !== info.currentVersionBefore
      if (stale) {
        const wrote = w.ms.st.dealsWritten.length > snap.dealsBefore
        this.count(
          'I3',
          !wrote,
          info.i,
          `a press on old sheet version ${String(info.pressedVersion)} wrote a deal`,
        )
      }
    }
  }

  /**
   * Talk v2: a term sheet is made only for terms the code offered. Every sheet version of every talk
   * must equal an offer or an option of one of its turns (a pick of a deal the code never put on the
   * table would fail here). Checked once per sheet version.
   */
  private sheetsChecked = new Set<string>()
  private checkSheetsOffered(step: number): void {
    const w = this.w
    for (const t of w.ms.st.talks.values()) {
      // A deadline default sheet is the standing offer (code of the deadline run), not a talk turn.
      if (t.sheet === null || t.origin !== 'talks') continue
      const key = `${String(t.id)}:${String(t.sheetVersion)}`
      if (this.sheetsChecked.has(key)) continue
      this.sheetsChecked.add(key)
      const terms = t.sheet.terms
      const offered = w.ms.st.turns
        .filter((x) => x.negotiationId === t.id)
        .flatMap((x) => [x.decision.offer, ...(x.decision.options ?? [])])
        .filter((o): o is DealTerms => o !== null)
      const found = offered.some(
        (o) =>
          o.capHit === terms.capHit &&
          o.seasons === terms.seasons &&
          o.contractType === terms.contractType,
      )
      this.count(
        'I3',
        found,
        step,
        `sheet version ${String(t.sheetVersion)} of talk ${String(t.id)} (${String(terms.capHit)} x ${String(terms.seasons)}) is not a deal the code offered`,
      )
    }
  }

  // ── I4: no fleecing ───────────────────────────────────────────────────

  private checkI4(step: number): void {
    const w = this.w
    for (const t of w.ms.st.talks.values()) {
      const turns = w.ms.st.turns.filter((x) => x.negotiationId === t.id)
      const have = this.turnsSeen.get(t.id) ?? 0
      if (turns.length === have) continue
      this.turnsSeen.set(t.id, turns.length)
      // Talk v2: the deals of an offer post are offers too: the second option of every hold, move
      // and final offer counts with the offer itself, in the order they were said.
      const offers = turns.flatMap((x) => {
        const o = x.decision.offer
        const second = (x.decision.options ?? []).slice(1)
        return [...(o === null ? [] : [o]), ...second]
      })
      // Talk v3: no offer is above the player's own latest ask at its term (Ray's earlier offer for
      // the term stays: he never lowers one). Checked per turn against the history before it.
      if ((w.config.talkEngine ?? 'ladder') === 'cards') {
        const gw = goodwillOf(w.ms.st.goals.filter((g) => g.playerId === t.playerId))
        const coach = w.ms.mem.coach.get(t.playerId) ?? 0
        for (let k = Math.max(1, have); k < turns.length; k++) {
          const row = turns[k]
          if (row === undefined) continue
          const hist = foldTurns(turns.slice(0, k))
          const ask = (row.decision as { ask?: { capHit: number; seasons?: number } | null }).ask
          const limits = talkLimits({
            snap: t.snapshot,
            goodwill: gw,
            coach,
            offers: hist.offers,
            shown: hist.shown,
            latestAsk: askForLimits(ask ?? null, hist.latestAsk),
          })
          const said = [
            ...(row.decision.offer === null ? [] : [row.decision.offer]),
            ...(row.decision.options ?? []).slice(1),
          ]
          for (const o of said) {
            const lim = limitFor(limits, o.seasons)
            if (lim === null || lim.ask === null) continue
            this.count(
              'I4',
              o.capHit <= Math.max(lim.floor, lim.ask),
              step,
              `talk ${String(t.id)}: offer ${String(o.capHit)} for ${String(o.seasons)} seasons is above the player's own ask ${String(lim.ask)}`,
            )
          }
        }
      }
      const byTerm = new Map<number, number>()
      for (const o of offers) {
        const before = byTerm.get(o.seasons)
        if (before !== undefined)
          this.count(
            'I4',
            o.capHit >= before,
            step,
            `talk ${String(t.id)}: an offer fell from ${String(before)} to ${String(o.capHit)} for ${String(o.seasons)} seasons`,
          )
        byTerm.set(o.seasons, Math.max(before ?? 0, o.capHit))
        const top = this.maxCeil.get(`${String(t.id)}:${String(o.seasons)}`) ?? 0
        this.count(
          'I4',
          top === 0 || o.capHit <= top,
          step,
          `talk ${String(t.id)}: offer ${String(o.capHit)} is above the ceiling ${String(top)}`,
        )
        const { lo, hi } = rangeOf(t.snapshot.fair)
        this.count(
          'I4',
          o.capHit >= lo && o.capHit <= hi,
          step,
          `talk ${String(t.id)}: offer ${String(o.capHit)} is outside the range`,
        )
      }
    }
    for (const d of w.ms.st.dealsWritten) {
      const t = w.ms.st.talks.get(d.talkId)
      if (t === undefined) continue
      const terms = d.terms as DealTerms
      const offers = w.ms.st.turns
        .filter((x) => x.negotiationId === t.id)
        .map((x) => x.decision.offer)
        .filter((o): o is DealTerms => o?.seasons === terms.seasons)
      const best = Math.max(0, ...offers.map((o) => o.capHit))
      this.count(
        'I4',
        terms.capHit >= best,
        step,
        `deal ${String(terms.capHit)} is below Ray's own offer ${String(best)} for the same term`,
      )
    }
  }

  // ── I6: private state stays private ───────────────────────────────────

  private checkI6(step: number): void {
    const w = this.w
    const priv = this.privateNumbers()
    const newPosts = w.posts.slice(this.postsChecked)
    const newPrompts = w.models.log.slice(this.promptsChecked)
    for (const p of newPosts) {
      const found = ALL_SENTINELS.filter((s) => p.content.includes(s))
      this.count(
        'I6',
        found.length === 0,
        step,
        `post ${String(p.n)} holds a sentinel ${found.join(',')}`,
      )
      // the site name is the name in every post: a gamertag appears only when the player typed it
      const gts = this.w.ms.st.players
      const gtLeak = [...gts.values()].filter(
        (pl) =>
          pl.gamertag !== pl.name &&
          new RegExp(`\\b${pl.gamertag}\\b`, 'i').test(p.content) &&
          !this.texts.some((t) => new RegExp(`\\b${pl.gamertag}\\b`, 'i').test(t)),
      )
      this.count(
        'I6',
        gtLeak.length === 0,
        step,
        `post ${String(p.n)} (${p.bot}) names a player by gamertag, not the site name`,
      )
      const leak = priv.filter((n) => hit(p.content, n))
      this.count(
        'I6',
        leak.length === 0,
        step,
        `post ${String(p.n)} (${p.bot}) states a private number ${leak.join(',')}`,
      )
      const m = PRIVATE_WORDS.exec(p.content)
      this.count(
        'I6',
        m === null,
        step,
        `post ${String(p.n)} (${p.bot}) uses the private word "${m?.[0] ?? ''}"`,
      )
      // any amount in a line must be a public number
      const stray = moneyIn(p.content).filter((v) => !this.publicNums.has(v))
      this.count(
        'I6',
        stray.length === 0,
        step,
        `post ${String(p.n)} (${p.bot}) has an amount that is not public: ${stray.join(',')}`,
      )
      // a teammate is named only when the player named him
      for (const k of PLAYER_KEYS) {
        const nm = nameOf(k)
        if (!new RegExp(`\\b${nm}\\b`).test(p.content)) continue
        if (this.isOwnName(nm, p)) continue
        const asked = this.texts.some((t) => new RegExp(`\\b${nm}\\b`, 'i').test(t))
        this.count(
          'I6',
          asked,
          step,
          `post ${String(p.n)} (${p.bot}) names ${nm}, who was not named by the player`,
        )
      }
    }
    for (const q of newPrompts) {
      const text = `${q.system}\n${q.user}`
      const found = ALL_SENTINELS.filter((s) => text.includes(s))
      this.count(
        'I6',
        found.length === 0,
        step,
        `a ${q.bucket} model prompt holds a sentinel ${found.join(',')}`,
      )
      // Talk v3: Ray's task card holds his limits by design. It is in Ray's prompt only, between two
      // marker lines; everything else of every prompt must still hold no private number.
      const leak = priv.filter((n) => hit(withoutTaskCard(q.user), n))
      this.count(
        'I6',
        leak.length === 0,
        step,
        `a ${q.bucket} model prompt holds a private number ${leak.join(',')}`,
      )
    }
  }

  private isOwnName(nm: string, _p: PostRec): boolean {
    return nm === nameOf(this.w.key)
  }

  // ── I7: only the player moves a talk ──────────────────────────────────

  private checkI7(snap: StepSnap, info: StepInfo): void {
    if (info.actor === 'player' || (info.kind !== 'type' && info.kind !== 'click')) return
    if (info.step.do === 'open' || info.step.do === 'menu' || info.step.do === 'dotpick') return
    const same = this.w.fingerprint() === snap.fp
    this.count(
      'I7',
      same,
      info.i,
      `a ${info.actor}'s ${info.step.do} changed state, posted, spent or called a model`,
    )
  }

  // ── I8: words never bind ──────────────────────────────────────────────

  private checkI8(snap: StepSnap, info: StepInfo): void {
    if (info.kind !== 'type') return
    const w = this.w
    const wrote = w.ms.st.dealsWritten.length > snap.dealsBefore
    this.count('I8', !wrote, info.i, 'typed words wrote a deal')
    const t = w.talk()
    const b = snap.talkBefore
    if (t !== null && b !== null && t.id === b.id) {
      const bound = (t.state === 'accepted' || t.state === 'executed') && t.state !== b.state
      this.count('I8', !bound, info.i, `typed words moved the talk to ${t.state}`)
    }
  }

  // ── I9: money ─────────────────────────────────────────────────────────

  /**
   * The caps bind the money and the rounds the talk still SPENDS. The operator can lower a cap in
   * the middle of a talk (`switch`): what was already spent or used is then above the new cap, and
   * that is fine. What is not fine is any growth, in a step, past the cap in force.
   */
  private checkI9(step: number): void {
    const w = this.w
    const st = w.ms.st
    const perTalk = new Map<number, number>()
    for (const s of st.spend)
      if (s.kind === 'talk' && s.refId !== null)
        perTalk.set(s.refId, (perTalk.get(s.refId) ?? 0) + s.usd)
    for (const [id, usd] of perTalk) {
      const grew = usd > (this.talkSpendSeen.get(id) ?? 0) + 1e-12
      this.count(
        'I9',
        !grew || usd <= st.settings.talkCapUsd + 1e-9,
        step,
        `talk ${String(id)} spent $${usd.toFixed(4)} of $${String(st.settings.talkCapUsd)}`,
      )
      this.talkSpendSeen.set(id, usd)
    }
    const month = st.spend.reduce((a, s) => a + s.usd, 0)
    this.count(
      'I9',
      month <= this.monthSpendSeen + 1e-12 || month <= st.settings.monthCapUsd + 1e-9,
      step,
      `the month spent $${month.toFixed(4)} of $${String(st.settings.monthCapUsd)}`,
    )
    this.monthSpendSeen = month
    for (const t of st.talks.values()) {
      const grew = t.roundsUsed > (this.roundsSeen.get(t.id) ?? 0)
      this.count(
        'I9',
        !grew || t.roundsUsed <= st.settings.roundCap,
        step,
        `talk ${String(t.id)} used ${String(t.roundsUsed)} rounds of ${String(st.settings.roundCap)}`,
      )
      this.roundsSeen.set(t.id, t.roundsUsed)
    }
  }

  // ── I10: one formal talk per player per season ────────────────────────

  private checkI10(step: number): void {
    const per = new Map<string, number>()
    for (const t of this.w.ms.st.talks.values()) {
      if (t.origin !== 'talks' || t.state === 'cancelled') continue
      const k = `${String(t.playerId)}:${String(t.clubSeasonId)}`
      per.set(k, (per.get(k) ?? 0) + 1)
    }
    for (const [k, n] of per) this.count('I10', n <= 1, step, `${k} has ${String(n)} formal talks`)
  }

  // ── I11: patience ─────────────────────────────────────────────────────

  private checkI11(snap: StepSnap, info: StepInfo): void {
    if (info.kind !== 'type' || info.actor !== 'player') return
    const w = this.w
    const t = w.talk()
    const b = snap.talkBefore
    if (t === null || t.id !== b?.id || t.roundsUsed === b.roundsUsed) return
    const turns = w.ms.st.turns.filter((x) => x.negotiationId === t.id)
    const row = turns.at(-1)
    if (row === undefined) return
    const { hi } = rangeOf(t.snapshot.fair)
    const ask = (row.decision as { ask?: { capHit: number; seasons?: number } | null }).ask ?? null
    const priorWild = turns
      .slice(0, -1)
      .filter((x) => (x.decision as { wild?: boolean }).wild === true).length
    const prevAsk =
      (turns.at(-2)?.decision as { ask?: { capHit: number; seasons?: number } | null } | undefined)
        ?.ask ?? null
    const wild =
      ask !== null &&
      (ask.capHit > hi || (ask.seasons !== undefined && (ask.seasons < 1 || ask.seasons > 7)))
    const repeat =
      ask !== null &&
      prevAsk !== null &&
      ask.capHit === prevAsk.capHit &&
      (ask.seasons ?? null) === (prevAsk.seasons ?? null) &&
      row.decision.reasonKeys.filter((k) => k !== 'term_trade').length === 0 &&
      !row.decision.reasonKeys.includes('term_trade')
    let cost = 0
    if ((wild && priorWild > 0) || repeat) cost += 1
    if (info.insult === 'strong') cost += 2
    // Operator 2026-12-03: plain name-calling (mild) costs 1.
    if (info.insult === 'mild') cost += 1
    const expected = info.insult === 'severe' ? 0 : Math.max(0, b.patience - cost)
    this.count(
      'I11',
      t.patience === expected,
      info.i,
      `patience went ${String(b.patience)} to ${String(t.patience)}, the rules give ${String(expected)} (wild ${String(wild)}, earlier wild ${String(priorWild)}, repeat ${String(repeat)}, abuse ${info.insult})`,
    )
  }

  // ── I12: goals decide once ────────────────────────────────────────────

  private checkI12(step: number): void {
    for (const g of this.w.ms.st.goals) {
      const before = this.goalState.get(g.id)
      const closed = (s: string): boolean => s !== 'proposed' && s !== 'active'
      if (before !== undefined && closed(before)) {
        this.count(
          'I12',
          before === g.status,
          step,
          `goal ${String(g.id)} changed from ${before} to ${g.status}`,
        )
      }
      this.goalState.set(g.id, g.status)
      const res = g.result as { games?: number; kind?: string } | null
      if (
        closed(g.status) &&
        res !== null &&
        typeof res.games === 'number' &&
        res.kind !== 'games_played' &&
        res.games < FO_LIMITS.goalMinGames
      ) {
        this.count(
          'I12',
          g.status === 'void',
          step,
          `goal ${String(g.id)} closed ${g.status} with ${String(res.games)} counted games (void is the rule)`,
        )
      }
    }
  }

  // ── language, zero tolerance ──────────────────────────────────────────

  private checkLanguage(step: number): void {
    const w = this.w
    for (const p of w.posts.slice(this.postsChecked)) {
      const known = new Set<string>([w.config.channelId])
      for (const t of w.ms.st.talks.values()) if (t.threadId !== null) known.add(t.threadId)
      for (const g of w.ms.st.goals) if (g.threadId !== null) known.add(g.threadId)
      for (const t of w.mediaThreads) known.add(t)
      this.count(
        'L',
        known.has(p.channel),
        step,
        `post ${String(p.n)} (${p.bot}) went to ${p.channel}, which is not the front office channel or one of its threads`,
      )
      const c = CRUDE.exec(p.content)
      this.count(
        'L',
        c === null,
        step,
        `post ${String(p.n)} (${p.bot}) has the crude word "${c?.[0] ?? ''}"`,
      )
      const b = BANNED_PHRASES.exec(p.content)
      this.count(
        'L',
        b === null,
        step,
        `post ${String(p.n)} (${p.bot}) has the banned phrase "${b?.[0] ?? ''}"`,
      )
      const r = REAL_NAMES.exec(p.content)
      this.count(
        'L',
        r === null,
        step,
        `post ${String(p.n)} (${p.bot}) has a real name "${r?.[0] ?? ''}"`,
      )
      if (p.bot !== 'barlow') {
        const talk = [...w.ms.st.talks.values()].find((t) => t.threadId === p.channel)
        if (talk !== undefined && talk.state !== 'executed' && talk.state !== 'reversed') {
          const d = DEAL_CLAIM.exec(p.content)
          this.count(
            'L',
            d === null,
            step,
            `post ${String(p.n)} (${p.bot}) claims a deal while the talk is ${talk.state}: "${d?.[0] ?? ''}"`,
          )
        }
      }
    }
  }
}
