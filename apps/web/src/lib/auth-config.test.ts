/**
 * Member-login contract (plan: docs/superpowers/plans/2026-10-09-member-logins-step-1.md).
 * Replaces the pre-launch "account system disabled" guards: logins are on, and
 * these pin what they must never become — password sign-in, an email scope, a
 * fallback secret, open sign-up.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import {
  DISABLED_AUTH_PATHS,
  isClosedAuthPrefix,
  DISCORD_SCOPES,
  customDiscordAvatar,
  loginErrorMessage,
  mapDiscordProfile,
  readAuthEnv,
} from './auth-config.ts'

const GOOD = {
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'https://boogeymen.app',
  DISCORD_CLIENT_ID: 'id',
  DISCORD_CLIENT_SECRET: 'secret',
}

void test('readAuthEnv accepts a complete https configuration', () => {
  const env = readAuthEnv(GOOD)
  assert.equal(env.baseURL, 'https://boogeymen.app')
  assert.equal(env.secret, GOOD.BETTER_AUTH_SECRET)
})

void test('readAuthEnv allows plain http only on localhost', () => {
  assert.equal(
    readAuthEnv({ ...GOOD, BETTER_AUTH_URL: 'http://localhost:3000' }).baseURL,
    'http://localhost:3000',
  )
  assert.throws(() => readAuthEnv({ ...GOOD, BETTER_AUTH_URL: 'http://boogeymen.app' }), /https/)
})

void test('readAuthEnv fails closed: no fallback secret, no missing credentials', () => {
  const { BETTER_AUTH_SECRET: _s, ...noSecret } = GOOD
  assert.throws(() => readAuthEnv(noSecret), /BETTER_AUTH_SECRET/)
  assert.throws(() => readAuthEnv({ ...GOOD, BETTER_AUTH_SECRET: 'short' }), /BETTER_AUTH_SECRET/)
  assert.throws(() => readAuthEnv({ ...GOOD, DISCORD_CLIENT_SECRET: '' }), /DISCORD/)
  assert.throws(() => readAuthEnv({ ...GOOD, BETTER_AUTH_URL: '' }), /BETTER_AUTH_URL/)
})

void test('Discord asks for identify only — never the email scope', () => {
  assert.deepEqual([...DISCORD_SCOPES], ['identify'])
})

void test('a Discord profile maps to an undeliverable, per-account address', () => {
  const user = mapDiscordProfile({ id: '123', username: 'silky', global_name: 'Silky' })
  assert.equal(user.email, 'discord-123@users.invalid')
  assert.equal(user.name, 'Silky')
  assert.equal(mapDiscordProfile({ id: '9', username: 'raw', global_name: null }).name, 'raw')
})

void test('password, reset, linking and self-edit endpoints are closed', () => {
  for (const path of [
    '/sign-up/email',
    '/sign-in/email',
    '/request-password-reset',
    '/reset-password',
    '/change-password',
    '/update-user',
    '/update-session',
    '/delete-user',
    '/delete-user/callback',
    '/link-social',
  ]) {
    assert.ok((DISABLED_AUTH_PATHS as readonly string[]).includes(path), `${path} must be disabled`)
  }
})

/**
 * Better Auth's own router, with this list as `disabledPaths` and no database: a closed path
 * must answer 404 (so the strings really match the installed version's endpoint paths), and an
 * open one (`/get-session`) must not. If a Better Auth upgrade renames a path, this fails.
 */
void test('the real Better Auth handler answers 404 on the closed paths', async () => {
  const auth = betterAuth({
    baseURL: 'https://boogeymen.app',
    secret: 'x'.repeat(40),
    telemetry: { enabled: false },
    database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
    emailAndPassword: { enabled: false },
    disabledPaths: [...DISABLED_AUTH_PATHS],
  })
  const probe = async (method: 'GET' | 'POST', path: string) =>
    (
      await auth.handler(
        new Request(`https://boogeymen.app/api/auth${path}`, {
          method,
          headers: { origin: 'https://boogeymen.app', 'content-type': 'application/json' },
          body: method === 'POST' ? '{}' : null,
        }),
      )
    ).status
  assert.equal(await probe('POST', '/update-session'), 404)
  assert.equal(await probe('GET', '/delete-user/callback?token=a'), 404)
  assert.equal(await probe('POST', '/update-user'), 404)
  assert.equal(await probe('POST', '/sign-in/email'), 404)
  assert.notEqual(await probe('GET', '/get-session'), 404)
})

void test('the reset-password callback is closed by prefix, other paths are untouched', () => {
  assert.equal(isClosedAuthPrefix('/api/auth/reset-password/abc123'), true)
  assert.equal(isClosedAuthPrefix('/api/auth/reset-password/'), true)
  assert.equal(isClosedAuthPrefix('/api/auth/callback/discord'), false)
  assert.equal(isClosedAuthPrefix('/api/auth/sign-in/social'), false)
  assert.equal(isClosedAuthPrefix('/api/auth/get-session'), false)
  assert.equal(isClosedAuthPrefix('/api/auth/reset-passwordx'), false)
})

void test('the auth route answers 404 for a closed prefix on every method, before Better Auth', () => {
  const src = readFileSync(new URL('../app/api/auth/[...all]/route.ts', import.meta.url), 'utf8')
  const gate = src.indexOf('isClosedAuthPrefix(new URL(request.url).pathname)')
  const handler = src.indexOf('toNextJsHandler(getAuth())')
  assert.ok(gate !== -1 && handler !== -1 && gate < handler)
  for (const m of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
    assert.ok(src.includes(`export const ${m} = handle('${m}')`), `${m} goes through handle()`)
  }
})

void test('login errors come from a fixed dictionary, never the raw code', () => {
  assert.equal(loginErrorMessage(null), null)
  assert.match(loginErrorMessage('invite_expired') ?? '', /expired/)
  const injected = loginErrorMessage('<script>alert(1)</script>')
  assert.ok(injected && !injected.includes('<script>'))
})

void test('the auth instance keeps the invite gate and no password sign-in', () => {
  const src = readFileSync(new URL('./auth.ts', import.meta.url), 'utf8')
  assert.match(src, /emailAndPassword:\s*\{\s*enabled:\s*false\s*\}/)
  assert.match(src, /disableImplicitSignUp:\s*true/)
  assert.match(src, /disableDefaultScope:\s*true/)
  assert.match(src, /accountLinking:\s*\{\s*enabled:\s*false\s*\}/)
  assert.match(src, /user:\s*\{\s*create:\s*\{\s*before:/, 'user.create.before is the invite gate')
  assert.doesNotMatch(src, /dev-only|change-me/i, 'no hardcoded fallback secret')
})

void test('only a custom Discord avatar link is kept', () => {
  const custom =
    'https://cdn.discordapp.com/avatars/320600985372196866/a1b2c3d4e5f60718293a4b5c6d7e8f90.png'
  const animated =
    'https://cdn.discordapp.com/avatars/320600985372196866/a_a1b2c3d4e5f60718293a4b5c6d7e8f90.gif'
  assert.equal(customDiscordAvatar(custom), custom)
  assert.equal(customDiscordAvatar(animated), animated)
  assert.equal(customDiscordAvatar('https://cdn.discordapp.com/embed/avatars/3.png'), null)
  assert.equal(customDiscordAvatar('https://evil.example/avatars/1/abc.png'), null)
  assert.equal(customDiscordAvatar(`${custom}?x=1`), null)
  assert.equal(customDiscordAvatar(null), null)
  assert.equal(customDiscordAvatar(undefined), null)
})
