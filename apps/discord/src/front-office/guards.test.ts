import test from 'node:test'
import assert from 'node:assert/strict'
import { FO_STATES, type FoSettings, type NegotiationRow } from '@eanhl/db/front-office'
import {
  MESSAGE_STATES,
  createRateLimiter,
  createTurnLock,
  guardMessage,
  guardPress,
  ignoredLine,
} from './guards.ts'

const NOW = new Date('2026-12-04T18:00:00.000Z')
const ON: FoSettings = {
  talksOn: true,
  goalsOn: false,
  deadlineOn: false,
  talkCapUsd: 1.25,
  monthCapUsd: 10,
  roundCap: 8,
}
const OFF: FoSettings = { ...ON, talksOn: false }

function talk(over: Partial<NegotiationRow> = {}): NegotiationRow {
  return {
    id: 7,
    playerId: 42,
    clubSeasonId: 3,
    origin: 'talks',
    state: 'open',
    mode: 'self',
    baseContractId: 100,
    snapshot: {
      fair: { contractType: 'two-way', capHit: 2_000_000, seasons: 2, value: 1 },
      ruleVersion: 'v',
      inputs: null,
      at: NOW.toISOString(),
    },
    patience: 3,
    roundsUsed: 0,
    threadId: 'T-1',
    openedAt: NOW.toISOString(),
    lastPlayerAt: null,
    sheetVersion: 0,
    sheet: null,
    sheetHash: null,
    acceptedAt: null,
    acceptedBy: null,
    executedContractId: null,
    executedAt: null,
    announcedAt: null,
    endedReason: null,
    ...over,
  }
}

const own = { threadId: 'T-1', senderPlayerId: 42 }

void test('the player\'s own message in an open, offered or idle talk is "ok" (an idle talk resumes)', () => {
  assert.equal(guardMessage(own, talk({ state: 'open' }), ON, NOW), 'ok')
  assert.equal(guardMessage(own, talk({ state: 'offered' }), ON, NOW), 'ok')
  assert.equal(guardMessage(own, talk({ state: 'idle' }), ON, NOW), 'ok')
  // a teammate's message in an idle talk is still ignored
  assert.equal(
    guardMessage({ ...own, senderPlayerId: 43 }, talk({ state: 'idle' }), ON, NOW),
    'not_the_player',
  )
})

void test('not a talk: no row, a row of another thread, a row with no thread', () => {
  assert.equal(guardMessage(own, null, ON, NOW), 'not_a_talk')
  assert.equal(guardMessage(own, talk({ threadId: 'T-2' }), ON, NOW), 'not_a_talk')
  assert.equal(guardMessage(own, talk({ threadId: null }), ON, NOW), 'not_a_talk')
})

void test('not the player: a teammate, a guest, a bot (no player id)', () => {
  assert.equal(
    guardMessage({ threadId: 'T-1', senderPlayerId: 43 }, talk(), ON, NOW),
    'not_the_player',
  )
  assert.equal(
    guardMessage({ threadId: 'T-1', senderPlayerId: null }, talk(), ON, NOW),
    'not_the_player',
  )
})

void test('a teammate is ignored even when the talk is frozen or the switch is off', () => {
  const mate = { threadId: 'T-1', senderPlayerId: 43 }
  assert.equal(guardMessage(mate, talk({ state: 'frozen' }), ON, NOW), 'not_the_player')
  assert.equal(guardMessage(mate, talk(), OFF, NOW), 'not_the_player')
})

void test('frozen, switch off, wrong state', () => {
  assert.equal(guardMessage(own, talk({ state: 'frozen' }), ON, NOW), 'frozen')
  assert.equal(guardMessage(own, talk(), OFF, NOW), 'switch_off')
  for (const s of FO_STATES) {
    if (MESSAGE_STATES.includes(s) || s === 'frozen') continue
    assert.equal(guardMessage(own, talk({ state: s }), ON, NOW), 'wrong_state', s)
  }
})

void test('every reason of the table is reachable, and "ok" is reached only by the player in open or offered', () => {
  const reasons = new Set<string>()
  reasons.add(guardMessage(own, null, ON, NOW))
  reasons.add(guardMessage({ threadId: 'T-1', senderPlayerId: 1 }, talk(), ON, NOW))
  reasons.add(guardMessage(own, talk({ state: 'frozen' }), ON, NOW))
  reasons.add(guardMessage(own, talk(), OFF, NOW))
  reasons.add(guardMessage(own, talk({ state: 'ended' }), ON, NOW))
  const rate = createRateLimiter(1)
  reasons.add(guardMessage(own, talk(), ON, NOW, rate))
  reasons.add(guardMessage(own, talk(), ON, NOW, rate))
  assert.deepEqual(
    [...reasons].sort(),
    ['frozen', 'not_a_talk', 'not_the_player', 'ok', 'rate', 'switch_off', 'wrong_state'].sort(),
  )
})

void test('rate: 6 a minute, per talk; the window slides; ignored messages use none of it', () => {
  const rate = createRateLimiter()
  const t = (s: number) => new Date(NOW.getTime() + s * 1000)
  for (let i = 0; i < 6; i++) assert.equal(guardMessage(own, talk(), ON, t(i), rate), 'ok')
  assert.equal(guardMessage(own, talk(), ON, t(10), rate), 'rate')
  // A rate-dropped message does not extend the window; a minute after the first hit there is room.
  assert.equal(guardMessage(own, talk(), ON, t(61), rate), 'ok')
  // Another talk has its own window.
  assert.equal(guardMessage(own, talk({ id: 8 }), ON, t(10), rate), 'ok')
  // A message the guard refuses earlier does not count.
  const r2 = createRateLimiter(1)
  assert.equal(guardMessage(own, talk(), OFF, t(0), r2), 'switch_off')
  assert.equal(guardMessage(own, talk(), ON, t(1), r2), 'ok')
})

void test('guardPress: only the player, only an offered talk, switches on, not frozen', () => {
  const offered = talk({ state: 'offered' })
  assert.equal(guardPress({ senderPlayerId: 42 }, offered, ON), 'ok')
  assert.equal(guardPress({ senderPlayerId: 42 }, null, ON), 'not_a_talk')
  assert.equal(guardPress({ senderPlayerId: 43 }, offered, ON), 'not_the_player')
  assert.equal(guardPress({ senderPlayerId: null }, offered, ON), 'not_the_player')
  assert.equal(guardPress({ senderPlayerId: 42 }, talk({ state: 'frozen' }), ON), 'frozen')
  assert.equal(guardPress({ senderPlayerId: 42 }, offered, OFF), 'switch_off')
  for (const s of FO_STATES) {
    if (s === 'offered' || s === 'frozen') continue
    assert.equal(guardPress({ senderPlayerId: 42 }, talk({ state: s }), ON), 'wrong_state', s)
  }
})

void test('the log line of an ignored message has the thread and the reason, nothing else', () => {
  assert.equal(
    ignoredLine('T-1', 'not_the_player'),
    '[frontoffice] ignored message: thread T-1: not_the_player',
  )
})

void test('one turn at a time per talk: a second turn is dropped; the lock is freed after an error', async () => {
  const lock = createTurnLock()
  let release: () => void = () => undefined
  const first = lock.run(7, () => new Promise<string>((r) => (release = () => r('done'))))
  assert.deepEqual(await lock.run(7, async () => 'second'), { ran: false })
  assert.deepEqual(await lock.run(8, async () => 'other talk'), { ran: true, value: 'other talk' })
  release()
  assert.deepEqual(await first, { ran: true, value: 'done' })
  await assert.rejects(
    lock.run(7, async () => {
      throw new Error('boom')
    }),
  )
  assert.deepEqual(await lock.run(7, async () => 'again'), { ran: true, value: 'again' })
})
