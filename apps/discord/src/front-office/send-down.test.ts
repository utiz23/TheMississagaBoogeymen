import test from 'node:test'
import assert from 'node:assert/strict'
import type { CountedGame } from '@eanhl/db/front-office'
import type { MemoryEventDraft } from '@eanhl/db/news'
import {
  CHANNEL,
  DAY,
  GM_USER,
  HOUR,
  T0,
  FakeGoalsStore,
  FakeOps,
  games,
  iso,
  player,
} from './goals-fixtures.ts'
import {
  SEND_DOWN_AUDIT_KIND,
  SEND_DOWN_COOLDOWN_DAYS,
  SEND_DOWN_LINE_COUNT,
  createSendDownStep,
  sendDownAllowedMentions,
  sendDownLine,
  sendDownPass,
  type SendDownDeps,
  type SendDownForm,
} from './send-down.ts'

/**
 * The send-down warning (task fo-send-down). Fakes only: no database, no Discord, no model call.
 * `formOf` here mirrors `coachFormOf` of the queries (last 10 games against the norm of all games,
 * -1 at 20% or more below, at least 6 games); the real one is pinned in the db package's tests.
 */

function formOf(list: readonly CountedGame[]): SendDownForm {
  const recentList = list.slice(-10)
  const goalie = list.filter((g) => g.position === 'G').length * 2 > list.length
  const pts = (l: readonly CountedGame[]): number => l.reduce((n, g) => n + g.goals + g.assists, 0)
  const norm = list.length > 0 ? pts(list) / list.length : null
  const recent = recentList.length > 0 ? pts(recentList) / recentList.length : null
  const below = norm !== null && recent !== null && norm > 0 && recent <= norm * 0.8 + 1e-9
  return {
    word: !goalie && list.length >= 6 && below ? -1 : 0,
    goalie,
    games: list.length,
    recentGames: recentList.length,
    recentPoints: pts(recentList),
    norm: goalie ? null : norm,
    recent: goalie ? null : recent,
  }
}

/** 20 games at 3 points, then 10 at 1 point (the last one `lastHoursAgo` before T0): a clear slump. */
function slump(lastHoursAgo = 2): CountedGame[] {
  const good = games(20, { goals: 2, assists: 1, lastDaysAgo: 12 })
  const bad = games(10, { goals: 1, assists: 0, lastDaysAgo: 1 })
  const last = bad.at(-1)
  if (last !== undefined) last.playedAt = iso(T0 - lastHoursAgo * HOUR)
  return [...good, ...bad]
}
/** 30 steady games at `pts` points; the last one two hours before T0. */
function steady(pts: number): CountedGame[] {
  const list = games(30, { goals: pts, assists: 0, lastDaysAgo: 1 })
  const last = list.at(-1)
  if (last !== undefined) last.playedAt = iso(T0 - 2 * HOUR)
  return list
}

interface Rig {
  fake: FakeGoalsStore
  fops: FakeOps
  audits: { at: string; kind: string; target: string; summary: string }[]
  memory: MemoryEventDraft[]
  logs: string[]
  failing: Set<string>
  order: string[]
  deps: SendDownDeps
}

function rig(mode: 'live' | 'trial' = 'live'): Rig {
  const fake = new FakeGoalsStore()
  const fops = new FakeOps()
  const audits: Rig['audits'] = []
  const memory: MemoryEventDraft[] = []
  const logs: string[] = []
  const failing = new Set<string>()
  const order: string[] = []
  const send = fops.ops.send.bind(fops.ops)
  fops.ops.send = async (bot, channelId, msg) => {
    order.push('send')
    return send(bot, channelId, msg)
  }
  const deps: SendDownDeps = {
    store: {
      getSettings: fake.store.getSettings,
      listApprovedContracts: fake.store.listApprovedContracts,
      getPlayer: fake.store.getPlayer,
      listCountedGames: fake.store.listCountedGames,
      listAuditSince: async (kind, sinceIso) => {
        if (failing.has('listAuditSince')) throw new Error('listAuditSince failed')
        return audits
          .filter((a) => a.kind === kind && a.at >= sinceIso)
          .map((a) => ({ at: a.at, target: a.target }))
      },
      audit: async (entry, now) => {
        if (failing.has('audit')) throw new Error('audit failed')
        order.push('audit')
        audits.push({ at: now.toISOString(), ...entry })
      },
      recordMemory: async (d) => {
        if (failing.has('recordMemory')) throw new Error('recordMemory failed')
        memory.push(d)
      },
    },
    ops: fops.ops,
    formOf,
    config: { channelId: CHANNEL, mode, gmUserId: GM_USER },
    log: (m) => logs.push(m),
  }
  return { fake, fops, audits, memory, logs, failing, order, deps }
}

const NOW = new Date(T0)

// ── the lines ────────────────────────────────────────────────────────────────

void test('every line names the player, his real numbers, the Oregon Outlaws and the way out; clean, no money', () => {
  const seen = new Set<string>()
  for (let v = 0; v < SEND_DOWN_LINE_COUNT; v++) {
    const line = sendDownLine({ name: 'Player A', recentPoints: 4, recentGames: 10, norm: 2.14 }, v)
    seen.add(line)
    assert.match(line, /Player A/)
    assert.match(line, /\b4 points\b/)
    assert.match(line, /\b10\b/)
    assert.match(line, /\b2\.1\b/)
    assert.match(line, /Oregon Outlaws/)
    assert.match(line, /your game/i) // what avoids it
    assert.doesNotMatch(line, /\$|cap hit|contract|salary/i)
    assert.doesNotMatch(line, /damn|hell|crap|ass\b|idiot|stupid|lazy|useless|soft\b/i)
    assert.doesNotMatch(line, /undefined|NaN|\{|\}/)
    assert.ok(line.length <= 400, 'one short post')
  }
  assert.ok(SEND_DOWN_LINE_COUNT >= 3 && SEND_DOWN_LINE_COUNT <= 4)
  assert.equal(seen.size, SEND_DOWN_LINE_COUNT)
  // one point is "1 point"; the variant wraps
  assert.match(
    sendDownLine({ name: 'P', recentPoints: 1, recentGames: 10, norm: 1 }, 0),
    /\b1 point\b/,
  )
  assert.equal(
    sendDownLine({ name: 'P', recentPoints: 1, recentGames: 10, norm: 1 }, SEND_DOWN_LINE_COUNT),
    sendDownLine({ name: 'P', recentPoints: 1, recentGames: 10, norm: 1 }, 0),
  )
})

void test('the mention replaces the name in every line; the rest of the line is word for word', () => {
  const f = { name: 'Player A', recentPoints: 4, recentGames: 10, norm: 2.14 }
  for (let v = 0; v < SEND_DOWN_LINE_COUNT; v++) {
    const plain = sendDownLine(f, v)
    const pinged = sendDownLine({ ...f, discordId: '123456789012345678' }, v)
    assert.equal(pinged, plain.replace('Player A', '<@123456789012345678>'))
    assert.equal(pinged.split('<@').length, 2) // exactly one mention
    // no linked id, or a malformed one: the plain name
    assert.equal(sendDownLine({ ...f, discordId: null }, v), plain)
    assert.equal(sendDownLine({ ...f, discordId: 'not-an-id' }, v), plain)
    assert.doesNotMatch(plain, /<@|@everyone|@here/)
  }
})

void test('allowed_mentions: exactly one user, never @everyone, a role or another user', () => {
  assert.deepEqual(sendDownAllowedMentions('123456789012345678'), {
    parse: [],
    users: ['123456789012345678'],
  })
  assert.deepEqual(sendDownAllowedMentions(null), { parse: [] })
  assert.deepEqual(sendDownAllowedMentions(undefined), { parse: [] })
  assert.deepEqual(sendDownAllowedMentions('<@1> @everyone'), { parse: [] })
})

// ── the pass ─────────────────────────────────────────────────────────────────

void test('a usually good player well under his own level: Bunk posts ONE public line; audit first, then the post, then memory', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, slump())
  r.fake.add(player(2), 4_000_000, steady(1))
  r.fake.add(player(3), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 1)
  const sent = r.fops.sent[0]
  assert.equal(sent?.bot, 'bunk')
  assert.equal(sent?.channelId, CHANNEL)
  // the ping: his linked Discord id stands where the name stood; only he may be pinged
  const id = String(player(1).discordId)
  assert.match(id, /^\d{17,20}$/)
  assert.ok((sent?.msg.content ?? '').includes(`<@${id}>`))
  assert.doesNotMatch(sent?.msg.content ?? '', /Player A/)
  assert.match(sent?.msg.content ?? '', /\b10 points\b/) // 10 games at 1 point
  assert.match(sent?.msg.content ?? '', /Oregon Outlaws/)
  assert.deepEqual(sent?.msg.allowed_mentions, { parse: [], users: [id] })
  assert.deepEqual(r.order, ['audit', 'send'])
  assert.equal(r.audits.length, 1)
  assert.equal(r.audits[0]?.kind, SEND_DOWN_AUDIT_KIND)
  assert.equal(r.audits[0]?.target, 'player:1')
  assert.equal(r.memory.length, 1)
  const m = r.memory[0]
  assert.equal(m?.kind, 'slump')
  assert.equal(m?.trust, 'fact')
  assert.deepEqual(m?.subjectPlayerIds, [1])
  assert.equal(m?.data['onNotice'], true)
  assert.match(m?.summary ?? '', /Oregon Outlaws/)
  assert.ok((m?.summary.length ?? 999) <= 240)

  // the next pass, and a pass the next night: nothing more for him (21 days)
  await sendDownPass(r.deps, new Date(T0 + 15 * 60_000))
  await sendDownPass(r.deps, new Date(T0 + DAY))
  assert.equal(r.fops.sent.length, 1)
})

void test('a player with no linked Discord id: the plain name, and nobody is pinged', async () => {
  const r = rig()
  r.fake.add(player(1, 'full', { discordId: null }), 4_000_000, slump())
  r.fake.add(player(2), 4_000_000, steady(1))
  r.fake.add(player(3), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 1)
  const sent = r.fops.sent[0]
  assert.match(sent?.msg.content ?? '', /Player A/)
  assert.doesNotMatch(sent?.msg.content ?? '', /<@/)
  assert.deepEqual(sent?.msg.allowed_mentions, { parse: [] })
})

void test('never for "Go easy" or "Leave me out"; never for a player who is not a member', async () => {
  for (const p of [player(1, 'easy'), player(1, 'out'), player(1, 'full', { isMember: false })]) {
    const r = rig()
    r.fake.add(p, 4_000_000, slump())
    r.fake.add(player(2), 4_000_000, steady(1))
    await sendDownPass(r.deps, NOW)
    assert.equal(r.fops.sent.length, 0)
    assert.equal(r.audits.length, 0)
  }
})

void test('not for a player at his own level, a player who is not usually good, a goalie, or a player who did not play in the last day', async () => {
  // at his level
  let r = rig()
  r.fake.add(player(1), 4_000_000, steady(3))
  r.fake.add(player(2), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)

  // slumping, but his norm is under the roster's middle: not "usually good"
  r = rig()
  r.fake.add(player(1), 4_000_000, slump()) // norm 2.33 a game
  r.fake.add(player(2), 4_000_000, steady(4))
  r.fake.add(player(3), 4_000_000, steady(5))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)

  // a goalie
  r = rig()
  r.fake.add(
    player(1),
    4_000_000,
    slump().map((g) => ({ ...g, position: 'G' as const, saves: 20, shotsAgainst: 22 })),
  )
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)

  // his last game was two days ago
  r = rig()
  r.fake.add(player(1), 4_000_000, slump(48))
  r.fake.add(player(2), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)
})

void test('one player a night: the deepest drop first; the second waits for another night', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, slump()) // 3.0 -> 1.0
  const deeper = slump().map((g, i) => (i >= 20 ? { ...g, goals: 0, assists: 0 } : g)) // 3.0 -> 0
  r.fake.add(player(2), 4_000_000, deeper)
  r.fake.add(player(3), 4_000_000, steady(1))
  r.fake.add(player(4), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 1)
  assert.ok((r.fops.sent[0]?.msg.content ?? '').includes(`<@${player(2).discordId}>`))
  assert.match(r.fops.sent[0]?.msg.content ?? '', /\b0 points\b/)
  // later the same night: nobody
  await sendDownPass(r.deps, new Date(T0 + HOUR))
  assert.equal(r.fops.sent.length, 1)
  // the next night (he played again): the other player
  const g1 = r.fake.gamesOf.get(1) ?? []
  g1.push({ ...(g1.at(-1) as CountedGame), playedAt: iso(T0 + DAY - HOUR) })
  await sendDownPass(r.deps, new Date(T0 + DAY))
  assert.equal(r.fops.sent.length, 2)
  assert.ok((r.fops.sent[1]?.msg.content ?? '').includes(`<@${player(1).discordId}>`))
})

void test('the 21-day rule reads the audit rows: day 20 no, day 21 yes', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, slump())
  r.fake.add(player(2), 4_000_000, steady(1))
  r.audits.push({
    at: iso(T0 - (SEND_DOWN_COOLDOWN_DAYS - 1) * DAY),
    kind: SEND_DOWN_AUDIT_KIND,
    target: 'player:1',
    summary: 's',
  })
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)
  r.audits[0] = {
    ...(r.audits[0] as Rig['audits'][number]),
    at: iso(T0 - SEND_DOWN_COOLDOWN_DAYS * DAY - HOUR),
  }
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 1)
})

void test('trial mode: only the GM’s own player', async () => {
  const r = rig('trial')
  r.fake.add(player(1), 4_000_000, slump())
  r.fake.add(player(2), 4_000_000, steady(1))
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)

  const t = rig('trial')
  t.fake.add(player(1, 'full', { discordId: GM_USER }), 4_000_000, slump())
  t.fake.add(player(2), 4_000_000, steady(1))
  await sendDownPass(t.deps, NOW)
  assert.equal(t.fops.sent.length, 1)
})

void test('goals_on OFF: nothing is read past the settings and nothing is posted', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, slump())
  r.fake.settings.goalsOn = false
  await sendDownPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)
  assert.deepEqual(r.fake.calls, ['getSettings'])
})

void test('fail closed: a failed read or a failed claim posts nothing; a failed post is not tried again; a failed memory write is only logged', async () => {
  for (const f of ['listAuditSince', 'audit']) {
    const r = rig()
    r.fake.add(player(1), 4_000_000, slump())
    r.fake.add(player(2), 4_000_000, steady(1))
    r.failing.add(f)
    await assert.doesNotReject(sendDownPass(r.deps, NOW))
    assert.equal(r.fops.sent.length, 0)
    assert.equal(r.logs.length, 1)
  }
  const g = rig()
  g.fake.add(player(1), 4_000_000, slump())
  g.fake.add(player(2), 4_000_000, steady(1))
  g.fake.failing.add('listCountedGames')
  await assert.doesNotReject(sendDownPass(g.deps, NOW))
  assert.equal(g.fops.sent.length + g.audits.length, 0)

  const p = rig()
  p.fake.add(player(1), 4_000_000, slump())
  p.fake.add(player(2), 4_000_000, steady(1))
  p.fops.failing.add('send')
  await assert.doesNotReject(sendDownPass(p.deps, NOW))
  assert.equal(p.audits.length, 1) // claimed
  assert.equal(p.memory.length, 0) // nothing was said, so nothing to remember
  p.fops.failing.clear()
  await sendDownPass(p.deps, new Date(T0 + 15 * 60_000))
  assert.equal(p.fops.sent.length, 0)

  const m = rig()
  m.fake.add(player(1), 4_000_000, slump())
  m.fake.add(player(2), 4_000_000, steady(1))
  m.failing.add('recordMemory')
  await assert.doesNotReject(sendDownPass(m.deps, NOW))
  assert.equal(m.fops.sent.length, 1)
  assert.equal(m.logs.filter((l) => l.includes('memory event')).length, 1)
  // no log line holds the player's name
  for (const l of [...m.logs, ...p.logs]) assert.doesNotMatch(l, /Player A|gt_player/)
})

void test('the step: needs goals_on, does nothing before Discord has started, one pass per interval', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, slump())
  r.fake.add(player(2), 4_000_000, steady(1))
  let at = T0
  let deps: SendDownDeps | null = null
  const step = createSendDownStep(
    () => deps,
    () => new Date(at),
    15 * 60_000,
  )
  assert.equal(step.needs, 'goalsOn')
  assert.equal(step.name, 'send_down')
  await step.run(r.fake.settings)
  assert.equal(r.fake.calls.length, 0)
  deps = r.deps
  await step.run(r.fake.settings)
  assert.equal(r.fops.sent.length, 1)
  const reads = r.fake.calls.length
  at = T0 + 60_000
  await step.run(r.fake.settings)
  assert.equal(r.fake.calls.length, reads) // throttled
  at = T0 + 16 * 60_000
  await step.run(r.fake.settings)
  assert.ok(r.fake.calls.length > reads)
})
