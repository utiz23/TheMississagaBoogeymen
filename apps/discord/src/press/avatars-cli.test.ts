/**
 * Reporter bot avatars CLI: arguments, the plan, the dry run and `--apply` against a FAKE Discord.
 * No test sends a request: `fetch` is always a fake.
 *
 * Run: node --test apps/discord/src/press/avatars-cli.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { REPORTER_IDS } from '@eanhl/db/news'
import {
  AVATAR_REPORTER_IDS,
  DEFAULT_DIR,
  DISCORD_ME_URL,
  MAX_AVATAR_BYTES,
  avatarFile,
  parseArgs,
  planAvatars,
  pngProblem,
  redact,
  runAvatars,
  tokenVar,
  type CliArgs,
  type FetchInit,
  type FetchLike,
  type FetchResult,
} from './avatars-cli.ts'

// ── Fakes ────────────────────────────────────────────────────────────────────

/** The first 24 bytes of a PNG of the given size, padded to `bytes`. */
function fakePng(width = 256, height = 256, bytes = 1000): Buffer {
  const b = Buffer.alloc(bytes)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

const DIR = '/portraits'
const tokenOf = (id: string) => `SECRET-TOKEN-${id}-abc123`
const ALL_TOKENS = Object.fromEntries(AVATAR_REPORTER_IDS.map((id) => [tokenVar(id), tokenOf(id)]))
const goodFiles = () =>
  new Map(AVATAR_REPORTER_IDS.map((id) => [path.join(DIR, avatarFile(id)), fakePng()]))

function reader(files: Map<string, Buffer>) {
  return (file: string): Buffer => {
    const b = files.get(file)
    if (b === undefined) throw new Error(`ENOENT ${file}`)
    return b
  }
}

interface Call {
  url: string
  init: FetchInit
}

function fakeDiscord(answer: (call: Call, n: number) => FetchResult | Error) {
  const calls: Call[] = []
  const fetch: FetchLike = (url, init) => {
    const call = { url, init }
    calls.push(call)
    const a = answer(call, calls.length)
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a)
  }
  return { calls, fetch }
}

const ok = (username: string): FetchResult => ({
  status: 200,
  ok: true,
  json: () => Promise.resolve({ username }),
})
const status = (code: number, body: unknown = {}): FetchResult => ({
  status: code,
  ok: false,
  json: () => Promise.resolve(body),
})
const neverFetch: FetchLike = () => {
  throw new Error('a dry run must not call Discord')
}

function args(over: Partial<CliArgs> = {}): CliArgs {
  return { apply: false, dir: DIR, ids: [...AVATAR_REPORTER_IDS], ...over }
}

async function run(
  a: CliArgs,
  over: {
    env?: Record<string, string | undefined>
    files?: Map<string, Buffer>
    fetch?: FetchLike
  } = {},
) {
  const lines: string[] = []
  const report = await runAvatars(a, {
    env: over.env ?? ALL_TOKENS,
    readFile: reader(over.files ?? goodFiles()),
    fetch: over.fetch ?? neverFetch,
    log: (l) => lines.push(l),
  })
  return { report, lines, text: lines.join('\n') }
}

// ── Arguments ────────────────────────────────────────────────────────────────

void test('parseArgs: no flag is a dry run of the 8 bots; --dry-run is the same', () => {
  for (const argv of [[], ['--dry-run'], ['--', '--dry-run']]) {
    const p = parseArgs(argv)
    assert.ok(p.ok)
    assert.equal(p.args.apply, false)
    assert.equal(p.args.dir, DEFAULT_DIR)
    assert.deepEqual(p.args.ids, AVATAR_REPORTER_IDS)
  }
  assert.equal(AVATAR_REPORTER_IDS.length, 8)
  assert.ok(!AVATAR_REPORTER_IDS.includes('halberd'))
  assert.equal(REPORTER_IDS.length, 9)
})

void test('parseArgs: only --apply makes a real run', () => {
  const p = parseArgs(['--apply'])
  assert.ok(p.ok)
  assert.equal(p.args.apply, true)
})

void test('parseArgs: --only keeps the list order and refuses Halberd and unknown ids', () => {
  const p = parseArgs(['--only', 'pettibone,Barlow'])
  assert.ok(p.ok)
  assert.deepEqual(p.args.ids, ['barlow', 'pettibone'])
  const h = parseArgs(['--only', 'halberd'])
  assert.ok(!h.ok)
  assert.match(h.error, /halberd has no portrait/)
  const u = parseArgs(['--only', 'nobody'])
  assert.ok(!u.ok)
  assert.match(u.error, /not a reporter id/)
})

void test('parseArgs: strict (unknown flag, both modes, a missing value, a flag twice)', () => {
  for (const argv of [
    ['--force'],
    ['--apply', '--dry-run'],
    ['--only'],
    ['--dir', '--apply'],
    ['--apply', '--apply'],
    ['apply'],
  ]) {
    assert.equal(parseArgs(argv).ok, false, argv.join(' '))
  }
})

// ── Files ────────────────────────────────────────────────────────────────────

void test('pngProblem: accepts a small 256x256 PNG only', () => {
  assert.equal(pngProblem(fakePng()), null)
  assert.equal(pngProblem(Buffer.from('<html>')), 'not a PNG file')
  assert.match(pngProblem(fakePng(1254, 1254)) ?? '', /1254x1254, not 256x256/)
  assert.match(pngProblem(fakePng(256, 256, MAX_AVATAR_BYTES + 1)) ?? '', /limit 200000/)
})

void test('the committed portraits: one usable 256 px PNG for each of the 8 bots', () => {
  const rows = planAvatars({
    ids: AVATAR_REPORTER_IDS,
    dir: DEFAULT_DIR,
    env: {},
    readFile: (f) => readFileSync(f),
  })
  assert.equal(rows.length, 8)
  for (const r of rows) {
    assert.equal(r.problem, null, `${r.id}: ${r.problem ?? ''}`)
    assert.ok(r.png !== null && r.png.length > 1000, r.id)
    assert.equal(r.token, null)
  }
})

// ── Dry run ──────────────────────────────────────────────────────────────────

void test('dry run: lists 8 bots, sends nothing, prints no token', async () => {
  const { report, lines, text } = await run(args())
  assert.equal(report.listed, 8)
  assert.equal(report.requests, 0)
  assert.deepEqual(report.changed, [])
  assert.deepEqual(report.failed, [])
  assert.match(lines[0] ?? '', /DRY RUN\. Nothing is sent to Discord/)
  assert.equal(lines.filter((l) => l.includes('would change')).length, 8)
  assert.match(text, /halberd\s+June Halberd\s+never changed/)
  assert.match(text, /8 bot\(s\) listed, 8 file\(s\) usable, 8 with a token\. Nothing was changed/)
  for (const id of AVATAR_REPORTER_IDS) assert.ok(!text.includes(tokenOf(id)), id)
  assert.ok(!text.includes('SECRET'))
})

void test('dry run with no token: still lists 8 bots and names the unset variables', async () => {
  const { report, lines, text } = await run(args(), { env: {} })
  assert.equal(report.listed, 8)
  assert.equal(report.requests, 0)
  assert.equal(lines.filter((l) => l.includes('would be skipped (no token)')).length, 8)
  assert.match(text, /token: unset \(PRESS_TOKEN_BARLOW\)/)
  assert.match(text, /8 file\(s\) usable, 0 with a token/)
})

void test('dry run: a missing or full-size file is reported as not usable', async () => {
  const files = goodFiles()
  files.delete(path.join(DIR, avatarFile('voss')))
  files.set(path.join(DIR, avatarFile('rink')), fakePng(1254, 1254))
  const { report, text } = await run(args(), { files })
  assert.deepEqual(report.failed, ['voss', 'rink'])
  assert.match(text, /voss-256\.png: cannot be read\. NOT USABLE/)
  assert.match(text, /rink-256\.png: is 1254x1254, not 256x256\. NOT USABLE/)
  assert.match(text, /6 file\(s\) usable/)
})

// ── Apply (fake Discord) ─────────────────────────────────────────────────────

void test('apply: one PATCH per bot with its own token and a PNG data URI; Halberd gets none', async () => {
  const d = fakeDiscord((c) => {
    const id = AVATAR_REPORTER_IDS.find((i) => c.init.headers.authorization === `Bot ${tokenOf(i)}`)
    return ok(`bot-${id ?? 'unknown'}`)
  })
  const { report, text } = await run(args({ apply: true }), { fetch: d.fetch })
  assert.equal(d.calls.length, 8)
  assert.equal(report.requests, 8)
  assert.deepEqual(report.changed, AVATAR_REPORTER_IDS)
  const expected = `data:image/png;base64,${fakePng().toString('base64')}`
  assert.deepEqual(
    d.calls.map((c) => c.init.headers.authorization),
    AVATAR_REPORTER_IDS.map((id) => `Bot ${tokenOf(id)}`),
  )
  for (const c of d.calls) {
    assert.equal(c.url, DISCORD_ME_URL)
    assert.equal(c.init.method, 'PATCH')
    assert.deepEqual(JSON.parse(c.init.body), { avatar: expected })
  }
  assert.match(text, /barlow\s+Wade Barlow\s+CHANGED \(Discord user: bot-barlow\)/)
  assert.match(text, /8 changed, 0 skipped, 0 failed, 8 request\(s\) sent/)
  assert.ok(!text.includes('SECRET'))
})

void test('apply: a rate limit is not tried again, and the other bots still run', async () => {
  const d = fakeDiscord((_c, n) => (n === 2 ? status(429, { retry_after: 612.4 }) : ok('a bot')))
  const { report, text } = await run(args({ apply: true }), { fetch: d.fetch })
  assert.equal(d.calls.length, 8, 'one request per bot, no second try')
  assert.deepEqual(report.failed, ['voss'])
  assert.equal(report.changed.length, 7)
  assert.match(
    text,
    /voss.*rate limit \(HTTP 429, wait 613 s\)\. Not tried again: run later with --only voss/,
  )
})

void test('apply: a bot with no token or no usable file gets no request', async () => {
  const files = goodFiles()
  files.delete(path.join(DIR, avatarFile('quill')))
  const env = { ...ALL_TOKENS, [tokenVar('mercer')]: '  ' }
  const d = fakeDiscord(() => ok('a bot'))
  const { report, text } = await run(args({ apply: true }), { fetch: d.fetch, files, env })
  assert.equal(d.calls.length, 6)
  assert.deepEqual(report.skipped, ['mercer'])
  assert.deepEqual(report.failed, ['quill'])
  assert.match(text, /mercer\s+Dex Mercer\s+SKIPPED, token: unset \(PRESS_TOKEN_MERCER\)/)
  for (const c of d.calls) assert.notEqual(c.init.headers.authorization, 'Bot ')
})

void test('apply --only: only the named bot gets a request', async () => {
  const d = fakeDiscord(() => ok('Gord'))
  const { report } = await run(args({ apply: true, ids: ['pettibone'] }), { fetch: d.fetch })
  assert.equal(d.calls.length, 1)
  assert.equal(d.calls[0]?.init.headers.authorization, `Bot ${tokenOf('pettibone')}`)
  assert.deepEqual(report.changed, ['pettibone'])
})

void test('apply: no token in the output, also when Discord or the network echoes it', async () => {
  const d = fakeDiscord((c, n) => {
    const auth = c.init.headers.authorization
    if (n === 1) return new Error(`connect failed with header ${auth}`)
    if (n === 2) return status(401, { message: auth })
    if (n === 3) return status(500, { message: auth })
    return ok(auth.replace('Bot ', ''))
  })
  const { report, text } = await run(args({ apply: true }), { fetch: d.fetch })
  assert.equal(d.calls.length, 8)
  assert.deepEqual(report.failed, ['barlow', 'voss', 'mercer'])
  assert.match(text, /barlow.*FAILED, no answer from Discord \(Error\)/)
  assert.match(text, /voss.*refused the token \(HTTP 401\): check PRESS_TOKEN_VOSS/)
  assert.match(text, /mercer.*FAILED \(HTTP 500\)/)
  assert.match(text, /CHANGED \(Discord user: \[token removed\]\)/)
  for (const id of AVATAR_REPORTER_IDS) assert.ok(!text.includes(tokenOf(id)), id)
  assert.ok(!text.includes('SECRET'))
})

void test('redact: replaces every token, and an empty token changes nothing', () => {
  assert.equal(
    redact('a TOK1 b TOK2 TOK1', ['TOK1', 'TOK2']),
    'a [token removed] b [token removed] [token removed]',
  )
  assert.equal(redact('plain line', ['']), 'plain line')
})
