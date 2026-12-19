import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig, nightCallMode, nightCardOn } from './config.ts'

const TOKEN = 'a'.repeat(32)
const HOOK = 'https://discord.com/api/webhooks/123/abc'

void test('live config (explicit DISCORD_DRY_RUN=0) with defaults', () => {
  const r = loadConfig({
    DISCORD_DRY_RUN: '0',
    DISCORD_WEBHOOK_URL: HOOK,
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000/',
  })
  assert.ok(r.ok)
  assert.equal(r.config.dryRun, false)
  assert.equal(r.config.webBaseUrl, 'http://web:3000')
  assert.equal(r.config.siteUrl, 'https://boogeymen.app')
  assert.equal(r.config.pollIntervalMs, 60000)
})

void test('no webhook and no dry run ⇒ idle (a host nobody opted in never posts)', () => {
  const r = loadConfig({
    DISCORD_DRY_RUN: '0',
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000',
  })
  assert.equal(r.ok, false)
})

void test('dry run unless DISCORD_DRY_RUN is exactly 0 (unset, true, 1, yes all dry)', () => {
  for (const v of [undefined, '', '1', 'true', 'yes', ' 1 ', 'false']) {
    const r = loadConfig({
      DISCORD_DRY_RUN: v,
      DISCORD_WEBHOOK_URL: HOOK,
      DISCORD_INTERNAL_TOKEN: TOKEN,
      WEB_INTERNAL_URL: 'http://web:3000',
    })
    assert.ok(r.ok)
    assert.equal(r.config.dryRun, true, `DISCORD_DRY_RUN=${String(v)}`)
  }
  const live = loadConfig({
    DISCORD_DRY_RUN: ' 0 ',
    DISCORD_WEBHOOK_URL: HOOK,
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000',
  })
  assert.ok(live.ok && !live.config.dryRun)
})

void test('dry run needs no webhook', () => {
  const r = loadConfig({
    DISCORD_DRY_RUN: '1',
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000',
  })
  assert.ok(r.ok)
  assert.equal(r.config.dryRun, true)
  assert.equal(r.config.webhookUrl, null)
})

void test('rejects a non-Discord webhook URL and a short token, without echoing them', () => {
  const r = loadConfig({
    DISCORD_WEBHOOK_URL: 'https://evil.example/hook',
    DISCORD_INTERNAL_TOKEN: 'tiny-s3cret',
    WEB_INTERNAL_URL: 'http://web:3000',
  })
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.problems.length, 2)
    assert.ok(r.problems.every((p) => !p.includes('evil.example') && !p.includes('tiny-s3cret')))
  }
})

void test('night card switch: on only for exactly 1; default off', () => {
  const base = {
    DISCORD_DRY_RUN: '0',
    DISCORD_WEBHOOK_URL: HOOK,
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000',
  }
  for (const v of [undefined, '', '0', 'true', 'yes', 'on', '11', 'false']) {
    const r = loadConfig({ ...base, DISCORD_NIGHT_CARD: v })
    assert.ok(r.ok)
    assert.equal(r.config.nightCard, false, `DISCORD_NIGHT_CARD=${String(v)}`)
    assert.equal(nightCardOn({ DISCORD_NIGHT_CARD: v }), false)
  }
  const on = loadConfig({ ...base, DISCORD_NIGHT_CARD: ' 1 ' })
  assert.ok(on.ok && on.config.nightCard)
  assert.equal(nightCardOn({ DISCORD_NIGHT_CARD: '1' }), true)
  // The dry-run switch is separate: both can be on, and the dry run wins in the cycle.
  const both = loadConfig({ ...base, DISCORD_DRY_RUN: '1', DISCORD_NIGHT_CARD: '1' })
  assert.ok(both.ok && both.config.nightCard && both.config.dryRun)
})

void test('night call check switch: off (default) | log | on, exactly; anything else is off', () => {
  const base = {
    DISCORD_DRY_RUN: '0',
    DISCORD_WEBHOOK_URL: HOOK,
    DISCORD_INTERNAL_TOKEN: TOKEN,
    WEB_INTERNAL_URL: 'http://web:3000',
  }
  for (const v of [undefined, '', 'off', '0', '1', 'true', 'yes', 'ON', 'Log', 'logs', 'on log']) {
    assert.equal(nightCallMode({ NIGHT_CALL_CHECK: v }), 'off', `NIGHT_CALL_CHECK=${String(v)}`)
    const r = loadConfig({ ...base, NIGHT_CALL_CHECK: v })
    assert.ok(r.ok && r.config.nightCallCheck === 'off')
  }
  assert.equal(nightCallMode({ NIGHT_CALL_CHECK: 'log' }), 'log')
  assert.equal(nightCallMode({ NIGHT_CALL_CHECK: ' on ' }), 'on')
  const r = loadConfig({ ...base, NIGHT_CALL_CHECK: 'log' })
  assert.ok(r.ok && r.config.nightCallCheck === 'log')
})
