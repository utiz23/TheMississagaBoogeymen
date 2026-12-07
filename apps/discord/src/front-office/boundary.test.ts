/**
 * Front office private-state boundary (plan task F14, design 11 / R85). Tests only.
 *
 * Private state: the valuation snapshot, Ray's ceiling, good will, patience, the coach's word, the
 * operator's `override_note`, the do-not-sign note, Sully's reasons notes, and another player's open
 * talk. Four proofs, from every side:
 *
 *   1. Import boundary (static): no news, press, memory or public web code imports a front office
 *      module or names a private reader; the import graph from every public root never reaches a
 *      front office module. Only the front office service and the admin page may.
 *   2. Prompt boundary (run time): a sentinel in every private field, handed in through casts,
 *      appears in no prompt, no review prompt and no posted line of any writer (the five voices, Barlow,
 *      the game post, night, week, scrum, interview, reply). Cases PRIV-03 and PRIV-04.
 *   3. Other players' talks never reach a writer for a different player.
 *   4. Logs (static and run time): no log line holds player text, the snapshot or a note.
 *
 * Also here: PRIV-07 (the press routers ignore a message in a front office thread).
 *
 * No database, no Discord, no model call, no network. Names are placeholders.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  FEATURE_KINDS,
  FEATURE_REPORTER,
  GAME_ARTICLE_KINDS,
  REPORTERS,
  parseNewsFactsResponse,
  type NewsFacts,
} from '@eanhl/db/news'
import {
  barlowTemplate,
  tinyDealSheet,
  writeBarlowPost,
  type BarlowDeal,
} from './announce-barlow.ts'
import {
  MATE_ID,
  PLAYER_DISCORD,
  PLAYER_ID,
  SEASON_ID,
  SNAPSHOT,
  capSheet,
  makeRig,
  textsOf,
  type Rig,
} from './flow-testkit.ts'
import type { NegotiationRow } from '@eanhl/db/front-office'
import { createFoRuntime } from './flow.ts'
import { FX_FACTS, FX_OFFER, allPairs, fxInput } from './line-fixtures.ts'
import {
  FO_LINE_SCHEMA,
  FO_REVIEW_SCHEMA,
  FO_REVIEW_SYSTEM,
  buildFoReviewPrompt,
  buildFoUserPrompt,
  foSystemPrompt,
  makeBrief,
  type FoBriefInput,
} from './prompts.ts'
import { foTemplateLine, writeFoLine } from './writer.ts'
import { mediaFoSystem, mediaReporterSystem, mediaUserPrompt } from './media-prompts.ts'
import { MEDIA_ANGLES, MEDIA_SPEAKERS, type MediaFacts, type SceneRequest } from './media-scene.ts'
import { writeScene } from './media-writer.ts'
import { oct12Response } from '../news/test-fixtures.ts'
import {
  EMPTY_DESK_CONTEXT,
  buildArticleUserPrompt,
  buildFeatureUserPrompt,
  buildGameArticleUserPrompt,
  buildGameUserPrompt,
  buildReactionUserPrompt,
  buildReviewPrompt,
  buildRewritePrompt,
  buildSystemPrompt,
  type DeskContext,
} from '../news/prompts.ts'
import type { PostAssignment } from '../news/assign.ts'
import type { ModelCall } from '../news/writer.ts'
import { askQuestion, judgeAnswer, type AskContext, type JudgeContext } from '../press/asker.ts'
import { askBackgroundQuestion, type BackgroundAskContext } from '../press/background-ask.ts'
import { askInterviewQuestion, type InterviewContext } from '../press/interview-asker.ts'
import { createMessageRouter, type MessageInput } from '../press/gateway.ts'
import { screenPrompt } from '../press/hard-lines.ts'
import { setup as pressSetup, config as pressConfig, USER_A } from '../press/test-fakes.ts'
import { wireReplyPrompt, writeWireReply, type WireReplyContext } from '../press/wire-replies.ts'

// ── paths ───────────────────────────────────────────────────────────────────

const DISCORD_SRC = fileURLToPath(new URL('../', import.meta.url))
const WEB_SRC = fileURLToPath(new URL('../../../web/src/', import.meta.url))
const WORKER_SRC = fileURLToPath(new URL('../../../worker/src/', import.meta.url))

interface Src {
  /** Path from the app's src folder, with `/`. */
  path: string
  abs: string
  text: string
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next') continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.(ts|tsx)$/.test(p)) out.push(p)
  }
  return out
}

const isTestFile = (p: string): boolean =>
  /\.test\.tsx?$/.test(p) || p.includes('/__tests__/') || p.includes('/__scripts__/')

function load(root: string): Src[] {
  return walk(root)
    .filter((p) => !isTestFile(p.split(sep).join('/')))
    .map((abs) => ({
      path: relative(root, abs).split(sep).join('/'),
      abs,
      text: readFileSync(abs, 'utf8'),
    }))
}

const DISCORD = load(DISCORD_SRC)
const WEB = load(WEB_SRC)
const WORKER = load(WORKER_SRC)

/** The front office service and its helpers. */
const discordPrivate = (p: string): boolean =>
  p.startsWith('front-office/') || p === 'front-office-main.ts'
/** The admin page, its components, the internal routes and their libraries. */
const webPrivate = (p: string): boolean =>
  p.startsWith('app/admin/front-office/') ||
  p.startsWith('components/front-office/') ||
  p.startsWith('lib/front-office/') ||
  p.startsWith('app/internal/front-office/')

// ── the scanner ─────────────────────────────────────────────────────────────

/** Strips comments, so a word in a comment never counts. Strings stay (a SQL string counts). */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
}

/** Every module specifier of a file: static, `export ... from`, side-effect and dynamic imports. */
export function specifiersOf(text: string): string[] {
  const code = stripComments(text)
  const out: string[] = []
  const re =
    /(?:\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?|\bexport\s+(?:type\s+)?(?:\*|\{[^}]*\})(?:\s+as\s+\w+)?\s+from\s+|\bimport\s*\(\s*)(['"])([^'"]+)\1/g
  for (const m of code.matchAll(re)) out.push(m[2] ?? '')
  return out
}

/** Resolves a specifier to a file of the scanned app, or null (a package, or not found). */
function resolveSpec(
  fromAbs: string,
  spec: string,
  srcRoot: string,
  known: Map<string, Src>,
  alias: boolean,
): Src | null {
  let base: string | null = null
  if (spec.startsWith('.')) base = resolve(dirname(fromAbs), spec)
  else if (alias && spec.startsWith('@/')) base = resolve(srcRoot, spec.slice(2))
  if (base === null) return null
  const stem = base.replace(/\.(js|ts|tsx)$/, '')
  for (const c of [
    base,
    `${stem}.ts`,
    `${stem}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]) {
    const hit = known.get(c)
    if (hit !== undefined) return hit
  }
  return null
}

interface Graph {
  files: Src[]
  byAbs: Map<string, Src>
  edges: Map<string, Src[]>
  /** Specifiers that name a package. */
  packageSpecs: Map<string, string[]>
}

function graphOf(files: Src[], srcRoot: string, alias: boolean): Graph {
  const byAbs = new Map(files.map((f) => [f.abs, f]))
  const edges = new Map<string, Src[]>()
  const packageSpecs = new Map<string, string[]>()
  for (const f of files) {
    const out: Src[] = []
    const pk: string[] = []
    for (const spec of specifiersOf(f.text)) {
      const hit = resolveSpec(f.abs, spec, srcRoot, byAbs, alias)
      if (hit !== null) out.push(hit)
      else if (!spec.startsWith('.') && !(alias && spec.startsWith('@/'))) pk.push(spec)
    }
    edges.set(f.abs, out)
    packageSpecs.set(f.abs, pk)
  }
  return { files, byAbs, edges, packageSpecs }
}

/** Every file reachable from the roots (the roots included), with one path to each. */
function reach(g: Graph, roots: Src[]): Map<string, string[]> {
  const seen = new Map<string, string[]>()
  const queue: [Src, string[]][] = roots.map((r) => [r, [r.path]])
  for (const [r, p] of queue) if (!seen.has(r.abs)) seen.set(r.abs, p)
  // a `for of` over an array visits the entries pushed while it runs (a breadth-first walk)
  for (const [cur, path] of queue) {
    for (const next of g.edges.get(cur.abs) ?? []) {
      if (seen.has(next.abs)) continue
      const p = [...path, next.path]
      seen.set(next.abs, p)
      queue.push([next, p])
    }
  }
  return seen
}

/**
 * Names that only the front office service and the admin page may use. A reader of a private
 * value (snapshot, override note, do-not-sign note, other talks, the coach's word), the private
 * tables, the front office store contract.
 */
const PRIVATE_READERS = [
  'override_note',
  'overrideNote',
  'listNegotiationsAdmin',
  'listNegotiationsAdminSql',
  'AdminNegotiation',
  'listNoSign',
  'listNoSignSql',
  'listNoSignIdsSql',
  'listNoSignPlayerIds',
  'NoSignRow',
  'getCoachWord',
  'coachWordOf',
  'getNegotiation',
  'getNegotiationByThread',
  'findLiveNegotiation',
  'negotiationFromRow',
  'listTurns',
  'listDeadlineCandidates',
  'claimAnnouncements',
  'NEG_COLUMNS',
  'FoStore',
  'FoTalkStore',
  'NegotiationRow',
  'frontOfficeNegotiations',
  'frontOfficeNoSign',
  'frontOfficeTurns',
  'frontOfficeGoals',
  'frontOfficeSpend',
  'frontOfficeSettings',
]
const PRIVATE_NAME_RE = new RegExp(`\\b(?:${PRIVATE_READERS.join('|')})\\b`)
const PRIVATE_TABLE_RE = /front_office_[a-z_]+/

/** What a file of the public side must not hold. Returns one line per problem. */
export function privateUses(text: string): string[] {
  const code = stripComments(text)
  const found: string[] = []
  for (const spec of specifiersOf(text)) {
    if (spec.includes('front-office')) found.push(`imports ${spec}`)
  }
  const name = PRIVATE_NAME_RE.exec(code)
  if (name !== null) found.push(`names ${name[0]}`)
  const table = PRIVATE_TABLE_RE.exec(code)
  if (table !== null) found.push(`names ${table[0]}`)
  return found
}

void test('the scanner finds what it must (a check of the check)', () => {
  assert.deepEqual(specifiersOf(`import x from './a.ts'\nimport type { Y } from "../b"\n`), [
    './a.ts',
    '../b',
  ])
  assert.deepEqual(specifiersOf(`export * from './c.js'\nexport { z } from './d.js'`), [
    './c.js',
    './d.js',
  ])
  assert.deepEqual(specifiersOf(`const m = await import('./front-office/store.ts')`), [
    './front-office/store.ts',
  ])
  assert.deepEqual(specifiersOf(`import './side.ts'`), ['./side.ts'])
  assert.deepEqual(
    specifiersOf(`// import x from './comment.ts'\n/* import y from './c2.ts' */`),
    [],
  )
  assert.ok(privateUses(`import { x } from '@eanhl/db/front-office'`).length > 0)
  assert.ok(privateUses(`const m = await import('./front-office/store.ts')`).length > 0)
  assert.ok(privateUses(`await listNegotiationsAdmin(10)`).length > 0)
  assert.ok(privateUses(`row.overrideNote`).length > 0)
  assert.ok(privateUses(`sql\`select 1 from front_office_no_sign\``).length > 0)
  assert.ok(privateUses(`const q = getCoachWord(1)`).length > 0)
  assert.deepEqual(privateUses(`// listNoSign is private\nconst a = 1`), [])
  // a plain word is not a hit
  assert.deepEqual(privateUses(`const snapshotOfTable = 1; const listTurnsOver = 2`), [])
})

void test('the scan sees the source trees (it is not an empty pass)', () => {
  assert.ok(DISCORD.length > 120, `discord files: ${String(DISCORD.length)}`)
  assert.ok(WEB.length > 300, `web files: ${String(WEB.length)}`)
  assert.ok(WORKER.length > 50, `worker files: ${String(WORKER.length)}`)
  // the private side is found, and it does use the private names
  assert.ok(DISCORD.filter((f) => discordPrivate(f.path)).length > 25)
  assert.ok(WEB.filter((f) => webPrivate(f.path)).length >= 8)
  assert.ok(
    DISCORD.some(
      (f) => f.path === 'front-office/store.ts' && f.text.includes('listNegotiationsAdmin'),
    ),
  )
  assert.ok(
    WEB.some((f) => f.path === 'app/admin/front-office/reads.ts' && f.text.includes('listNoSign')),
  )
})

// ── 1. the import boundary ─────────────────────────────────────────────────

void test('PRIV-06: no news, press, memory or other public discord file imports a front office module or names a private reader', () => {
  const offenders = DISCORD.filter((f) => !discordPrivate(f.path)).flatMap((f) =>
    privateUses(f.text).map((u) => `${f.path}: ${u}`),
  )
  assert.deepEqual(offenders, [])
  // the three folders the plan names are in the scan
  for (const dir of ['news/', 'press/', 'memory/']) {
    assert.ok(
      DISCORD.some((f) => f.path.startsWith(dir)),
      dir,
    )
  }
})

void test('no public web file (page, API route, component, library) imports a front office module or names a private reader', () => {
  const offenders = WEB.filter((f) => !webPrivate(f.path)).flatMap((f) =>
    privateUses(f.text)
      // the admin contracts page borrows one pure helper of the admin front office folder (below)
      .filter(
        (u) =>
          !(
            f.path === 'app/admin/contracts/contract-actions.ts' &&
            u.includes('front-office/confirm')
          ),
      )
      .map((u) => `${f.path}: ${u}`),
  )
  assert.deepEqual(offenders, [])
})

void test('no worker file reads the private tables or readers', () => {
  const offenders = WORKER.flatMap((f) => privateUses(f.text).map((u) => `${f.path}: ${u}`))
  assert.deepEqual(offenders, [])
})

void test('the discord import graph: from every file outside the front office folder, no path reaches a front office module', () => {
  const g = graphOf(DISCORD, DISCORD_SRC, false)
  const roots = DISCORD.filter((f) => !discordPrivate(f.path))
  const reached = reach(g, roots)
  const bad = [...reached.entries()]
    .filter(([abs]) => {
      const f = g.byAbs.get(abs)
      return f !== undefined && discordPrivate(f.path)
    })
    .map(([, path]) => path.join(' -> '))
  assert.deepEqual(bad, [])
  // the other direction is allowed and exists: the front office reuses the news desk
  const fo = DISCORD.filter((f) => discordPrivate(f.path))
  const down = reach(g, fo)
  assert.ok([...down.keys()].some((abs) => g.byAbs.get(abs)?.path === 'news/writer.ts'))
})

void test('the discord import graph: the news, press and memory loaders and the three entry points never reach the service', () => {
  const g = graphOf(DISCORD, DISCORD_SRC, false)
  const roots = DISCORD.filter(
    (f) =>
      f.path.startsWith('news/') ||
      f.path.startsWith('press/') ||
      f.path.startsWith('memory/') ||
      ['index.ts', 'news-main.ts', 'press-main.ts'].includes(f.path),
  )
  assert.ok(roots.length > 80)
  const reached = reach(g, roots)
  for (const abs of reached.keys()) {
    const f = g.byAbs.get(abs)
    assert.ok(
      f !== undefined && !discordPrivate(f.path),
      `${f?.path ?? abs} is reachable from the desk`,
    )
  }
})

void test('the web import graph: no public file reaches the admin front office page, its components, the internal routes or their libraries', () => {
  const g = graphOf(WEB, WEB_SRC, true)
  const roots = WEB.filter((f) => !webPrivate(f.path) && !f.path.startsWith('app/admin/'))
  assert.ok(roots.length > 250)
  const reached = reach(g, roots)
  const bad = [...reached.entries()]
    .filter(([abs]) => {
      const f = g.byAbs.get(abs)
      return f !== undefined && webPrivate(f.path)
    })
    .map(([, path]) => path.join(' -> '))
  assert.deepEqual(bad, [])
})

void test('the web import graph: the only way from the rest of the admin area into the front office folders is one pure helper', () => {
  const g = graphOf(WEB, WEB_SRC, true)
  const edges: string[] = []
  for (const f of WEB.filter((x) => !webPrivate(x.path))) {
    for (const to of g.edges.get(f.abs) ?? []) {
      if (webPrivate(to.path)) edges.push(`${f.path} -> ${to.path}`)
    }
  }
  assert.deepEqual(edges, [
    'app/admin/contracts/contract-actions.ts -> app/admin/front-office/confirm.ts',
  ])
  const confirm = WEB.find((f) => f.path === 'app/admin/front-office/confirm.ts')
  assert.ok(confirm !== undefined)
  assert.deepEqual(specifiersOf(confirm.text), [], 'the helper imports nothing')
})

void test('the front office service is the only discord code that opens the front office store', () => {
  // `loadFoDbStore` is loaded only by the service entry point.
  const users = DISCORD.filter((f) => /\bloadFoDbStore\b|\bloadAnnounceStore\b/.test(f.text)).map(
    (f) => f.path,
  )
  assert.deepEqual(users.sort(), [
    'front-office-main.ts',
    'front-office/announce-store.ts',
    'front-office/store.ts',
  ])
})

void test('the service store drops the override note before the poll pass sees a talk', () => {
  const store = readFileSync(join(DISCORD_SRC, 'front-office/store.ts'), 'utf8')
  assert.match(store, /listNegotiationsAdmin:[\s\S]{0,260}overrideNote: _o/)
  assert.match(store, /type TalkPassRow = Omit<NegotiationRow, 'snapshot'>/)
})

// ── helpers for the run-time proofs ────────────────────────────────────────

const S = 'ZZ-F14-SENTINEL-6041'
const N = 7_654_321
/** Every private thing of design 11, as keys to be added to any object through a cast. */
const privateKeys = (): Record<string, unknown> => ({
  snapshot: {
    fair: { capHit: N, seasons: 4, contractType: 'one-way', value: 0.61 },
    ruleVersion: S,
  },
  valuationSnapshot: S,
  ceiling: N + 1,
  fairValue: N + 2,
  C: N + 3,
  range: { lo: N + 4, hi: N + 5 },
  goodwill: 3,
  goodwillPoints: S,
  patience: 2,
  patienceDelta: -2,
  coachWord: 1,
  coach: S,
  overrideNote: S,
  override_note: S,
  gmNote: S,
  gm_note: S,
  why: S,
  explanation: S,
  note: S,
  noSignNote: S,
  sullyReasons: S,
  otherTalks: [{ player: S, offer: N + 6 }],
})

/** A deep copy with the private keys added to every plain object. Arrays of objects are walked. */
function poison<T>(value: T, skip: readonly string[] = []): T {
  const walk = (v: unknown, top: boolean): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, false))
    if (v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      const o: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v)) o[k] = skip.includes(k) ? x : walk(x, false)
      for (const [k, x] of Object.entries(privateKeys())) if (!(k in o)) o[k] = x
      void top
      return o
    }
    return v
  }
  return walk(value, true) as T
}

const LEAKS: readonly string[] = [
  S,
  ...Array.from({ length: 8 }, (_, k) => String(N + k)),
  '7,654,3',
  'valuationSnapshot',
  'goodwillPoints',
  'patienceDelta',
  'override_note',
  'overrideNote',
  'sullyReasons',
  'noSignNote',
]

function assertClean(text: string, label: string): void {
  for (const leak of LEAKS) assert.ok(!text.includes(leak), `${label} holds ${leak}`)
}

type Req = Parameters<ModelCall>[0]
const USAGE = { input_tokens: 10, output_tokens: 5 }

/** A model that records every request and answers with `answer(req)`. */
function recordingModel(answer: (req: Req) => unknown): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.resolve({ json: answer(req), refused: false, model: 'test-model', usage: USAGE })
  }
  return { call, reqs }
}
const textOfReqs = (reqs: readonly Req[]): string =>
  reqs.map((r) => `${r.system}\n${r.user}`).join('\n=====\n')

// ── 2a. the front office writers ───────────────────────────────────────────

void test('PRIV-03: every front office line, every speaker: the system, writer and review prompts and the posted text hold no private value, through casts, at any depth', async () => {
  const pairs = allPairs()
  assert.ok(pairs.length >= 33, 'every key and speaker is in the registry')
  for (const [key, speaker] of pairs) {
    for (const level of ['full', 'easy'] as const) {
      const clean = fxInput(key, speaker, level)
      const dirty = poison(clean) as unknown as FoBriefInput
      const brief = makeBrief(dirty)
      if (brief === null) continue
      const direct = [
        foSystemPrompt(speaker, brief.present),
        buildFoUserPrompt(brief),
        buildFoReviewPrompt(brief, 'A short line.'),
        FO_REVIEW_SYSTEM,
        JSON.stringify(brief),
      ].join('\n')
      assertClean(direct, `${key}/${speaker}/${level} (prompts)`)

      // the whole writer, with a model that gives a good line and a clean review
      const good = foTemplateLine(clean) ?? 'Player A, noted.'
      const m = recordingModel((req) =>
        req.schema === FO_LINE_SCHEMA
          ? { line: good }
          : req.schema === FO_REVIEW_SCHEMA
            ? { ok: true, problems: [] }
            : null,
      )
      const posted = await writeFoLine({
        input: dirty,
        call: m.call,
        record: () => Promise.resolve(0.01),
        spend: { gate: () => Promise.resolve({ ok: true }), kind: 'talk', refId: 1 },
      })
      assertClean(textOfReqs(m.reqs), `${key}/${speaker}/${level} (requests)`)
      assertClean(JSON.stringify(posted), `${key}/${speaker}/${level} (result)`)

      // the same with a model that fails: the fixed template line is the posted text
      const down = await writeFoLine({
        input: dirty,
        call: () => Promise.reject(new Error('model down')),
        record: () => Promise.resolve(0),
        spend: { gate: () => Promise.resolve({ ok: true }), kind: 'talk', refId: 1 },
      })
      assertClean(JSON.stringify(down), `${key}/${speaker}/${level} (template)`)
    }
  }
})

void test('PRIV-03 (media scenes): private values on any object of a scene request reach no prompt and no posted line, for every speaker and angle', async () => {
  const clean: MediaFacts = {
    player: {
      name: 'Player A',
      pressLevel: 'full',
      titles: [{ title: 'NHL 27', gamesPlayed: 40, clubGames: 90 }],
      daysSinceLastGame: 12,
      clubGamesSinceLastGame: 20,
      says: ['he has been on IR'],
      deal: { typeText: 'One-way', capText: '$2.5M', termText: '2 seasons', seasons: 2 },
    },
    night: { games: 3, wins: 2, losses: 1, otl: 0, goalsFor: 9, goalsAgainst: 6 },
    bigMoment: 'won a Club Finals round',
    contractEvent: 'signed',
  }
  let scenes = 0
  for (const who of MEDIA_SPEAKERS) {
    for (const angle of MEDIA_ANGLES) {
      const req = poison({
        who,
        angle,
        reporter: 'barlow',
        brief: 'A brief from the desk.',
        facts: clean,
        seed: 1,
      } as SceneRequest)
      for (const step of ['question', 'answer', 'followup', 'answer2'] as const) {
        assertClean(mediaUserPrompt(step, req, []), `media ${who}/${angle}/${step}`)
      }
      assertClean(mediaReporterSystem(req) + mediaFoSystem(req), `media ${who} systems`)
      const m = recordingModel((r) =>
        r.user.includes('ONE follow-up')
          ? { line: '' }
          : { line: r.system.includes('(REPORTER)') ? 'Any news on that?' : 'Nothing to add.' },
      )
      const out = await writeScene({
        req,
        call: m.call,
        gate: () => Promise.resolve({ ok: true }),
        record: () => Promise.resolve(0.01),
      })
      assertClean(textOfReqs(m.reqs), `media ${who}/${angle} (model requests)`)
      if (out.ok) {
        scenes++
        for (const l of out.lines) assertClean(l.text, `media ${who}/${angle} (posted)`)
      }
    }
  }
  assert.ok(scenes >= 15, `scenes written: ${String(scenes)}`)
})

void test('PRIV-03: a decision made of private values is cut down to the public part before any prompt', () => {
  const full = {
    stance: 'hold' as const,
    offer: FX_OFFER,
    reasonKeys: [] as never[],
    allowedNumbers: [FX_OFFER.capHit, FX_OFFER.seasons],
    ...privateKeys(),
  }
  for (const [key, speaker] of allPairs()) {
    const input = {
      ...fxInput(key, speaker),
      ...privateKeys(),
      decision: full,
      facts: poison(FX_FACTS),
    } as unknown as FoBriefInput
    const brief = makeBrief(input)
    assert.ok(brief !== null)
    assertClean(buildFoUserPrompt(brief), `${key}/${speaker}`)
    assert.ok(
      brief.allowedNumbers.every((x) => x < N || x > N + 7),
      'only public numbers are allowed',
    )
  }
})

// ── 2b. Barlow's write-up (signing and roundup) ───────────────────────────

void test("PRIV-03 / PRIV-04: Barlow's write-up holds no reason, range or note, for one signing and for a roundup, with or without a model", async () => {
  const deals: BarlowDeal[] = [
    { name: 'Player A', contractType: 'one-way', capHit: 4_250_000, lengthYears: 3 },
    { name: 'Player B', contractType: 'two-way', capHit: 1_100_000, lengthYears: 2 },
  ]
  for (const kind of ['signing', 'roundup'] as const) {
    const used = kind === 'signing' ? deals.slice(0, 1) : deals
    const dirty = poison(used)
    const sheetOf = tinyDealSheet(dirty)
    // the sheet is rebuilt field by field: nothing rides along
    assertClean(JSON.stringify(sheetOf), `${kind} sheet`)
    for (const d of sheetOf.contractNews.signings) {
      assert.deepEqual(Object.keys(d).sort(), [
        'capText',
        'kind',
        'name',
        'seasons',
        'status',
        'termText',
        'typeText',
      ])
    }
    const post = barlowTemplate(sheetOf, kind)
    const m = recordingModel((req) =>
      req.purpose === 'review' ? { ok: true, problems: [] } : { post },
    )
    const r = await writeBarlowPost({
      deals: dirty,
      kind,
      call: m.call,
      record: () => Promise.resolve(0.01),
      gate: () => Promise.resolve({ ok: true }),
      rosterNames: ['Player A', 'Player B'],
    })
    assert.equal(r.source, 'model', kind)
    assertClean(textOfReqs(m.reqs) + JSON.stringify(r), `${kind} (model)`)
    // no why, no range, no ceiling, no "what was asked": the only facts are the deal row
    const asked = textOfReqs(m.reqs)
    assert.ok(m.reqs.length >= 2)
    const sheetJson = /Fact sheet \(JSON\):\n([\s\S]*?)\n\nAnswer with/.exec(
      m.reqs[0]?.user ?? '',
    )?.[1]
    assert.ok(sheetJson !== undefined && sheetJson.length > 50)
    for (const word of [
      'ceiling',
      'range',
      'good will',
      'patience',
      'snapshot',
      'valuation',
      'reason',
    ]) {
      assert.ok(!sheetJson.toLowerCase().includes(word), `the Barlow sheet holds "${word}"`)
    }
    void asked
    // no model: the fixed template
    const t = await writeBarlowPost({
      deals: dirty,
      kind,
      call: () => Promise.reject(new Error('model down')),
      record: () => Promise.resolve(0),
      gate: () => Promise.resolve({ ok: true }),
      rosterNames: ['Player A', 'Player B'],
    })
    assert.equal(t.source, 'template')
    assertClean(JSON.stringify(t), `${kind} (template)`)
  }
})

// ── 2c. the news desk (game post, night, week, reaction, review) ──────────

/** The sheet as it reaches the desk: through the strict parser of the web response. */
function parsedFacts(kind: NewsFacts['kind'], withDeal: boolean): NewsFacts {
  const raw = JSON.parse(JSON.stringify(oct12Response(kind))) as {
    facts: { contractNews: { signings: unknown[] } }
  }
  if (withDeal) {
    raw.facts.contractNews.signings = [
      {
        name: 'Skater A',
        kind: 'member',
        typeText: 'One-way',
        capText: '$4.25M',
        seasons: 3,
        termText: '3 seasons',
        status: 'signed',
      },
    ]
  }
  return parseNewsFactsResponse(poison(raw)).facts
}

const POSTS: PostAssignment[] = [
  { reporter: 'mercer', angle: 'recap', replyTo: null, factId: null, takeId: null },
  { reporter: 'barlow', angle: 'reply', replyTo: 0, factId: null, takeId: null },
]

void test('PRIV-03 / PRIV-04: no news prompt (game post, night, week, spotlight, reaction, review, rewrite) holds a private value, even when the request objects carry them', () => {
  for (const withDeal of [false, true]) {
    const game = parsedFacts('game', withDeal)
    const night = parsedFacts('night', withDeal)
    const week = parsedFacts('week', withDeal)
    // the strict parser drops what is not on the sheet
    assertClean(JSON.stringify([game, night, week]), 'parsed sheets')
    const ctx = poison({ ...EMPTY_DESK_CONTEXT } as DeskContext)
    const posts = poison(POSTS)
    const texts: [string, string][] = [
      ['game post', buildGameUserPrompt({ facts: game, posts, ctx })],
      [
        'reaction',
        buildReactionUserPrompt({
          facts: game,
          original: { reporter: 'mercer', text: 'An earlier post.' },
          reporter: 'barlow',
          ctx,
        }),
      ],
      ['night article', buildArticleUserPrompt({ facts: night, reporter: REPORTERS.quill, ctx })],
      ...GAME_ARTICLE_KINDS.map((kind): [string, string] => [
        `game article ${kind}`,
        buildGameArticleUserPrompt({ facts: game, reporter: REPORTERS.quill, kind, ctx }),
      ]),
      ...FEATURE_KINDS.map((kind): [string, string] => [
        `feature ${kind}`,
        buildFeatureUserPrompt({
          facts: week,
          reporter: REPORTERS[FEATURE_REPORTER[kind]],
          kind,
          previousPrediction: null,
          ctx,
        }),
      ]),
      ['review', buildReviewPrompt({ facts: game, text: 'A post.', criticized: [] })],
      ['rewrite', buildRewritePrompt('A request.', ['A problem.'])],
      ['system', buildSystemPrompt(Object.values(REPORTERS))],
    ]
    for (const [label, text] of texts) assertClean(text, `${label} (deal ${String(withDeal)})`)
  }
})

void test('PRIV-04: after a talk deal, a reporter\'s prompt holds the deal row and no reason, no range, no "why the GM set a deal"', () => {
  const facts = parsedFacts('game', true)
  const prompt = buildGameUserPrompt({ facts, posts: POSTS })
  const sheetJson = /Fact sheet \(JSON\):\n([\s\S]*?)\n\n/.exec(prompt)?.[1] ?? prompt
  assert.match(sheetJson, /"signings":\[\{[^\]]*"capText":"\$4\.25M"/)
  // the deal line has the seven public keys and no other
  assert.deepEqual(Object.keys(facts.contractNews.signings[0] ?? {}).sort(), [
    'capText',
    'kind',
    'name',
    'seasons',
    'status',
    'termText',
    'typeText',
  ])
  for (const word of [
    'snapshot',
    'ceiling',
    'good will',
    'goodwill',
    'patience',
    'override',
    'fair value',
    'valuation',
    'why the gm',
    'the reason',
    S.toLowerCase(),
  ]) {
    assert.ok(!sheetJson.toLowerCase().includes(word), `the sheet holds "${word}"`)
  }
})

// ── 2d. the press writers (scrum, interview, background, reply, screen) ───

function parsedPressFacts(): { facts: NewsFacts; forbiddenNames: string[] } {
  const r = parseNewsFactsResponse(poison(JSON.parse(JSON.stringify(oct12Response('game')))))
  return { facts: r.facts, forbiddenNames: r.forbiddenNames }
}

void test('PRIV-03 / PRIV-04: no press prompt (scrum question and judge, interview, background, wire reply, screen) holds a private value, even when the context carries them', async () => {
  const { facts, forbiddenNames } = parsedPressFacts()
  const noop = (): Promise<void> => Promise.resolve()
  const m = recordingModel(() => null)

  const ask = poison(
    {
      facts,
      forbiddenNames,
      reporter: 'mercer',
      heat: 'hot',
      player: { name: 'Skater A', pressLevel: 'full' },
      gmNotes: [],
      takes: [],
      history: [],
      questionNumber: 1,
    } as AskContext,
    ['facts'],
  )
  await askQuestion(m.call, ask, noop)
  const judge = poison(
    {
      ...ask,
      answer: 'We played hard.',
      followUpAllowed: true,
      history: [{ question: 'How was it?', answer: null }],
    } as JudgeContext,
    ['facts'],
  )
  await judgeAnswer(m.call, judge, noop)

  const interview = poison(
    {
      facts,
      forbiddenNames,
      takes: [],
      reporter: 'quill',
      player: { name: 'Skater A', pressLevel: 'full' },
      topic: null,
      history: [],
      position: 1,
    } as InterviewContext,
    ['facts'],
  )
  await askInterviewQuestion(m.call, interview, noop)

  const background = poison(
    {
      kind: 'scrum',
      facts,
      forbiddenNames,
      reporter: 'mercer',
      player: { name: 'Skater A', pressLevel: 'full' },
      seed: 'How is Skater A doing?',
      subject: null,
      blockedNames: [],
      history: [],
    } as BackgroundAskContext,
    ['facts'],
  )
  await askBackgroundQuestion(m.call, background, noop)

  const wire = poison(
    {
      facts,
      forbiddenNames,
      reporter: 'mercer',
      post: 'A desk post.',
      member: { name: 'Skater A', pressLevel: 'full' },
      reply: 'Nice one, thanks.',
    } as WireReplyContext,
    ['facts'],
  )
  await writeWireReply(m.call, wire, noop)

  assert.ok(m.reqs.length >= 5, `the writers made ${String(m.reqs.length)} requests`)
  assertClean(textOfReqs(m.reqs), 'press requests')
  assertClean(wireReplyPrompt(wire), 'wire reply prompt')
  assertClean(screenPrompt('A message', 'mercer'), 'screen prompt')
})

// ── 3. other players' open talks ──────────────────────────────────────────

/** A talk of another player, with sentinels in every private field and an offer nobody else has. */
function mateTalk(over: Partial<NegotiationRow> = {}): NegotiationRow {
  return {
    id: 90,
    playerId: MATE_ID,
    clubSeasonId: SEASON_ID,
    origin: 'talks' as const,
    state: 'offered' as const,
    mode: 'self' as const,
    baseContractId: 101,
    snapshot: {
      ...SNAPSHOT,
      fair: { contractType: 'one-way' as const, capHit: 8_123_456, seasons: 4, value: 0.9 },
      ruleVersion: 'MATE-RULE-SENTINEL-7731',
      inputs: { note: 'MATE-NOTE-SENTINEL-7731' },
    },
    patience: 1,
    roundsUsed: 4,
    threadId: 'mate-thread-7731',
    openedAt: '2026-12-09T18:00:00.000Z',
    lastPlayerAt: '2026-12-09T19:00:00.000Z',
    sheetVersion: 2,
    sheet: {
      talkId: 90,
      version: 2,
      terms: { contractType: 'one-way' as const, capHit: 4_975_000, seasons: 3 },
      startSeasonLabel: 'Season 2',
      endSeasonLabel: 'Season 4',
      text: 'Term sheet, version 2',
    },
    sheetHash: 'mate-hash-7731',
    acceptedAt: null,
    acceptedBy: null,
    executedContractId: null,
    executedAt: null,
    announcedAt: null,
    endedReason: null,
    ...over,
  }
}
const MATE_TOKENS = [
  '4975000',
  '4,975,000',
  '$4.975M',
  '8123456',
  '8,123,456',
  '$8.123M',
  '8.12M',
  'MATE-RULE-SENTINEL-7731',
  'MATE-NOTE-SENTINEL-7731',
  'mate-thread-7731',
  'mate-hash-7731',
]

function everythingSaid(rig: Rig): string {
  return [
    textOfReqs(rig.model.requests),
    JSON.stringify(rig.ops.posts),
    rig.logs.join('\n'),
    JSON.stringify(rig.st.audits),
    // the seeded turn of the other talk is the test's own input, not something said
    JSON.stringify(rig.st.turns.filter((t) => t.negotiationId !== 90)),
  ].join('\n')
}

void test("another player's open talk never reaches a writer, a post, a log or an audit line for this player (and not the other way round)", async () => {
  const rig = makeRig({
    store: { contract: null },
    model: { line: () => 'I want you here, Player A. My offer is $3.7M for 3 seasons.' },
  })
  const dealsOfPlayerB = capSheet().deals.find((d) => d.playerId === MATE_ID)
  assert.ok(dealsOfPlayerB !== undefined, "the cap sheet has the other player's approved deal")
  // Player B (the other player) has an open talk with a sheet on the table.
  rig.st.talks.set(90, mateTalk())
  rig.st.turns.push({
    negotiationId: 90,
    round: 4,
    intent: 'ask',
    decision: {
      stance: 'final',
      offer: { contractType: 'one-way', capHit: 4_975_000, seasons: 3 },
      reasonKeys: ['goal_met'],
      patienceDelta: -1,
      allowedNumbers: [4_975_000, 3],
      sullyLine: 'final_advice',
      halLine: false,
    },
    createdAt: '2026-12-09T19:00:00.000Z',
  })

  // Player A opens talks (own contract restored) and talks, naming Player B once.
  rig.st.contract = {
    id: 100,
    playerId: PLAYER_ID,
    contractType: 'one-way',
    capHit: 3_500_000,
    lengthYears: 3,
    signedIndex: 4,
  }
  const r = await rig.rt.handlers.onMenu(rig.ctx(PLAYER_DISCORD), 'open')
  assert.match(r.text, /Your talks are open/, r.text)
  const mine = [...rig.st.talks.values()].find((t) => t.playerId === PLAYER_ID)
  assert.ok(mine !== undefined)
  rig.model.intent = (text) =>
    text.includes('Player B')
      ? { kind: 'question', capHit: 0, seasons: 0, reasons: [], asksAbout: 'comparable' }
      : text.includes('best offer')
        ? { kind: 'ask', capHit: 4_200_000, seasons: 0, reasons: [], asksAbout: 'none' }
        : { kind: 'chat', capHit: 0, seasons: 0, reasons: [], asksAbout: 'none' }
  for (const text of ['why does Player B make more?', 'ok, what is your best offer?', 'fine']) {
    await rig.rt.message(
      { store: rig.store, ops: rig.ops, log: rig.deps.log, now: rig.deps.now },
      rig.deps.config,
      { talk: mine, userId: PLAYER_DISCORD, text, settings: rig.st.settings },
    )
  }
  assert.ok(rig.model.requests.length > 3, 'the writers ran')
  const said = everythingSaid(rig)
  for (const token of MATE_TOKENS)
    assert.ok(!said.includes(token), `Player A's talk holds ${token}`)
  // the other player's approved deal (public) may be named, and Dot does state its cap hit
  assert.match(textsOf(rig.ops, 'dot').join('\n'), /Player B: one-way, \$5M a season/)
})

/** Two open talks and one poll pass a day later; only the stale one is nudged. */
async function passWithTwoTalks(stale: 'mine' | 'mate'): Promise<{ rig: Rig; reqs: Req[] }> {
  const rig = makeRig({ model: { line: () => 'Player A, still here when you are ready.' } })
  rig.st.talks.set(90, mateTalk({ lastPlayerAt: '2026-12-09T19:00:00.000Z' }))
  const opened = await rig.rt.handlers.onMenu(rig.ctx(PLAYER_DISCORD), 'open')
  assert.match(opened.text, /Your talks are open/, opened.text)
  const mine = [...rig.st.talks.values()].find((t) => t.playerId === PLAYER_ID)
  assert.ok(mine !== undefined)
  const fresh = '2026-12-11T19:30:00.000Z'
  const old = '2026-12-10T18:00:00.000Z'
  await rig.store.updateNegotiation(mine.id, { lastPlayerAt: stale === 'mine' ? old : fresh })
  rig.st.talks.set(90, mateTalk({ lastPlayerAt: stale === 'mate' ? old : fresh }))
  rig.clock.now = new Date('2026-12-11T20:00:00.000Z')
  const before = rig.model.requests.length
  await rig.rt.pass(rig.st.settings)
  return { rig, reqs: rig.model.requests.slice(before) }
}

void test("the poll pass: the nudge for Player A holds nothing of the other player's open talk", async () => {
  const { rig, reqs } = await passWithTwoTalks('mine')
  assert.ok(reqs.length >= 1, 'a nudge was written')
  const said = textOfReqs(reqs) + JSON.stringify(rig.ops.posts) + rig.logs.join('\n')
  for (const token of MATE_TOKENS) assert.ok(!said.includes(token), `A's nudge holds ${token}`)
})

void test("the poll pass: the nudge for the other player holds nothing of Player A's talk, offer or snapshot", async () => {
  const { rig, reqs } = await passWithTwoTalks('mate')
  assert.ok(reqs.length >= 1, 'a nudge was written')
  const said = textOfReqs(reqs) + rig.logs.join('\n')
  const mine = [...rig.st.talks.values()].find((t) => t.playerId === PLAYER_ID)
  assert.ok(mine !== undefined)
  const myOffer = String(mine.sheet?.terms.capHit ?? 3_675_000)
  for (const token of [
    SNAPSHOT.ruleVersion,
    '4000000',
    '4,000,000',
    '$4M',
    myOffer,
    '3.675M',
    'contracts-v2',
  ]) {
    assert.ok(!said.includes(token), `the other player's nudge holds ${token}`)
  }
})

void test("the other player's talk is not even read when Player A talks: every talk lookup of the service is for Player A", async () => {
  const rig = makeRig({
    model: { line: () => 'Noted, Player A. The offer stays at $3.7M for 3 seasons.' },
  })
  rig.st.talks.set(90, mateTalk())
  const asked: string[] = []
  const spy = new Proxy(rig.store, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown
      if (typeof v !== 'function') return v
      return (...args: unknown[]) => {
        asked.push(
          `${String(prop)}(${args.map((a) => (typeof a === 'string' || typeof a === 'number' ? String(a) : '{}')).join(',')})`,
        )
        return (v as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  const rt = createFoRuntime({ ...rig.deps, store: spy })
  const opened = await rt.handlers.onMenu(rig.ctx(PLAYER_DISCORD), 'open')
  assert.match(opened.text, /Your talks are open/, opened.text)
  const mine = [...rig.st.talks.values()].find((t) => t.playerId === PLAYER_ID)
  assert.ok(mine !== undefined)
  await rt.message(
    { store: spy, ops: rig.ops, log: rig.deps.log, now: rig.deps.now },
    rig.deps.config,
    {
      talk: mine,
      userId: PLAYER_DISCORD,
      text: 'what is the best you can do?',
      settings: rig.st.settings,
    },
  )
  const lookups = asked.filter((c) =>
    /^(getNegotiation|getNegotiationByThread|findLiveNegotiation|listTurns)\(/.test(c),
  )
  assert.ok(lookups.length >= 1, `the service looked up talks: ${lookups.join(' ')}`)
  for (const call of lookups) {
    assert.ok(
      !call.includes('(90)') && !call.includes('mate-thread'),
      `a lookup of the other talk: ${call}`,
    )
    const live = /^findLiveNegotiation\((\d+),/.exec(call)
    if (live !== null) assert.equal(Number(live[1]), PLAYER_ID)
  }
  // the pass reads every talk (it must, to nudge), but without the snapshot (`TalkPassRow`)
})

// ── 4. logs ────────────────────────────────────────────────────────────────

/** Source text of every call of one of the logging functions, with its arguments. */
function callsOf(text: string, names: RegExp): { name: string; args: string }[] {
  const out: { name: string; args: string }[] = []
  const re = new RegExp(`(?<![\\w.$])(${names.source})\\s*\\(`, 'g')
  for (const m of text.matchAll(re)) {
    const open = m.index + m[0].length - 1
    const end = closeOf(text, open)
    if (end > open) out.push({ name: m[1] ?? '', args: text.slice(open + 1, end) })
  }
  return out
}

/** The index of the `)` that closes the `(` at `open`; strings, templates and comments are skipped. */
function closeOf(t: string, open: number): number {
  let depth = 0
  for (let i = open; i < t.length; i++) {
    const c = t[i]
    if (c === "'" || c === '"') {
      i = skipString(t, i, c)
    } else if (c === '`') {
      i = skipTemplate(t, i)
    } else if (c === '/' && t[i + 1] === '/') {
      while (i < t.length && t[i] !== '\n') i++
    } else if (c === '/' && t[i + 1] === '*') {
      i = t.indexOf('*/', i + 2) + 1
    } else if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}
function skipString(t: string, i: number, q: string): number {
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === '\\') j++
    else if (t[j] === q) return j
  }
  return t.length
}
function skipTemplate(t: string, i: number): number {
  for (let j = i + 1; j < t.length; j++) {
    if (t[j] === '\\') j++
    else if (t[j] === '`') return j
    else if (t[j] === '$' && t[j + 1] === '{') {
      let depth = 0
      for (let k = j + 1; k < t.length; k++) {
        if (t[k] === '{') depth++
        else if (t[k] === '}') {
          depth--
          if (depth === 0) {
            j = k
            break
          }
        } else if (t[k] === '`') k = skipTemplate(t, k)
        else if (t[k] === "'" || t[k] === '"') k = skipString(t, k, String(t[k]))
      }
    }
  }
  return t.length
}

/** The code parts of a call: template interpolations and every argument that is not a plain string. */
function expressionsOf(args: string): string[] {
  const out: string[] = []
  let rest = args
  // template literals: take the `${...}` parts
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '`') {
      const end = skipTemplate(rest, i)
      const lit = rest.slice(i, end + 1)
      for (let j = 0; j < lit.length; j++) {
        if (lit[j] === '$' && lit[j + 1] === '{') {
          let depth = 0
          for (let k = j + 1; k < lit.length; k++) {
            if (lit[k] === '{') depth++
            else if (lit[k] === '}') {
              depth--
              if (depth === 0) {
                out.push(lit.slice(j + 2, k))
                j = k
                break
              }
            }
          }
        }
      }
      rest = rest.slice(0, i) + ' '.repeat(end + 1 - i) + rest.slice(end + 1)
      i = end
    } else if (rest[i] === "'" || rest[i] === '"') {
      const end = skipString(rest, i, String(rest[i]))
      rest = rest.slice(0, i) + ' '.repeat(end + 1 - i) + rest.slice(end + 1)
      i = end
    }
  }
  const bare = rest.replace(/\s+/g, ' ').replace(/[+,]/g, ' ').trim()
  if (bare !== '') out.push(bare)
  return out
}

/**
 * Words that name player text, a model line, the snapshot or a note. None may appear in the code
 * of a log call or of an error message (`reason(err)` logs the message of an error).
 */
const FORBIDDEN_IN_LOG =
  /\b(text|playerText|content|note|notes|snapshot|ceiling|goodwill|goodwillPoints|patience|sheet|terms|offer|capHit|decision|reasons|reasonKeys|intent|body|line|lines|answer|reply|overrideNote|endedReason|fair|coach|JSON|stringify)\b/

const LOG_NAMES =
  /deps\.log|d\.log|log|console\.log|console\.debug|console\.error|console\.warn|console\.info/
const FO_FILES = DISCORD.filter((f) => discordPrivate(f.path))

void test('logs: no log call in the front office service holds player text, a model line, the snapshot or a note', () => {
  let calls = 0
  const bad: string[] = []
  for (const f of FO_FILES) {
    const code = stripComments(f.text)
    for (const c of callsOf(code, LOG_NAMES)) {
      calls++
      for (const e of expressionsOf(c.args)) {
        const hit = FORBIDDEN_IN_LOG.exec(e)
        if (hit !== null) bad.push(`${f.path}: ${c.name}(...${hit[0]}...) in "${e.slice(0, 80)}"`)
      }
    }
  }
  assert.ok(calls > 50, `the scan found ${String(calls)} log calls`)
  assert.deepEqual(bad, [])
})

void test('logs: no error message of the front office code is built from player text, a model line, the snapshot or a note', () => {
  let calls = 0
  const bad: string[] = []
  for (const f of FO_FILES) {
    const code = stripComments(f.text)
    for (const c of callsOf(code, /new (?:Error|RangeError|TypeError)/)) {
      calls++
      for (const e of expressionsOf(c.args)) {
        const hit = FORBIDDEN_IN_LOG.exec(e)
        if (hit !== null) bad.push(`${f.path}: new Error(...${hit[0]}...) in "${e.slice(0, 80)}"`)
      }
    }
  }
  assert.ok(calls > 5, `the scan found ${String(calls)} error constructions`)
  assert.deepEqual(bad, [])
})

void test('logs: the scanner of log calls finds a leak (a check of the check)', () => {
  const bad = (src: string): boolean =>
    callsOf(src, LOG_NAMES).some((c) => expressionsOf(c.args).some((e) => FORBIDDEN_IN_LOG.test(e)))
  assert.ok(bad('deps.log(`[frontoffice] talk ${msg.text}`)'))
  assert.ok(bad('log(`x ${talk.snapshot.fair.capHit}`)'))
  assert.ok(bad('console.log(JSON.stringify(row))'))
  assert.ok(bad('log("a", note)'))
  assert.ok(!bad('deps.log(`[frontoffice] talk ${String(talk.id)}: ${reasonText(err)}`)'))
  assert.ok(!bad('log("the player said text and content")'))
  assert.equal(callsOf('const x = backlog(1); catalog(2)', LOG_NAMES).length, 0)
})

void test('logs, run time: a whole talk with a failing model, a bad Accept and a blocked deal logs no player text, snapshot number or note', async () => {
  const UNIQUE = 'UNIQUE-WORDS-5532'
  const rig = makeRig({
    store: { goals: [{ id: 1, status: 'met' } as never], coach: 1 },
    web: {
      fair: {
        status: 'ok',
        snapshot: { ...SNAPSHOT, ruleVersion: S, inputs: { note: S, ppg: 1.8 } },
      },
      cap: { status: 'ok', sheet: capSheet() },
    },
    model: { failAll: true },
  })
  const r = await rig.rt.handlers.onMenu(rig.ctx(), 'open')
  assert.match(r.text, /Your talks are open/, r.text)
  const talk = [...rig.st.talks.values()].at(-1)
  assert.ok(talk !== undefined)
  for (const text of [
    `${UNIQUE} give me 4.2M`,
    `${UNIQUE} Player B earns more`,
    'you are all idiots',
  ]) {
    await rig.rt.message(
      { store: rig.store, ops: rig.ops, log: rig.deps.log, now: rig.deps.now },
      rig.deps.config,
      { talk, userId: PLAYER_DISCORD, text, settings: rig.st.settings },
    )
  }
  const logsAndAudit =
    rig.logs.join('\n') + JSON.stringify(rig.st.audits) + JSON.stringify(rig.st.spend)
  for (const token of [UNIQUE, S, '4000000', '3675000', 'idiots', 'good will', 'patience']) {
    assert.ok(!logsAndAudit.includes(token), `a log or audit line holds ${token}`)
  }
})

// ── PRIV-07: the press routers ignore a front office thread ───────────────

void test('PRIV-07: a message in a front office thread reaches no press answer, no model, no post, and writes nothing', async () => {
  const t = pressSetup()
  const touched: string[] = []
  const store = new Proxy(t.deps.store, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown
      if (typeof v !== 'function') return v
      return (...args: unknown[]) => {
        touched.push(String(prop))
        return (v as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  const deps = { ...t.deps, store }
  const cfg = { ...pressConfig('live'), wireReplies: true }
  const route = createMessageRouter({
    deps,
    config: cfg,
    log: (m) => t.logs.push(m),
    fetchRoles: () => Promise.resolve([]),
  })
  const FO_THREAD = 'fo-thread-4417'
  const base: MessageInput = {
    channelId: FO_THREAD,
    guildId: cfg.guildId,
    userId: USER_A,
    userIsBot: false,
    isPlain: true,
    inThread: true,
    text: 'PRIVATE-DEAL-TALK-4417 I want 4.2M for 3 seasons, Dex Mercer ur trash',
    messageId: 'fo-msg-1',
    reference: null,
  }
  for (const msg of [
    base,
    { ...base, text: 'Talia thanks, that is a great answer', messageId: 'fo-msg-2' },
    {
      ...base,
      messageId: 'fo-msg-3',
      reference: {
        messageId: 'fo-ray-1',
        authorId: 'ray',
        content: 'My offer is $3.7M.',
        customIds: [],
      },
    },
    { ...base, userIsBot: true, messageId: 'fo-msg-4' },
    { ...base, mentionUserIds: ['1'], mentionRoleIds: ['2'], messageId: 'fo-msg-5' },
  ] as MessageInput[]) {
    await route(msg)
  }
  assert.equal(t.sent.length, 0, 'no reporter post')
  assert.equal(t.edits.length + t.removed.length + t.threads.length + t.dms.length, 0)
  assert.equal(t.modelCalls.length, 0, 'no model call')
  assert.equal(t.screened.length, 0, 'the screen was not asked')
  assert.ok(!t.logs.join('\n').includes('PRIVATE-DEAL-TALK-4417'), 'the text is not logged')
  // only reads: the router asked who owns the thread and whether it is a press thread, and nothing else
  const writes = touched.filter(
    (n) => !/^(get|list|find|is|scrumThreadOwner|has|load|read)/.test(n),
  )
  assert.deepEqual(writes, [])
  assert.ok(touched.includes('scrumThreadOwner'), 'the lookup ran (the route was exercised)')
})

void test('PRIV-07: the press code never names a front office thread or talk (static)', () => {
  const press = DISCORD.filter((f) => f.path.startsWith('press/'))
  assert.ok(press.length > 40)
  for (const f of press) {
    assert.doesNotMatch(
      stripComments(f.text),
      /frontoffice|FoTalk|FoStore|fo_thread|front_office/i,
      f.path,
    )
  }
})
