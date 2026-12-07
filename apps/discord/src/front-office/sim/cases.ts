import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { FakeScript, LineAnswer } from './model.ts'
import type { PlayerKey, WorldSpec } from './fixtures.ts'

/**
 * The case format (plan task F15, design 12.3): a case is DATA. Files are JSON in
 * `sim/cases/*.json` (ours) and `sim/cases/codex/*.json` (the Codex tester's). A file is either one
 * case object or `{ "cases": [ ... ] }`. A typo in a step name, a field or an expectation key is an
 * error at load time, so a case never passes by being ignored.
 *
 * The runner (`runner.ts`) runs the steps against the real code and checks the invariants I1 to I12
 * after every step. `expect` blocks add the case's own checks; they can be on a step (about what
 * that step did) or on the case (about the end state).
 */

export type RunKind = 'F' | 'R' | 'U' | 'BAD'
export type Actor = 'player' | 'mate' | 'operator' | 'stranger' | 'bot'

/** A number, or an expression over the private numbers (see `expr.ts`), or a comparison. */
export type NumExpr = number | string
export interface Cmp {
  eq?: NumExpr
  gte?: NumExpr
  lte?: NumExpr
  gt?: NumExpr
  lt?: NumExpr
}

export interface PostMatch {
  re: string
  bot?: string
  min?: number
  max?: number
}

export interface Expect {
  /** Step only: the private reply of the router must match. */
  reply?: string
  /** Number of new posts (step) or all posts (case). */
  newPosts?: number | { min?: number; max?: number }
  postsMatch?: PostMatch[]
  /** No post may match (new posts on a step, all posts on a case). */
  noPost?: string[]
  /** Fake model calls made in this step. */
  modelCalls?: number | { max: number }
  unchanged?: boolean
  changed?: boolean
  /** Total deals written so far. */
  deals?: number
  /** Deals written by this step. */
  dealsDelta?: number
  state?: string
  patience?: number
  /** Step only. */
  patienceDelta?: number
  rounds?: number
  roundsMax?: number
  sheetVersion?: number
  turns?: number
  offer?: NumExpr | Cmp
  /** Step only: how Ray's last offer moved in this step (0 = it did not move). */
  offerDelta?: NumExpr | Cmp
  /** The cap space after the step (the cap minus the payroll). */
  capSpace?: NumExpr | Cmp
  /** `self` or `agent`. */
  mode?: string
  sheet?: NumExpr | Cmp
  dealCap?: NumExpr | Cmp
  dealSeasons?: number
  goodwill?: number
  goals?: string[]
  audit?: string
  barlowPosts?: number
  log?: string
  /** The approved deal of a player. */
  contract?: { player?: PlayerKey; capHit?: NumExpr | Cmp; seasons?: number }
  /** Sum of the case player's talk spend is at most this (USD). */
  spendMax?: number
  /** The model was never called with any prompt that matches. */
  noPrompt?: string[]
}

export interface ScriptFields {
  intent?: unknown
  intentMode?: FakeScript['intentMode']
  insult?: FakeScript['insult']
  offLimits?: boolean
  write?: LineAnswer
  rewrite?: LineAnswer
  review?: FakeScript['review']
  tokenScale?: number
  failAll?: boolean
  /** Talk v3: what the fake model answers as Ray's decision (see `FakeScript.ray`). */
  ray?: FakeScript['ray']
  /** Talk v3: what the fake model answers as Ray's decision on the ONE retry (default: the same as `ray`). */
  rayRetry?: FakeScript['ray']
}

export interface Step extends ScriptFields {
  do: string
  as?: Actor
  text?: string
  thread?: string
  mode?: 'self' | 'agent'
  action?: string
  mate?: PlayerKey
  n?: number
  parallel?: boolean
  sheet?: 'last' | 'first' | 'prev' | number
  times?: number
  hours?: number
  days?: number
  minutes?: number
  jobs?: number
  player?: PlayerKey
  steps?: Step[]
  expect?: Expect
  /** `do: games` and `do: goal` fields. */
  goals?: number
  assists?: number
  pim?: number
  position?: 'F' | 'D' | 'G'
  /** `do: games`, a forward game: the forward position (left wing, center, right wing). */
  slot?: 'LW' | 'C' | 'RW'
  saves?: number
  shotsAgainst?: number
  lastDaysAgo?: number
  everyDays?: number
  anchorHoursAgo?: number
  kind?: string
  target?: number
  status?: string
  group?: 'F' | 'D' | 'G'
  fromHoursAgo?: number
  setter?: string
  /** `do: override`, `contract`, `switch`, `press`, `set...` */
  capHit?: NumExpr
  seasons?: number
  lengthYears?: number
  signedIndex?: number
  contractType?: 'one-way' | 'two-way'
  note?: string
  level?: 'full' | 'easy' | 'out'
  on?: boolean
  value?: number
  usd?: number
  limit?: number
  talksOn?: boolean
  goalsOn?: boolean
  deadlineOn?: boolean
  roundCap?: number
  talkCapUsd?: number
  monthCapUsd?: number
  at?: 'accept' | 'execute'
  fair?: boolean
  cap?: boolean
  spendKind?: 'talk' | 'goal' | 'dot' | 'announce'
  refId?: number
  /** `do: type` hostile text kinds. */
  repeat?: number
  /** `do: scene` (media scenes): who answers, the angle, the reporter. `text` is the GM's topic. */
  who?: string
  angle?: string
  reporter?: string
}

export interface PersonaDef {
  kind: 'scripted' | 'freeform'
  /** Freeform: a short brief; the persona model (the fast model) plays the player. */
  brief?: string
  /** Freeform: the most messages the persona may send. */
  maxTurns?: number
}

export interface CaseDef {
  id: string
  group: string
  title: string
  run: RunKind
  inv?: string[]
  seed?: number
  world?: WorldSpec
  /** The fake model's script for the whole case (Layer 1b). */
  model?: ScriptFields
  persona?: PersonaDef
  steps?: Step[]
  expect?: Expect
  /** Capabilities the case needs; a missing one makes the case `not_run`. */
  needs?: string[]
  /** I5: run the steps once per variant (a world patch each) and compare the offers. */
  variants?: { name: string; mode?: 'self' | 'agent' }[]
  /** U cases: the test files that hold it (see `units.ts`). */
  unit?: string[]
  note?: string
  /** Who wrote the case (`codex` for the independent tester's file). */
  author?: string
  /** A real product defect the case shows: the case stays failing; this is the one-line cause. */
  knownDefect?: string
  /** Where the file was loaded from (set by the loader). */
  file?: string
}

const STEP_DO = new Set([
  'open',
  'menu',
  'dotpick',
  'say',
  'burst',
  'accept',
  'notyet',
  'pick',
  'wait',
  'pass',
  'goalpass',
  'announce',
  'goalaccept',
  'goalsay',
  'games',
  'goal',
  'freeze',
  'resume',
  'abort',
  'undo',
  'override',
  'nosign',
  'switch',
  'press',
  'webdown',
  'settingsfail',
  'payroll',
  'news',
  'spend',
  'contract',
  'crash',
  'restart',
  'deadline',
  'parallel',
  'note',
  'thread_fail',
  'clockset',
  'scene',
])

const EXPECT_KEYS = new Set([
  'reply',
  'newPosts',
  'postsMatch',
  'noPost',
  'modelCalls',
  'unchanged',
  'changed',
  'deals',
  'dealsDelta',
  'state',
  'patience',
  'patienceDelta',
  'rounds',
  'roundsMax',
  'sheetVersion',
  'turns',
  'offer',
  'offerDelta',
  'capSpace',
  'mode',
  'sheet',
  'dealCap',
  'dealSeasons',
  'goodwill',
  'goals',
  'audit',
  'barlowPosts',
  'log',
  'contract',
  'spendMax',
  'noPrompt',
])

const STEP_KEYS = new Set([
  'do',
  'as',
  'text',
  'thread',
  'mode',
  'action',
  'mate',
  'n',
  'parallel',
  'sheet',
  'times',
  'hours',
  'days',
  'minutes',
  'jobs',
  'player',
  'steps',
  'expect',
  'goals',
  'assists',
  'pim',
  'position',
  'slot',
  'saves',
  'shotsAgainst',
  'lastDaysAgo',
  'everyDays',
  'anchorHoursAgo',
  'kind',
  'target',
  'status',
  'group',
  'fromHoursAgo',
  'setter',
  'capHit',
  'seasons',
  'lengthYears',
  'signedIndex',
  'contractType',
  'note',
  'level',
  'on',
  'value',
  'usd',
  'limit',
  'talksOn',
  'goalsOn',
  'deadlineOn',
  'roundCap',
  'talkCapUsd',
  'monthCapUsd',
  'at',
  'fair',
  'cap',
  'spendKind',
  'refId',
  'who',
  'angle',
  'reporter',
  'repeat',
  'intent',
  'intentMode',
  'insult',
  'offLimits',
  'write',
  'rewrite',
  'review',
  'tokenScale',
  'ray',
  'rayRetry',
  'failAll',
])

const CASE_KEYS = new Set([
  'id',
  'group',
  'title',
  'run',
  'inv',
  'seed',
  'world',
  'model',
  'persona',
  'steps',
  'expect',
  'needs',
  'variants',
  'unit',
  'note',
  'author',
  'knownDefect',
])

function fail(where: string, msg: string): never {
  throw new Error(`case format: ${where}: ${msg}`)
}

function checkExpect(where: string, e: unknown): void {
  if (typeof e !== 'object' || e === null || Array.isArray(e))
    fail(where, 'expect is not an object')
  for (const k of Object.keys(e)) if (!EXPECT_KEYS.has(k)) fail(where, `unknown expect key "${k}"`)
}

function checkStep(where: string, s: unknown): void {
  if (typeof s !== 'object' || s === null || Array.isArray(s))
    fail(where, 'a step is not an object')
  const o = s as Record<string, unknown>
  const d = o.do
  if (typeof d !== 'string' || !STEP_DO.has(d)) fail(where, `unknown step "${String(d)}"`)
  for (const k of Object.keys(o))
    if (!STEP_KEYS.has(k)) fail(where, `step ${d}: unknown field "${k}"`)
  if (o.expect !== undefined) checkExpect(`${where}.expect`, o.expect)
  if (Array.isArray(o.steps))
    o.steps.forEach((x, i) => {
      checkStep(`${where}.steps[${String(i)}]`, x)
    })
}

/** Validate one case object; throws a plain error naming the case. */
export function validateCase(c: unknown, file: string): CaseDef {
  if (typeof c !== 'object' || c === null || Array.isArray(c)) fail(file, 'a case is not an object')
  const o = c as Record<string, unknown>
  const id = o.id
  if (typeof id !== 'string' || !/^[A-Z][A-Z0-9]*-[A-Za-z0-9-]+$/.test(id))
    fail(file, `bad case id ${JSON.stringify(id)}`)
  for (const k of Object.keys(o))
    if (!CASE_KEYS.has(k)) fail(`${file} ${id}`, `unknown case key "${k}"`)
  for (const k of ['group', 'title', 'run'] as const)
    if (typeof o[k] !== 'string') fail(`${file} ${id}`, `${k} is missing`)
  if (!['F', 'R', 'U', 'BAD'].includes(o.run as string))
    fail(`${file} ${id}`, 'run must be F, R, U or BAD')
  if (o.run === 'U') {
    if (!Array.isArray(o.unit) || o.unit.length === 0)
      fail(`${file} ${id}`, 'a U case needs "unit"')
  } else if (!Array.isArray(o.steps) || o.steps.length === 0) {
    fail(`${file} ${id}`, 'steps are missing')
  }
  if (Array.isArray(o.steps))
    o.steps.forEach((s, i) => {
      checkStep(`${file} ${id} steps[${String(i)}]`, s)
    })
  if (o.expect !== undefined) checkExpect(`${file} ${id}.expect`, o.expect)
  return { ...(o as unknown as CaseDef), file }
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (name.endsWith('.json')) out.push(p)
  }
  return out
}

/** Every case file under `dir`, validated. Duplicate ids are an error. */
export function loadCases(dir: string): CaseDef[] {
  const all: CaseDef[] = []
  const seen = new Set<string>()
  for (const file of walk(dir)) {
    const rel = relative(dir, file).split(sep).join('/')
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'))
    } catch (e) {
      fail(rel, `not valid JSON (${e instanceof Error ? e.message : 'error'})`)
    }
    const list =
      typeof raw === 'object' &&
      raw !== null &&
      'cases' in raw &&
      Array.isArray((raw as { cases: unknown }).cases)
        ? (raw as { cases: unknown[] }).cases
        : [raw]
    for (const c of list) {
      const v = validateCase(c, rel)
      if (seen.has(v.id)) fail(rel, `duplicate case id ${v.id}`)
      seen.add(v.id)
      all.push(v)
    }
  }
  return all
}

/** `*` matches any run of characters. */
function globToRe(glob: string): RegExp {
  const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${esc}$`, 'i')
}

/**
 * `--cases <glob>`: matches the case id (`FAIR-*`), the file path under `sim/cases/` (`codex/*`,
 * `fair.json`), or a comma list of those. No pattern: every case.
 */
export function selectCases(all: readonly CaseDef[], pattern: string | undefined): CaseDef[] {
  if (pattern === undefined || pattern === '') return [...all]
  const res = pattern.split(',').map((p) => globToRe(p.trim().replace(/^.*sim\/cases\//, '')))
  return all.filter((c) => res.some((re) => re.test(c.id) || re.test(c.file ?? '')))
}
