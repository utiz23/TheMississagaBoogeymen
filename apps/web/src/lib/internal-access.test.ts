/**
 * The first gate of every /internal/* route (security review 2026-12-17, S2): a request that came
 * through the public tunnel gets 404 even with the right service token; a bot's call from inside
 * Docker does not. Plus a source scan: every internal route and page calls the gate before the
 * token check, so a new one cannot be added without it.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { INTERNAL_TOKEN_HEADER, isInternalTokenValid } from './discord/internal-token.ts'
import {
  INTERNAL_TOKEN_MIN_LENGTH,
  internalRouteRefusal,
  isInternalRequestRefused,
} from './internal-access.ts'

const TOKEN = 't'.repeat(64)
const ENV = { DISCORD_INTERNAL_TOKEN: TOKEN }

/** What a route does: the gate, then the token check, then the work. */
function simulateRoute(request: Request, env: Record<string, string | undefined> = ENV): number {
  const refused = internalRouteRefusal(request, env)
  if (refused) return refused.status
  return isInternalTokenValid(
    request.headers.get(INTERNAL_TOKEN_HEADER),
    env['DISCORD_INTERNAL_TOKEN'],
  )
    ? 200
    : 404
}

const bot = (
  headers: Record<string, string> = {},
  url = 'http://web:3000/internal/discord/game/1',
) => new Request(url, { headers: { [INTERNAL_TOKEN_HEADER]: TOKEN, ...headers } })

void test('a bot call from inside Docker (host web:3000, right token) passes', () => {
  assert.equal(simulateRoute(bot()), 200)
  assert.equal(simulateRoute(bot({ host: 'web:3000' })), 200)
  assert.equal(simulateRoute(bot({}, 'http://localhost:3000/internal/news/week/2026-12-14')), 200)
})

void test('a call through the public tunnel gets 404 even with the right token', () => {
  assert.equal(simulateRoute(bot({ 'cf-connecting-ip': '203.0.113.9' })), 404)
  assert.equal(simulateRoute(bot({ 'cf-ray': 'abc-YEG' })), 404)
  assert.equal(simulateRoute(bot({ 'cdn-loop': 'cloudflare' })), 404)
  assert.equal(simulateRoute(bot({ host: 'boogeymen.app' })), 404)
  assert.equal(simulateRoute(bot({ 'x-forwarded-host': 'www.boogeymen.app' })), 404)
  assert.equal(simulateRoute(bot({}, 'https://boogeymen.app/internal/discord/game/1')), 404)
})

void test('extra public hosts from LIVE_EVENTS_PUBLIC_HOSTS are refused too', () => {
  const env = { ...ENV, LIVE_EVENTS_PUBLIC_HOSTS: 'example.test, other.test' }
  assert.equal(simulateRoute(bot({ host: 'example.test' }), env), 404)
  assert.equal(simulateRoute(bot({ host: 'web:3000' }), env), 200)
})

void test('the service token is still checked after the gate', () => {
  const wrong = new Request('http://web:3000/internal/x', {
    headers: { [INTERNAL_TOKEN_HEADER]: 'w'.repeat(64) },
  })
  assert.equal(simulateRoute(wrong), 404)
  assert.equal(simulateRoute(new Request('http://web:3000/internal/x')), 404)
})

void test('a server token shorter than 32 characters refuses everyone', () => {
  assert.equal(INTERNAL_TOKEN_MIN_LENGTH, 32)
  for (const len of [0, 16, 31]) {
    const env = { DISCORD_INTERNAL_TOKEN: 't'.repeat(len) }
    const req = new Request('http://web:3000/internal/x', {
      headers: { [INTERNAL_TOKEN_HEADER]: env.DISCORD_INTERNAL_TOKEN },
    })
    assert.equal(simulateRoute(req, env), 404, `length ${String(len)}`)
  }
  assert.equal(simulateRoute(bot(), { DISCORD_INTERNAL_TOKEN: undefined }), 404)
  const t32 = 't'.repeat(32)
  const ok = new Request('http://web:3000/internal/x', {
    headers: { [INTERNAL_TOKEN_HEADER]: t32 },
  })
  assert.equal(simulateRoute(ok, { DISCORD_INTERNAL_TOKEN: t32 }), 200)
})

void test('the page form reads headers only (no URL)', () => {
  assert.equal(isInternalRequestRefused(new Headers({ host: 'web:3000' }), undefined, ENV), false)
  assert.equal(
    isInternalRequestRefused(new Headers({ 'cf-connecting-ip': '1.2.3.4' }), undefined, ENV),
    true,
  )
})

const INTERNAL_DIR = fileURLToPath(new URL('../app/internal', import.meta.url))

function entryFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...entryFiles(p))
    else if (/^(route\.ts|page\.tsx|layout\.tsx)$/.test(name)) out.push(p)
  }
  return out
}

void test('every /internal route and page calls the gate before anything else', () => {
  const files = entryFiles(INTERNAL_DIR)
  assert.ok(files.length >= 11, `found only ${String(files.length)} internal entry files`)
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    const rel = relative(INTERNAL_DIR, f)
    const gate = /internalRouteRefusal\(|isInternalRequestRefused\(/.exec(src)
    assert.ok(gate, `${rel} does not call the internal-access gate`)
    // The gate comes before the token check and before a handler runs.
    for (const later of ['isInternalTokenValid(', 'isAuthorized(', 'authOf(', 'handle']) {
      const at = src.indexOf(later, src.indexOf('export '))
      if (at !== -1) assert.ok(gate.index < at, `${rel}: gate must come before ${later}`)
    }
  }
})
