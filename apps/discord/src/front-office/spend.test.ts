import test from 'node:test'
import assert from 'node:assert/strict'
import type { FoSettings, FoUsageRow, SpendKind } from '@eanhl/db/front-office'
import { costUsd } from '../news/cost.ts'
import { edmontonMonthStart, foRecorder, spendGate, type SpendGateDeps } from './spend.ts'

const SETTINGS: FoSettings = {
  talksOn: true,
  goalsOn: true,
  deadlineOn: true,
  talkCapUsd: 1.25,
  monthCapUsd: 10,
  roundCap: 8,
}
const NOW = new Date('2026-12-04T18:00:00.000Z')

function gateDeps(over: {
  talk?: number
  month?: number
  news?: number
  limit?: number
  settings?: FoSettings
  fail?: 'settings' | 'talk' | 'month' | 'news'
}): SpendGateDeps & { sinceSeen: string[] } {
  const sinceSeen: string[] = []
  const boom = (w: string) => {
    if (over.fail === w) throw new Error('db down')
  }
  return {
    sinceSeen,
    now: () => NOW,
    store: {
      getSettings: async () => {
        boom('settings')
        return over.settings ?? SETTINGS
      },
      spentOnRef: async (_k: SpendKind, _id: number) => {
        boom('talk')
        return over.talk ?? 0
      },
      spentSince: async (since: string) => {
        boom('month')
        sinceSeen.push(since)
        return over.month ?? 0
      },
      newsMonthSpend: async () => {
        boom('news')
        return { usd: over.news ?? 0, limitUsd: over.limit ?? 100 }
      },
    },
  }
}

void test('everything inside the limits: ok', async () => {
  assert.deepEqual(await spendGate(gateDeps({}), 7, 0.1), { ok: true })
  assert.deepEqual(await spendGate(gateDeps({}), null, 0.1), { ok: true })
})

void test('layer 1, the talk: spent + estimate must be within the cap (exactly on it is allowed)', async () => {
  assert.deepEqual(await spendGate(gateDeps({ talk: 1.15 }), 7, 0.1), { ok: true })
  assert.deepEqual(await spendGate(gateDeps({ talk: 1.2 }), 7, 0.1), {
    ok: false,
    reason: 'talk_cap',
  })
  // A call with no talk (Dot's answer, a new talk) has no talk layer.
  assert.deepEqual(await spendGate(gateDeps({ talk: 99 }), null, 0.1), { ok: true })
  // The cap is the settings row's, not a constant.
  const low = { ...SETTINGS, talkCapUsd: 0.5 }
  assert.deepEqual(await spendGate(gateDeps({ talk: 0.45, settings: low }), 7, 0.1), {
    ok: false,
    reason: 'talk_cap',
  })
})

void test('layer 2, the month: the front office spend since the Edmonton month start', async () => {
  const d = gateDeps({ month: 9.95 })
  assert.deepEqual(await spendGate(d, 7, 0.1), { ok: false, reason: 'month_cap' })
  assert.deepEqual(d.sinceSeen, ['2026-12-01T07:00:00.000Z'])
  assert.deepEqual(await spendGate(gateDeps({ month: 9.85 }), 7, 0.1), { ok: true })
  assert.deepEqual(await spendGate(gateDeps({ month: 9.95 }), null, 0.1), {
    ok: false,
    reason: 'month_cap',
  })
})

void test('layer 3, the shared news limit: a new talk needs under 80%, a running talk under 95%', async () => {
  // limit 100: 80 is the new-talk line, 95 the running line.
  assert.deepEqual(await spendGate(gateDeps({ news: 79.8 }), null, 0.1), { ok: true })
  assert.deepEqual(await spendGate(gateDeps({ news: 79.95 }), null, 0.1), {
    ok: false,
    reason: 'news_limit',
  })
  assert.deepEqual(await spendGate(gateDeps({ news: 85 }), null, 0.1, { phase: 'new' }), {
    ok: false,
    reason: 'news_limit',
  })
  // The same 85 does not stop a running talk.
  assert.deepEqual(await spendGate(gateDeps({ news: 85 }), 7, 0.1), { ok: true })
  assert.deepEqual(await spendGate(gateDeps({ news: 85 }), null, 0.1, { phase: 'running' }), {
    ok: true,
  })
  assert.deepEqual(await spendGate(gateDeps({ news: 94.95 }), 7, 0.1), {
    ok: false,
    reason: 'news_limit',
  })
  // A bigger limit moves both lines.
  assert.deepEqual(await spendGate(gateDeps({ news: 94.95, limit: 200 }), 7, 0.1), { ok: true })
})

void test('the layers run in order: the talk first, then the month, then the news limit', async () => {
  const all = gateDeps({ talk: 5, month: 50, news: 99 })
  assert.deepEqual(await spendGate(all, 7, 0.1), { ok: false, reason: 'talk_cap' })
  const two = gateDeps({ month: 50, news: 99 })
  assert.deepEqual(await spendGate(two, 7, 0.1), { ok: false, reason: 'month_cap' })
})

void test('any read error, or a bad estimate, is a stop (fail closed)', async () => {
  for (const fail of ['settings', 'talk', 'month', 'news'] as const) {
    assert.deepEqual(await spendGate(gateDeps({ fail }), 7, 0.1), {
      ok: false,
      reason: 'unreadable',
    })
  }
  for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(await spendGate(gateDeps({}), 7, bad), { ok: false, reason: 'unreadable' })
  }
})

void test('the Edmonton month start: daylight time, standard time, and the change days', () => {
  const at = (iso: string) => edmontonMonthStart(new Date(iso)).toISOString()
  // December and January: standard time (UTC-7).
  assert.equal(at('2026-12-04T18:00:00Z'), '2026-12-01T07:00:00.000Z')
  assert.equal(at('2027-01-14T03:00:00Z'), '2027-01-01T07:00:00.000Z')
  // July: daylight time (UTC-6).
  assert.equal(at('2026-07-20T12:00:00Z'), '2026-07-01T06:00:00.000Z')
  // It is still November 30 in Edmonton at 03:00 UTC on December 1: the month is November (UTC-6
  // until the first Sunday of November, 2026-11-01, then UTC-7).
  assert.equal(at('2026-12-01T03:00:00Z'), '2026-11-01T06:00:00.000Z')
  // The first instant of December in Edmonton.
  assert.equal(at('2026-12-01T07:00:00Z'), '2026-12-01T07:00:00.000Z')
  // Month ends and starts around the spring change (2027-03-14).
  assert.equal(at('2027-03-14T12:00:00Z'), '2027-03-01T07:00:00.000Z')
  assert.equal(at('2027-04-01T05:59:00Z'), '2027-03-01T07:00:00.000Z')
  assert.equal(at('2027-04-01T06:00:00Z'), '2027-04-01T06:00:00.000Z')
})

void test('the recorder writes the spend row and the usage row, and returns the cost', async () => {
  const spend: { kind: SpendKind; refId: number | null; usd: number }[] = []
  const usage: FoUsageRow[] = []
  const record = foRecorder({
    recordSpend: async (r) => void spend.push(r),
    recordNewsUsage: async (r) => void usage.push(r),
  })
  const u = {
    input_tokens: 4000,
    output_tokens: 500,
    cache_read_input_tokens: 1000,
    cache_creation_input_tokens: null,
  }
  const usd = await record({
    kind: 'talk',
    refId: 7,
    purpose: 'write',
    model: 'claude-sonnet-5-5',
    usage: u,
  })
  assert.equal(usd, costUsd('claude-sonnet-5-5', u))
  assert.ok(usd > 0)
  assert.deepEqual(spend, [{ kind: 'talk', refId: 7, usd }])
  assert.deepEqual(usage, [
    {
      purpose: 'write',
      model: 'claude-sonnet-5-5',
      inputTokens: 4000,
      outputTokens: 500,
      cacheReadTokens: 1000,
      cacheWriteTokens: 0,
      costUsd: usd,
    },
  ])
  // A review call of a monthly kind: no ref id, purpose review.
  await record({ kind: 'dot', refId: null, purpose: 'review', model: 'claude-haiku-5-5', usage: u })
  assert.equal(spend[1]?.kind, 'dot')
  assert.equal(spend[1]?.refId, null)
  assert.equal(usage[1]?.purpose, 'review')
})

void test('the recorder: a talk or goal call with no id writes nothing', async () => {
  let writes = 0
  const record = foRecorder({
    recordSpend: async () => void writes++,
    recordNewsUsage: async () => void writes++,
  })
  const u = { input_tokens: 1, output_tokens: 1 }
  for (const kind of ['talk', 'goal'] as const) {
    await assert.rejects(
      record({ kind, refId: null, purpose: 'write', model: 'claude-sonnet-5-5', usage: u }),
    )
  }
  assert.equal(writes, 0)
})

void test('the recorder: when one write fails the other is still tried, and the error holds no detail', async () => {
  let usageWrites = 0
  const record = foRecorder({
    recordSpend: async () => {
      throw new Error('relation secret_table does not exist')
    },
    recordNewsUsage: async () => void usageWrites++,
  })
  await assert.rejects(
    record({
      kind: 'dot',
      refId: null,
      purpose: 'write',
      model: 'claude-sonnet-5-5',
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
    (err: Error) => !err.message.includes('secret_table'),
  )
  assert.equal(usageWrites, 1)
})

void test('the recorder: a store with recordSpendAndUsage gets ONE call (one transaction) and no separate writes', async () => {
  const seen: unknown[] = []
  let separate = 0
  const record = foRecorder({
    recordSpend: async () => void separate++,
    recordNewsUsage: async () => void separate++,
    recordSpendAndUsage: async (a) => void seen.push(a),
  })
  const u = { input_tokens: 1000, output_tokens: 100 }
  const usd = await record({
    kind: 'talk',
    refId: 7,
    purpose: 'review',
    model: 'claude-haiku-5-5',
    usage: u,
  })
  assert.equal(separate, 0)
  assert.deepEqual(seen, [
    {
      kind: 'talk',
      refId: 7,
      usage: {
        purpose: 'review',
        model: 'claude-haiku-5-5',
        inputTokens: 1000,
        outputTokens: 100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        costUsd: usd,
      },
    },
  ])
})

void test('the recorder: a failed single transaction throws with no detail', async () => {
  const record = foRecorder({
    recordSpend: async () => undefined,
    recordNewsUsage: async () => undefined,
    recordSpendAndUsage: async () => {
      throw new Error('relation secret_table does not exist')
    },
  })
  await assert.rejects(
    record({
      kind: 'dot',
      refId: null,
      purpose: 'write',
      model: 'claude-sonnet-5-5',
      usage: { input_tokens: 1, output_tokens: 1 },
    }),
    (err: Error) => !err.message.includes('secret_table'),
  )
})
