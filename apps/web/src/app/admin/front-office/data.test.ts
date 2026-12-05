import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aiReadOf,
  buildTalkRows,
  controlsFor,
  formatEdmonton,
  formatUsd,
  sheetSummary,
  spendShare,
  stateLabel,
  type TalkInput,
} from './data.ts'

const SHEET = {
  talkId: 4,
  version: 2,
  terms: { contractType: 'two-way', capHit: 2_100_000, seasons: 2 },
  startSeasonLabel: 'Season 2',
  endSeasonLabel: 'Season 3',
  text: 'Term sheet, version 2 ...',
} as const

function talk(over: Partial<TalkInput> = {}): TalkInput {
  return {
    id: 4,
    playerId: 8,
    gamertag: 'Player A',
    state: 'offered',
    origin: 'talks',
    mode: 'self',
    roundsUsed: 3,
    sheetVersion: 2,
    sheet: SHEET,
    openedAt: '2026-12-20T18:00:00.000Z',
    executedAt: null,
    endedReason: null,
    overrideNote: null,
    ...over,
  }
}

void test('controlsFor: which buttons a state gets (the queries refuse the rest again)', () => {
  const c = (s: string) => controlsFor(s)
  for (const s of ['open', 'offered', 'parked', 'idle'])
    assert.deepEqual(
      c(s),
      { freeze: true, resume: false, abort: true, undo: false, reopen: false },
      s,
    )
  assert.deepEqual(c('frozen'), {
    freeze: false,
    resume: true,
    abort: true,
    undo: false,
    reopen: false,
  })
  assert.deepEqual(c('accepted'), {
    freeze: false,
    resume: false,
    abort: true,
    undo: false,
    reopen: false,
  })
  assert.deepEqual(c('executed'), {
    freeze: false,
    resume: false,
    abort: false,
    undo: true,
    reopen: false,
  })
  // Reopen talks only for the two states an Undo or a GM override leaves; they get no other button
  for (const s of ['reversed', 'overridden'])
    assert.deepEqual(
      c(s),
      { freeze: false, resume: false, abort: false, undo: false, reopen: true },
      s,
    )
  for (const s of ['cancelled', 'ended'])
    assert.deepEqual(
      c(s),
      { freeze: false, resume: false, abort: false, undo: false, reopen: false },
      s,
    )
  // an unknown state gets nothing (fail closed)
  assert.deepEqual(c('mystery'), {
    freeze: false,
    resume: false,
    abort: false,
    undo: false,
    reopen: false,
  })
})

void test('stateLabel: plain words, unknown states shown as they are', () => {
  assert.equal(stateLabel('offered'), 'Offer on the table')
  assert.equal(stateLabel('executed'), 'Signed')
  assert.equal(stateLabel('overridden'), 'Overridden by you')
  assert.equal(stateLabel('weird'), 'weird')
  assert.equal(stateLabel('constructor'), 'constructor')
})

void test('formatUsd and spendShare', () => {
  assert.equal(formatUsd(0), '$0.00')
  assert.equal(formatUsd(1.2), '$1.20')
  assert.equal(formatUsd(10), '$10.00')
  assert.equal(formatUsd(0.456), '$0.46')
  assert.deepEqual(spendShare(2.5, 10), { pct: 25, level: 'ok' })
  assert.deepEqual(spendShare(8, 10), { pct: 80, level: 'warn' })
  assert.deepEqual(spendShare(9.5, 10), { pct: 95, level: 'stop' })
  assert.deepEqual(spendShare(12, 10), { pct: 100, level: 'stop' })
  // a zero cap means nothing may be spent
  assert.deepEqual(spendShare(0, 0), { pct: 0, level: 'ok' })
  assert.deepEqual(spendShare(1, 0), { pct: 100, level: 'stop' })
})

void test('sheetSummary shows the offer in words; no sheet shows nothing', () => {
  assert.equal(sheetSummary(SHEET), '2-way deal · $2.1M · 2 seasons · sheet 2')
  assert.equal(sheetSummary(null), null)
  assert.equal(
    sheetSummary({
      ...SHEET,
      version: 1,
      terms: { contractType: 'one-way', capHit: 850_000, seasons: 1 },
    }),
    'One-way · $850K · 1 season · sheet 1',
  )
})

void test('formatEdmonton prints a time with the America/Edmonton zone, not UTC', () => {
  // 18:00 UTC is 11:00 in Edmonton in December (UTC-7)
  assert.match(formatEdmonton('2026-12-20T18:00:00.000Z') ?? '', /^Dec 20, 11:00\sAM$/)
  assert.equal(formatEdmonton(null), null)
  assert.equal(formatEdmonton('not a date'), null)
})

void test('buildTalkRows: one row per talk with spend, words and controls; the snapshot never appears', () => {
  const rows = buildTalkRows(
    [talk(), talk({ id: 5, state: 'executed', executedAt: '2026-12-20T19:00:00.000Z' })],
    new Map([[4, 0.42]]),
    2,
    8,
  )
  assert.equal(rows.length, 2)
  const r = rows[0]
  assert.ok(r)
  assert.equal(r.id, 4)
  assert.equal(r.gamertag, 'Player A')
  assert.equal(r.stateText, 'Offer on the table')
  assert.equal(r.roundsText, '3 of 8 rounds')
  assert.equal(r.spendText, '$0.42')
  assert.equal(r.sheetText, '2-way deal · $2.1M · 2 seasons · sheet 2')
  assert.equal(r.controls.freeze, true)
  assert.equal(r.own, false)
  // a spend that could not be read is shown as unknown, never as zero
  const second = rows[1]
  assert.ok(second)
  assert.equal(second.spendText, 'unknown')
  assert.equal(second.controls.undo, true)
  assert.ok(!/snapshot/i.test(JSON.stringify(rows)))
})

void test('buildTalkRows: your own player is flagged (FO3) and the override note shows only on an overridden talk', () => {
  const rows = buildTalkRows(
    [
      talk({ playerId: 2, gamertag: 'Silky', state: 'executed' }),
      talk({ id: 6, state: 'overridden', overrideNote: 'my reason' }),
      talk({ id: 7, state: 'offered', overrideNote: 'stale' }),
    ],
    new Map(),
    2,
    8,
  )
  assert.equal(rows[0]?.own, true)
  assert.equal(rows[1]?.note, 'my reason')
  assert.equal(rows[2]?.note, null)
  // no viewer player id: nobody is "own"
  assert.equal(buildTalkRows([talk({ playerId: 2 })], new Map(), null, 8)[0]?.own, false)
})

void test('aiReadOf: the latest turn that stored what the AI read; raw JSON is checked field by field', () => {
  const at = '2026-12-05T18:00:00.000Z'
  const seen = (n: number) => ({
    dossier: `# Player dossier ${String(n)}`,
    journal: `# Journal ${String(n)}`,
  })
  const turns = [
    { decision: { stance: 'hold', seen: seen(1), ai: { by: 'model', calls: 1 } }, createdAt: at },
    {
      decision: {
        stance: 'move',
        seen: seen(2),
        ai: { by: 'ladder', why: 'bad_answer', calls: 2 },
      },
      createdAt: at,
    },
    { decision: { stance: 'reply_only' }, createdAt: at },
  ]
  const read = aiReadOf(turns)
  assert.ok(read)
  assert.equal(read.dossier, '# Player dossier 2')
  assert.equal(read.journal, '# Journal 2')
  assert.equal(read.decidedBy, 'fixed ladder')
  assert.equal(read.reason, null)
  assert.equal(read.atText, 'Dec 5, 11:00 AM')
  const first = aiReadOf([
    { decision: { seen: seen(1), ai: { by: 'model', reason: 'A fair point.' } }, createdAt: at },
  ])
  assert.deepEqual([first?.decidedBy, first?.reason], ['AI', 'A fair point.'])
  // nothing stored, a broken shape, an over-long text
  assert.equal(aiReadOf([]), null)
  assert.equal(
    aiReadOf([
      { decision: null, createdAt: at },
      { decision: { seen: { dossier: 5 } }, createdAt: at },
    ]),
    null,
  )
  const long = aiReadOf([
    { decision: { seen: { dossier: 'x'.repeat(50_000), journal: 'j' } }, createdAt: at },
  ])
  assert.equal(long?.dossier.length, 12_000)
})

void test('buildTalkRows: what the AI read rides on its own talk only', () => {
  const read = { dossier: 'D', journal: 'J', decidedBy: 'AI' as const, reason: null, atText: null }
  const rows = buildTalkRows([talk(), talk({ id: 5 })], new Map(), null, 8, new Map([[5, read]]))
  assert.equal(rows[0]?.aiRead, null)
  assert.deepEqual(rows[1]?.aiRead, read)
})
