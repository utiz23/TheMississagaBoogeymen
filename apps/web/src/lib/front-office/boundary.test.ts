/* eslint-disable @typescript-eslint/dot-notation -- tsc needs brackets for process.env */
/**
 * Front office private-state boundary, web side (plan task F14, design 11 / R85). Tests only.
 *
 * The public web never reads a private front office value:
 *   - the internal fair-deal route sits behind the service token, answers 404 before any read when
 *     the token is wrong, returns only the `Snapshot`, and no public page links to it;
 *   - no page, API route or public library names a `front_office_*` table or a private reader;
 *   - the admin page and its actions ask for the admin first;
 *   - the deal news a reporter reads (PRIV-04) has the deal row and nothing about how it was reached.
 *
 * The import graph (no public file reaches a front office module) is in the Discord boundary test,
 * `apps/discord/src/front-office/boundary.test.ts`, which scans both apps.
 *
 * No database, no network.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { PublicContractRow } from '@eanhl/db/queries'
import { INTERNAL_TOKEN_HEADER } from '../discord/internal-token.ts'
import type { TitleLine } from '../contracts/history.ts'
import type { ProposalInput } from '../contracts/proposal.ts'
import { buildCalendarFromTitles, makeCalendar, seasonIndexOf } from '../contracts/seasons.ts'
import type { SeasonClock } from '../contracts/view.ts'
import { buildContractNews, buildDealBook } from '../news/contracts.ts'
import { handleCapSheet } from './cap-sheet.ts'
import { handleFairDeal, type FairDealLoad } from './fair-deal.ts'
import { authOf } from './http.ts'

const SRC = fileURLToPath(new URL('../../', import.meta.url))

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
const files = walk(SRC)
  .map((abs) => ({
    path: relative(SRC, abs).split(sep).join('/'),
    text: readFileSync(abs, 'utf8'),
  }))
  .filter((f) => !/\.test\.tsx?$/.test(f.path))

const inside = (path: string, ...dirs: string[]): boolean => dirs.some((d) => path.startsWith(d))
/** The admin area and the internal front office routes: where private reads are allowed. */
const privateSide = (path: string): boolean =>
  inside(
    path,
    'app/admin/',
    'app/internal/front-office/',
    'lib/front-office/',
    'components/front-office/',
  )
const stripComments = (t: string): string =>
  t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')

const TOKEN = 'q'.repeat(32)
const NOW = new Date('2026-12-03T18:00:00Z')
const line = (over: Partial<TitleLine>): TitleLine => ({
  titleOrder: 26,
  skaterGp: 0,
  points: 0,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  position: null,
  source: 'ea',
  ...over,
})
const FORWARD: ProposalInput = {
  playerId: 11,
  lines: [line({ titleOrder: 26, skaterGp: 220, points: 410, position: 'center' })],
  preferredPosition: 'center',
}

// ── the internal route ─────────────────────────────────────────────────────

void test('the fair-deal route: a wrong, short, empty or missing token gets 404 before any read, and the token header is the only guard', async () => {
  const saved = process.env['DISCORD_INTERNAL_TOKEN']
  try {
    process.env['DISCORD_INTERNAL_TOKEN'] = TOKEN
    let reads = 0
    const deps = {
      load: (): Promise<FairDealLoad> => {
        reads++
        return Promise.resolve({ eligible: true, input: FORWARD })
      },
      now: () => NOW,
    }
    const req = (headers: Record<string, string>): Request =>
      new Request('http://web/internal/front-office/fair-deal/11', { headers })
    for (const headers of [
      {},
      { [INTERNAL_TOKEN_HEADER]: '' },
      { [INTERNAL_TOKEN_HEADER]: 'wrong'.repeat(8) },
      { [INTERNAL_TOKEN_HEADER]: TOKEN.slice(0, 31) },
      { [INTERNAL_TOKEN_HEADER]: `${TOKEN}x` },
      { authorization: `Bearer ${TOKEN}` },
      { cookie: `token=${TOKEN}` },
    ]) {
      const res = await handleFairDeal(authOf(req(headers)), '11', deps)
      assert.equal(res.status, 404, JSON.stringify(headers))
      assert.equal(await res.text(), 'Not Found')
    }
    assert.equal(reads, 0, 'no read happened for an unauthorised request')
    // an unset or short server token refuses everyone, even the right header
    for (const server of [undefined, '', 'short']) {
      if (server === undefined) delete process.env['DISCORD_INTERNAL_TOKEN']
      else process.env['DISCORD_INTERNAL_TOKEN'] = server
      const res = await handleFairDeal(authOf(req({ [INTERNAL_TOKEN_HEADER]: TOKEN })), '11', deps)
      assert.equal(res.status, 404)
    }
    assert.equal(reads, 0)
    // the cap sheet route has the same guard
    process.env['DISCORD_INTERNAL_TOKEN'] = TOKEN
    let sheetReads = 0
    const cap = await handleCapSheet(authOf(req({})), {
      load: () => {
        sheetReads++
        return Promise.resolve(null)
      },
    })
    assert.equal(cap.status, 404)
    assert.equal(sheetReads, 0)
  } finally {
    if (saved === undefined) delete process.env['DISCORD_INTERNAL_TOKEN']
    else process.env['DISCORD_INTERNAL_TOKEN'] = saved
  }
})

void test('the fair-deal route returns the Snapshot and nothing else: four keys, numbers and plain words only, no free text, never cached', async () => {
  const saved = process.env['DISCORD_INTERNAL_TOKEN']
  try {
    process.env['DISCORD_INTERNAL_TOKEN'] = TOKEN
    const SENTINEL = 'ZZ-WEB-SENTINEL-7714'
    // a load that carries private-looking fields through a cast: the route must not pass them on
    const dirty = {
      eligible: true,
      input: {
        ...FORWARD,
        gmNote: SENTINEL,
        why: SENTINEL,
        overrideNote: SENTINEL,
        note: SENTINEL,
      },
      overrideNote: SENTINEL,
      snapshot: SENTINEL,
    } as unknown as FairDealLoad
    const res = await handleFairDeal(
      authOf(new Request('http://web/x', { headers: { [INTERNAL_TOKEN_HEADER]: TOKEN } })),
      '11',
      { load: () => Promise.resolve(dirty), now: () => NOW },
    )
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const body = (await res.json()) as Record<string, unknown>
    assert.deepEqual(Object.keys(body).sort(), ['at', 'fair', 'inputs', 'ruleVersion'])
    assert.deepEqual(Object.keys(body['fair'] as object).sort(), [
      'capHit',
      'contractType',
      'seasons',
      'value',
    ])
    assert.ok(!JSON.stringify(body).includes(SENTINEL))
    // the inputs are numbers, booleans, null and the two plain words of the role and group
    for (const [k, v] of Object.entries(body['inputs'] as Record<string, unknown>)) {
      const ok =
        v === null ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        (k === 'role' && (v === 'skater' || v === 'goalie')) ||
        (k === 'group' && (v === 'F' || v === 'D'))
      assert.ok(ok, `inputs.${k} is not a plain value`)
    }
  } finally {
    if (saved === undefined) delete process.env['DISCORD_INTERNAL_TOKEN']
    else process.env['DISCORD_INTERNAL_TOKEN'] = saved
  }
})

void test('the internal routes: each route file asks the token first, reads only the contract and season queries, and reads no front office table', () => {
  const routes = files.filter((f) => /^app\/internal\/front-office\/.*route\.ts$/.test(f.path))
  assert.equal(routes.length, 2)
  for (const r of routes) {
    const code = stripComments(r.text)
    assert.match(code, /authOf\(request\)/, `${r.path} reads the token`)
    assert.doesNotMatch(
      code,
      /front_office_|override|snapshot\b.*select|listNoSign|getNegotiation/i,
      r.path,
    )
  }
  // the loaders behind them read contracts, history, positions and the season clock, and nothing of the new tables
  for (const name of [
    'lib/front-office/load.ts',
    'lib/front-office/fair-deal.ts',
    'lib/front-office/cap-sheet.ts',
  ]) {
    const f = files.find((x) => x.path === name)
    assert.ok(f !== undefined, name)
    assert.doesNotMatch(
      stripComments(f.text),
      /front_office_|overrideNote|listNegotiations|listNoSign|getNegotiation|getCoachWord/,
      name,
    )
  }
})

void test('no page, component or route links to or calls an internal front office route', () => {
  const callers = files
    .filter((f) => !inside(f.path, 'app/internal/front-office/'))
    .filter((f) => /\/internal\/front-office|internal\/front-office/.test(stripComments(f.text)))
    .map((f) => f.path)
  assert.deepEqual(callers, [])
  // nor is the admin front office page linked from a public page: only the admin menu names it
  const admins = files
    .filter(
      (f) =>
        !inside(f.path, 'app/admin/', 'components/front-office/', 'components/admin/hub/') &&
        f.path !== 'lib/admin-links.ts',
    )
    .filter((f) => stripComments(f.text).includes('/admin/front-office'))
    .map((f) => f.path)
  assert.deepEqual(admins, [])
})

// ── public pages and API routes ────────────────────────────────────────────

void test('no public page, API route, layout, component or library names a front office table or a private reader', () => {
  const PRIVATE =
    /front_office_[a-z_]+|\boverride_note\b|\boverrideNote\b|\blistNegotiationsAdmin\b|\blistNoSign\b|\bgetCoachWord\b|\bgetNegotiation\b|\bfrontOffice(Negotiations|NoSign|Turns|Goals|Spend|Settings)\b|@eanhl\/db\/front-office/
  const offenders = files
    .filter((f) => !privateSide(f.path))
    .filter((f) => PRIVATE.test(stripComments(f.text)))
    .map((f) => f.path)
  assert.deepEqual(offenders, [])
  const publicRoutes = files.filter(
    (f) => /(^|\/)(route|page|layout)\.tsx?$/.test(f.path) && !privateSide(f.path),
  )
  assert.ok(publicRoutes.length > 25, `scanned ${String(publicRoutes.length)} pages and routes`)
  assert.ok(publicRoutes.some((f) => f.path.startsWith('app/api/')))
})

void test('the admin front office page and every action ask for the admin first', () => {
  const page = files.find((f) => f.path === 'app/admin/front-office/page.tsx')
  assert.ok(page !== undefined)
  const iAdmin = page.text.indexOf('await requireAdmin()')
  const iLoad = page.text.indexOf('await loadFrontOfficePage')
  assert.ok(iAdmin > 0 && iLoad > iAdmin, 'requireAdmin runs before the page reads anything')
  const actions = files.find((f) => f.path === 'app/admin/front-office/actions.ts')
  assert.ok(actions !== undefined)
  assert.match(actions.text, /requireAdmin: async \(\) => \{\s*const user = await requireAdmin\(\)/)
  // every exported action goes through the box functions, which ask `deps.requireAdmin()` first
  const box = files.find((f) => f.path === 'app/admin/front-office/box-actions.ts')
  assert.ok(box !== undefined)
  // every box function (the controls too, which share one helper) takes the admin before it reads the form
  const starts = [...box.text.matchAll(/^(?:export )?async function (\w+)\(/gm)].filter(
    (m) =>
      /Box$|^control$|^controlBox$/.test(m[1] ?? '') ||
      (m[1] ?? '').toLowerCase().includes('control'),
  )
  assert.ok(starts.length >= 6, `found ${String(starts.length)} box functions`)
  for (const m of starts) {
    const body = box.text.slice(m.index + m[0].length, m.index + m[0].length + 700)
    const first = /await (deps\.\w+)\(\)/.exec(body)
    assert.equal(first?.[1], 'deps.requireAdmin', `${m[1] ?? '?'} asks the admin first`)
  }
})

// ── PRIV-04, web side: the deal news ───────────────────────────────────────

const base = buildCalendarFromTitles([
  { id: 1, name: 'NHL 26', releaseOrder: 26, launchedAt: new Date('2025-10-01T00:00:00Z') },
  { id: 7, name: 'NHL 27', releaseOrder: 27, launchedAt: null },
])
const cal = makeCalendar(base.seasons.map((s, i) => ({ ...s, id: 1000 + i })))
const idx = seasonIndexOf(cal, 27, 2) ?? 0
const clock: SeasonClock = {
  calendar: cal,
  currentIndex: idx,
  currentLabel: 'Season 2, NHL 27',
}

void test('PRIV-04: the deal news of an office deal holds the deal row and nothing about how it was reached, even when the row carries private fields', () => {
  const SENTINEL = 'ZZ-NEWS-SENTINEL-2290'
  const row = {
    id: 1,
    playerId: 8,
    isAi: false,
    aiGoalieSide: null,
    aiSide: null,
    aiPosition: null,
    signedSeasonId: 1000 + idx,
    contractType: 'one-way',
    capHit: 4_250_000,
    lengthYears: 3,
    signedTitleId: 7,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    proposedBy: 'office',
    approvedAt: new Date('2026-12-03T06:55:00Z'),
    gamertag: 'player_a',
    jerseyNumber: null,
    // what must never ride along
    gmNote: SENTINEL,
    why: SENTINEL,
    explanation: SENTINEL,
    overrideNote: SENTINEL,
    snapshot: { ruleVersion: SENTINEL },
    ceiling: 7_654_321,
  } as unknown as PublicContractRow
  const book = buildDealBook([row], clock)
  const news = buildContractNews({
    book,
    clock,
    nameOf: () => 'Player A',
    lastPlayedAt: new Date('2026-12-03T07:35:00Z'),
    previousPlayedAt: new Date('2026-12-03T06:45:00Z'),
    titleFirstNight: false,
    titleOrder: 27,
  })
  assert.equal(news.signings.length, 1)
  assert.deepEqual(Object.keys(news.signings[0] ?? {}).sort(), [
    'capText',
    'kind',
    'name',
    'seasons',
    'status',
    'termText',
    'typeText',
  ])
  assert.equal(news.signings[0]?.capText, '$4.25M')
  const text = JSON.stringify(news)
  assert.ok(!text.includes(SENTINEL))
  assert.ok(!text.includes('7654321'))
  assert.doesNotMatch(
    text,
    /"(why|note|notes|reason|reasons|ceiling|snapshot|range|override\w*|proposedBy)"/i,
  )
  assert.doesNotMatch(text, /:"office"/)
})
