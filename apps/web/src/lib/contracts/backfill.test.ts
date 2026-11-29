/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { PlannedPlayer } from './backfill.ts'
import { formatPlan, planBackfill, toBackfillDeals } from './backfill.ts'
import { inputsFromJson, type InputsJson } from './backfill-input.ts'
import { dealEnd } from './chain.ts'
import { CONTRACT_ROSTER, EXPECTED_EXPIRED, EXPECTED_RUNNING } from './roster.ts'
import { seasonAt } from './seasons.ts'
import { CAP_LIMIT } from './size.ts'

/**
 * The backfill over the live stat history read on 2026-11-29 (read-only query, only the 18
 * roster players' lines). No database. Run the same plan with the CLI:
 *   node apps/web/scripts/contracts-backfill.ts --from-json apps/web/src/lib/contracts/fixtures/live-inputs-2026-11-29.json --now 2026-11-29T18:00:00Z
 */
const json = JSON.parse(
  readFileSync(new URL('./fixtures/live-inputs-2026-11-29.json', import.meta.url), 'utf8'),
) as InputsJson
const inputs = inputsFromJson(json)
const NOW = new Date('2026-11-29T18:00:00Z')
const plan = planBackfill({ ...inputs, now: NOW })
const by = (key: string): PlannedPlayer => {
  const p = plan.players.find((x) => x.entry.key === key)
  assert.ok(p !== undefined, key)
  return p
}

void test('27 deals: 23 running and 4 expired, for exactly the listed players', () => {
  assert.equal(plan.players.length, 27)
  assert.equal(plan.running, EXPECTED_RUNNING)
  assert.equal(plan.expired, EXPECTED_EXPIRED)
  assert.deepEqual(
    plan.players
      .filter((p) => !p.running)
      .map((p) => p.entry.name)
      .sort(),
    ['AwesomeLion', 'BoshBandrews', 'MJW501', 'adolph151'],
  )
  assert.deepEqual(plan.problems, [])
  assert.equal(CONTRACT_ROSTER.filter((e) => e.kind === 'ai-skater').length, 10)
  assert.equal(CONTRACT_ROSTER.filter((e) => e.kind === 'ai-goalie').length, 2)
  assert.equal(CONTRACT_ROSTER.filter((e) => e.kind === 'real' && !e.expired).length, 11)
})

void test('the calendar puts "now" in Season 2, NHL 27', () => {
  assert.equal(seasonAt(inputs.calendar, plan.currentIndex)?.label, 'Season 2, NHL 27')
})

void test('every cap hit is $850K to $20.8M, entry-level deals up to $1M, terms 1 to 7, payroll under the cap', () => {
  for (const p of plan.players) {
    for (const d of p.chain) {
      assert.ok(
        d.capHit >= 850_000 && d.capHit <= 20_800_000,
        `${p.entry.name} ${String(d.capHit)}`,
      )
      if (d.contractType === 'entry-level') assert.ok(d.capHit <= 1_000_000)
      if (!(p.entry.elcThroughCurrent === true && d.contractType === 'entry-level')) {
        assert.ok(d.seasons >= 1 && d.seasons <= 7, `${p.entry.name} term ${String(d.seasons)}`)
      }
    }
  }
  assert.ok(plan.payroll <= CAP_LIMIT, `payroll ${String(plan.payroll)}`)
  assert.equal(
    plan.payroll,
    plan.players.filter((p) => p.running).reduce((s, p) => s + p.final.capHit, 0),
  )
})

void test("Beev's running deal is an entry-level deal in its final season", () => {
  const beev = by('beev')
  assert.equal(beev.chain.length, 1)
  assert.equal(beev.final.contractType, 'entry-level')
  assert.equal(beev.left, 1)
  assert.equal(seasonAt(inputs.calendar, beev.final.signedIndex)?.label, 'Season 1, NHL 25')
  assert.equal(dealEnd(beev.final), plan.currentIndex)
})

void test('the running deal covers now; the expired deal ended before now; chains have no gaps', () => {
  for (const p of plan.players) {
    const end = dealEnd(p.final)
    if (p.entry.expired) assert.ok(end < plan.currentIndex, p.entry.name)
    else
      assert.ok(p.final.signedIndex <= plan.currentIndex && end >= plan.currentIndex, p.entry.name)
    for (let i = 1; i < p.chain.length; i++) {
      assert.equal(p.chain[i]!.signedIndex, dealEnd(p.chain[i - 1]!) + 1, p.entry.name)
    }
  }
})

void test('history starts in the first title with games (Season 1) and the club size order is sane', () => {
  assert.equal(
    seasonAt(inputs.calendar, by('silky').chain[0]!.signedIndex)?.label,
    'Season 1, NHL 22',
  )
  assert.equal(
    seasonAt(inputs.calendar, by('scoot').chain[0]!.signedIndex)?.label,
    'Season 1, NHL 26',
  )
  assert.equal(
    seasonAt(inputs.calendar, by('daquarius').chain[0]!.signedIndex)?.label,
    'Season 1, NHL 24',
  )
  // The club's best is in Matthews/Makar territory, a goalie with 66% saves is depth.
  const top = Math.max(
    ...plan.players.filter((p) => p.entry.kind === 'real').map((p) => p.final.capHit),
  )
  assert.ok(top >= 11_000_000 && top <= 20_800_000, String(top))
  assert.ok(by('benson').final.capHit <= 2_000_000)
  // A player with no known game is a rookie on an entry-level deal from now.
  assert.equal(by('utiz23').final.contractType, 'entry-level')
  assert.equal(by('utiz23').chain[0]!.signedIndex, plan.currentIndex)
})

void test('AI skaters: league-minimum two-way deals, Oregon Outlaws call-up, no player row', () => {
  const ai = plan.players.filter((p) => p.entry.kind === 'ai-skater')
  assert.equal(ai.length, 10)
  for (const p of ai) {
    assert.equal(p.final.capHit, 850_000)
    assert.equal(p.final.contractType, 'two-way')
    assert.equal(p.final.seasons, 1)
    assert.match(p.final.why, /Oregon Outlaws call-up/)
  }
  const deals = toBackfillDeals(plan, {
    seasons: inputs.calendar.seasons.map((s, i) => ({ ...s, id: 100 + i })),
  })
  const gill = deals.find((d) => d.aiName === 'Gill')
  assert.equal(gill?.playerId, null)
  assert.equal(gill?.isAi, true)
  assert.equal(gill?.aiPosition, 'RW')
  assert.equal(gill?.aiJersey, null)
  assert.equal(gill?.aiSide, null)
  assert.equal(deals.find((d) => d.aiName === 'Jackson')?.aiPosition, 'LD')
  assert.equal(deals.find((d) => d.aiName === 'Nagy')?.aiPosition, 'RD')
  assert.equal(deals.find((d) => d.aiName === 'Nagy')?.aiSide, 'away')
  // Jimmy Cap has a player row: the deal belongs to the player and is marked AI.
  const cap = deals.find((d) => d.playerId === 231)
  assert.equal(cap?.aiName, null)
  assert.equal(cap?.isAi, true)
  // AI goalies are sized on their own goalie stats.
  assert.ok(by('lehmann').final.capHit > 850_000)
  assert.equal(by('lehmann').final.facts.role, 'goalie')
})

void test('members have priority on jersey numbers: Petrov 7 -> 8 (Erb), Wilson 96 -> 97 (Stick Menace)', () => {
  assert.equal(by('petrov').aiJersey, 8)
  assert.equal(by('petrov').jerseyMovedFrom, 7)
  assert.equal(by('wilson').aiJersey, 97)
  assert.equal(by('wilson').jerseyMovedFrom, 96)
  const member = new Set([...inputs.memberJerseys.values()].filter((n): n is number => n !== null))
  for (const p of plan.players.filter((x) => x.entry.kind === 'ai-skater')) {
    if (p.aiJersey !== null)
      assert.ok(!member.has(p.aiJersey), `${p.entry.name} shows a member's number`)
  }
  const out = formatPlan(plan, inputs.calendar)
  assert.match(out, /Petrov \[AI\].*jersey 8 \(moved from 7/)
})

void test('rows to write: the last deal of each player is a proposal, earlier deals are history', () => {
  const cal = { seasons: inputs.calendar.seasons.map((s, i) => ({ ...s, id: 100 + i })) }
  const deals = toBackfillDeals(plan, cal)
  assert.equal(
    deals.length,
    plan.players.reduce((s, p) => s + p.chain.length, 0),
  )
  assert.equal(deals.filter((d) => d.status === 'proposed').length, 27)
  // Nothing is approved by the backfill: no public deal until the GM clicks.
  assert.ok(deals.every((d) => d.status === 'proposed' || d.status === 'replaced'))
  for (const d of deals.filter((x) => x.status === 'replaced')) {
    assert.notEqual(d.approvedAt, null)
    assert.notEqual(d.replacedAt, null)
  }
  // Without table ids (before 0089) it refuses.
  assert.throws(() => toBackfillDeals(plan, inputs.calendar), /apply 0089 first/)
})

void test('position-aware: Erb (a defenceman, 1,811 games, 3,545 points) is in the top tier with Silky, Stick Menace and Joey', () => {
  const erb = by('erb')
  assert.equal(erb.group, 'D')
  assert.equal(by('joey').group, 'D')
  assert.equal(by('silky').group, 'F')
  // Z Wang switched from centre to defence but played more games at centre.
  assert.equal(by('zwang').group, 'F')
  assert.ok(
    erb.final.capHit >= 11_000_000 && erb.final.capHit <= 14_500_000,
    String(erb.final.capHit),
  )
  for (const k of ['silky', 'stick', 'joey']) {
    assert.ok(by(k).final.capHit >= 11_000_000 && by(k).final.capHit <= 14_500_000, k)
  }
  assert.match(erb.final.why, /judged as a defenceman/)
})

void test('AI goalies (Lehmann, Wagner) are capped at $2M-$3M; Benson, a human goalie, is not capped by that band', () => {
  for (const k of ['lehmann', 'wagner']) {
    const p = by(k)
    assert.equal(p.final.facts.role, 'goalie')
    assert.ok(
      p.final.capHit >= 2_000_000 && p.final.capHit <= 3_000_000,
      `${k} ${String(p.final.capHit)}`,
    )
    for (const d of p.chain.filter((x) => x.contractType !== 'entry-level')) {
      assert.ok(d.capHit >= 2_000_000 && d.capHit <= 3_000_000)
    }
  }
})
