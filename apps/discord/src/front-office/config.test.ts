import test from 'node:test'
import assert from 'node:assert/strict'
import { CHEL_ROLE_ID } from '../press/config.ts'
import { FO_BOT_IDS, foTokenVar, loadFoConfig } from './config.ts'

const GUILD = '111111111111111111'
const TEST_CH = '222222222222222222'
const LIVE_CH = '333333333333333333'
const GM = '444444444444444444'

const TOKENS = Object.fromEntries(FO_BOT_IDS.map((id) => [foTokenVar(id), `SECRET-TOKEN-${id}`]))
const FULL_ENV: Record<string, string | undefined> = {
  ...TOKENS,
  FO_GUILD_ID: GUILD,
  FO_TEST_CHANNEL_ID: TEST_CH,
  FO_LIVE_CHANNEL_ID: LIVE_CH,
  FO_GM_USER_ID: GM,
  DISCORD_INTERNAL_TOKEN: 'x'.repeat(32),
  WEB_INTERNAL_URL: 'http://web:3000/',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET-KEY-VALUE',
}

void test('the five bots are Ray, Dot, Bunk, Hal and Sully, one token variable each', () => {
  assert.deepEqual([...FO_BOT_IDS], ['ray', 'dot', 'bunk', 'hal', 'sully'])
  assert.deepEqual(FO_BOT_IDS.map(foTokenVar), [
    'FO_TOKEN_RAY',
    'FO_TOKEN_DOT',
    'FO_TOKEN_BUNK',
    'FO_TOKEN_HAL',
    'FO_TOKEN_SULLY',
  ])
})

void test('no FO_MODE ⇒ trial, the channel is the test channel, models and limits default', () => {
  const r = loadFoConfig(FULL_ENV)
  assert.ok(r.ok)
  assert.equal(r.config.mode, 'trial')
  assert.equal(r.config.channelId, TEST_CH)
  assert.equal(r.config.guildId, GUILD)
  assert.equal(r.config.gmUserId, GM)
  assert.equal(r.config.tokens.sully, 'SECRET-TOKEN-sully')
  assert.deepEqual(Object.keys(r.config.tokens).sort(), [...FO_BOT_IDS].sort())
  assert.equal(r.config.model, 'claude-sonnet-5-5')
  assert.equal(r.config.fastModel, 'claude-haiku-5-5')
  assert.equal(r.config.webBaseUrl, 'http://web:3000')
  assert.equal(r.config.pollIntervalMs, 15000)
  assert.equal(r.config.chelRoleId, CHEL_ROLE_ID)
  assert.equal(r.config.monthlyLimitUsd, 20)
})

void test('FO_MODE must be exactly "live"; LIVE, " live", true ⇒ trial', () => {
  for (const v of ['LIVE', ' live', 'live ', 'true', '1', '']) {
    const r = loadFoConfig({ ...FULL_ENV, FO_MODE: v })
    assert.ok(r.ok, `FO_MODE=${v}`)
    assert.equal(r.config.mode, 'trial', `FO_MODE=${v}`)
    assert.equal(r.config.channelId, TEST_CH)
  }
})

void test('FO_MODE=live ⇒ the channel is the live channel', () => {
  const r = loadFoConfig({ ...FULL_ENV, FO_MODE: 'live' })
  assert.ok(r.ok)
  assert.equal(r.config.mode, 'live')
  assert.equal(r.config.channelId, LIVE_CH)
})

void test('each mode needs its own channel only', () => {
  const noLive = { ...FULL_ENV, FO_LIVE_CHANNEL_ID: undefined }
  assert.ok(loadFoConfig(noLive).ok)
  const liveNoTest = { ...FULL_ENV, FO_MODE: 'live', FO_TEST_CHANNEL_ID: undefined }
  assert.ok(loadFoConfig(liveNoTest).ok)
  const liveNoLive = { ...FULL_ENV, FO_MODE: 'live', FO_LIVE_CHANNEL_ID: undefined }
  const r = loadFoConfig(liveNoLive)
  assert.equal(r.ok, false)
  if (!r.ok) assert.deepEqual(r.problems, ['FO_LIVE_CHANNEL_ID is unset or not a Discord ID'])
})

void test('missing token ⇒ names the variable, never any token value', () => {
  const r = loadFoConfig({ ...FULL_ENV, FO_TOKEN_BUNK: undefined })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.deepEqual(r.problems, ['FO_TOKEN_BUNK is unset'])
  assert.ok(!r.problems.join('\n').includes('SECRET'))
})

void test('nothing set ⇒ every problem is listed, by variable name only', () => {
  const r = loadFoConfig({})
  assert.equal(r.ok, false)
  if (r.ok) return
  for (const name of [
    'FO_TOKEN_RAY',
    'FO_TOKEN_DOT',
    'FO_TOKEN_BUNK',
    'FO_TOKEN_HAL',
    'FO_TOKEN_SULLY',
    'FO_GUILD_ID',
    'FO_GM_USER_ID',
    'FO_TEST_CHANNEL_ID',
    'ANTHROPIC_API_KEY',
    'DISCORD_INTERNAL_TOKEN',
    'WEB_INTERNAL_URL',
  ]) {
    assert.ok(
      r.problems.some((p) => p.startsWith(name)),
      name,
    )
  }
})

void test('blank token counts as unset; bad snowflakes name the variable, never the value', () => {
  const blank = loadFoConfig({ ...FULL_ENV, FO_TOKEN_DOT: '   ' })
  assert.equal(blank.ok, false)
  if (!blank.ok) assert.deepEqual(blank.problems, ['FO_TOKEN_DOT is unset'])
  const bad = loadFoConfig({
    ...FULL_ENV,
    FO_GUILD_ID: 'not-an-id-GUILD',
    FO_TEST_CHANNEL_ID: '123',
    FO_GM_USER_ID: '',
  })
  assert.equal(bad.ok, false)
  if (bad.ok) return
  assert.equal(bad.problems.length, 3)
  const text = bad.problems.join('\n')
  assert.ok(!text.includes('not-an-id-GUILD') && !text.includes('123'))
})

void test('the API key and the internal token are checked, never copied into a problem', () => {
  const r = loadFoConfig({
    ...FULL_ENV,
    ANTHROPIC_API_KEY: '  ',
    DISCORD_INTERNAL_TOKEN: 'short-SECRET',
  })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.deepEqual(r.problems, [
    'ANTHROPIC_API_KEY is unset',
    'DISCORD_INTERNAL_TOKEN is unset or shorter than 16 characters',
  ])
  assert.ok(!r.problems.join('\n').includes('SECRET'))
  const ok = loadFoConfig(FULL_ENV)
  assert.ok(ok.ok)
  assert.ok(!JSON.stringify(ok.config).includes('sk-ant'))
})

void test('overrides: models, poll interval, Chel role, monthly limit', () => {
  const r = loadFoConfig({
    ...FULL_ENV,
    FO_MODEL: 'claude-opus-5-5',
    FO_FAST_MODEL: 'claude-haiku-5-5',
    FO_POLL_INTERVAL_MS: '5000',
    FO_CHEL_ROLE_ID: '555555555555555555',
    NEWS_MONTHLY_LIMIT_USD: '100',
  })
  assert.ok(r.ok)
  assert.equal(r.config.model, 'claude-opus-5-5')
  assert.equal(r.config.pollIntervalMs, 5000)
  assert.equal(r.config.chelRoleId, '555555555555555555')
  assert.equal(r.config.monthlyLimitUsd, 100)
  // A bad role id falls back to the club's role.
  const bad = loadFoConfig({ ...FULL_ENV, FO_CHEL_ROLE_ID: 'nope' })
  assert.ok(bad.ok)
  assert.equal(bad.config.chelRoleId, CHEL_ROLE_ID)
})

// ── media scenes (task press-fo-media) ───────────────────────────────────────

const MEDIA_ENV = { ...FULL_ENV, PRESS_TOKEN_BARLOW: 'SECRET-PRESS-barlow' }

void test('FO_MEDIA_MODE unset ⇒ media off (fail closed); the rest of the config is unchanged', () => {
  for (const v of [undefined, '', 'on', 'TRIAL', ' live', 'true', '1']) {
    const r = loadFoConfig({ ...FULL_ENV, FO_MODE: 'live', FO_MEDIA_MODE: v })
    assert.ok(r.ok, `FO_MEDIA_MODE=${String(v)}`)
    assert.equal(r.config.media?.mode, 'off', `FO_MEDIA_MODE=${String(v)}`)
    assert.equal(r.config.mode, 'live')
  }
})

void test('FO_MEDIA_MODE=trial ⇒ scenes post only in the test channel, also when the front office is live', () => {
  for (const foMode of [undefined, 'live']) {
    const r = loadFoConfig({ ...MEDIA_ENV, FO_MODE: foMode, FO_MEDIA_MODE: 'trial' })
    assert.ok(r.ok)
    assert.equal(r.config.media?.mode, 'trial')
    assert.equal(r.config.media?.channelId, TEST_CH)
  }
})

void test('FO_MEDIA_MODE=live needs FO_MODE=live too; with a trial front office it is trial (test channel)', () => {
  const live = loadFoConfig({ ...MEDIA_ENV, FO_MODE: 'live', FO_MEDIA_MODE: 'live' })
  assert.ok(live.ok)
  assert.equal(live.config.media?.mode, 'live')
  assert.equal(live.config.media?.channelId, LIVE_CH)
  const trial = loadFoConfig({ ...MEDIA_ENV, FO_MEDIA_MODE: 'live' })
  assert.ok(trial.ok)
  assert.equal(trial.config.media?.mode, 'trial')
  assert.equal(trial.config.media?.channelId, TEST_CH)
})

void test('media trial with no valid test channel ⇒ media off with a problem that names the variable only', () => {
  const r = loadFoConfig({
    ...MEDIA_ENV,
    FO_MODE: 'live',
    FO_MEDIA_MODE: 'trial',
    FO_TEST_CHANNEL_ID: 'not-an-id',
  })
  assert.ok(r.ok, 'a media problem never stops the front office')
  assert.equal(r.config.media?.mode, 'off')
  assert.deepEqual(r.config.media?.problems, ['FO_TEST_CHANNEL_ID is unset or not a Discord ID'])
})

void test('media reads the reporter tokens (PRESS_TOKEN_*); a missing one is skipped, a token is never in a problem', () => {
  const r = loadFoConfig({
    ...FULL_ENV,
    FO_MEDIA_MODE: 'trial',
    PRESS_TOKEN_BARLOW: 'SECRET-PRESS-barlow',
    PRESS_TOKEN_MERCER: '  ',
  })
  assert.ok(r.ok)
  assert.deepEqual(r.config.media?.reporterTokens, { barlow: 'SECRET-PRESS-barlow' })
  assert.deepEqual(r.config.media?.problems, [])
  const none = loadFoConfig({ ...FULL_ENV, FO_MEDIA_MODE: 'trial' })
  assert.ok(none.ok)
  assert.equal(none.config.media?.mode, 'off')
  assert.deepEqual(none.config.media?.problems, ['no PRESS_TOKEN_* reporter token is set'])
  assert.ok(!JSON.stringify(none.config.media).includes('SECRET'))
})
