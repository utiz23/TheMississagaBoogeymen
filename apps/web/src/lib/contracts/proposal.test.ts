import test from 'node:test'
import assert from 'node:assert/strict'
import {
  proposeAll,
  proposeContract,
  prospectCap,
  salaryForRank,
  veteranYears,
  type ProposalInput,
} from './proposal.ts'

const m = (
  playerId: number,
  totalGames: number,
  titleGames: number,
  avgScore: number | null,
  role: 'skater' | 'goalie' = 'skater',
): ProposalInput => ({ playerId, totalGames, titleGames, avgScore, role })

// Six current members, NHL 27. Ranks by average score: 1=10, 2=20 ... see the table below.
const MEMBERS: ProposalInput[] = [
  m(1, 129, 61, 9.8), // rank 2
  m(2, 210, 80, 12.4), // rank 1
  m(3, 95, 40, 7.1), // rank 4
  m(4, 60, 36, 6.2), // rank 5
  m(5, 44, 12, 4.9), // rank 6
  m(6, 120, 50, 8.3), // rank 3
  m(7, 22, 22, 7.7), // prospect
  m(8, 9, 9, 3.1), // prospect, entry-level
  m(9, 150, 0, null), // veteran, no game this title
]

void test('prospect: under 40 club games gets a $775K to $950K deal', () => {
  const entry = proposeContract(m(8, 9, 9, 3.1), MEMBERS, 'NHL 27')
  assert.equal(entry.contractType, 'entry-level')
  assert.equal(entry.lengthYears, 2)
  assert.equal(entry.capHit, 800_000)
  const two = proposeContract(m(7, 22, 22, 7.7), MEMBERS, 'NHL 27')
  assert.equal(two.contractType, 'two-way')
  assert.equal(two.lengthYears, 1)
  assert.equal(two.capHit, 875_000)
  assert.equal(prospectCap(0), 775_000)
  assert.equal(prospectCap(39), 950_000)
  for (let g = 0; g < 40; g += 1) {
    const cap = prospectCap(g)
    assert.ok(cap >= 775_000 && cap <= 950_000 && cap % 25_000 === 0)
  }
})

void test('veteran: one-way, salary by rank among members who played this title', () => {
  const p = proposeAll(MEMBERS, 'NHL 27')
  // 8 members have title games (9 has none): ranks 1..8 are not 1..6, so read the real order.
  const ranked = MEMBERS.filter((x) => x.titleGames > 0 && x.avgScore !== null).sort(
    (a, b) => (b.avgScore ?? 0) - (a.avgScore ?? 0),
  )
  // Prospects who played this title are ranked too (members 7 and 8), so 8 are ranked here.
  assert.equal(ranked.length, 8)
  assert.equal(p.get(ranked[0]!.playerId)?.capHit, 10_000_000)
  for (const [i, x] of ranked.entries()) {
    const got = p.get(x.playerId)!
    if (x.totalGames < 40) {
      assert.equal(got.rank, null) // a prospect has a fixed deal, no rank
      continue
    }
    assert.equal(got.rank, i + 1)
    assert.equal(got.ranked, ranked.length)
    assert.equal(got.capHit, salaryForRank(i + 1, ranked.length))
    // Every veteran salary is in $25K steps between $1M and $10M.
    assert.equal(got.contractType, 'one-way')
    assert.ok(got.capHit >= 1_000_000 && got.capHit <= 10_000_000 && got.capHit % 25_000 === 0)
  }
})

void test('salary table for 6 ranked members', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map((r) => salaryForRank(r, 6)),
    [10_000_000, 8_200_000, 6_400_000, 4_600_000, 2_800_000, 1_000_000],
  )
  assert.equal(salaryForRank(1, 1), 5_500_000)
})

void test('years: longer for more games, 1 to 5', () => {
  assert.equal(veteranYears(40), 1)
  assert.equal(veteranYears(79), 1)
  assert.equal(veteranYears(80), 2)
  assert.equal(veteranYears(129), 3)
  assert.equal(veteranYears(200), 5)
  assert.equal(veteranYears(900), 5)
})

void test('a veteran with no game this title has no rank: the lowest band', () => {
  const p = proposeContract(m(9, 150, 0, null), MEMBERS, 'NHL 27')
  assert.equal(p.rank, null)
  assert.equal(p.capHit, 1_000_000)
  assert.equal(p.lengthYears, 3)
  assert.match(p.why, /No games in NHL 27 yet/)
  assert.match(p.why, /150 club games in all titles/)
  assert.match(p.why, /3 years/)
})

void test('the "why" text names exactly the numbers the rule used (veteran)', () => {
  const six = MEMBERS.filter((x) => x.playerId <= 6)
  const p = proposeContract(six[0]!, six, 'NHL 27')
  assert.equal(p.rank, 2)
  assert.equal(p.ranked, 6)
  assert.equal(p.capHit, 8_200_000)
  assert.equal(p.lengthYears, 3)
  const why = p.why
  assert.equal(Number(/Rank (\d+) of/.exec(why)?.[1]), p.rank)
  assert.equal(Number(/of (\d+) by average/.exec(why)?.[1]), p.ranked)
  assert.match(why, /in NHL 27 \(skater, 9\.8 per game over 61 club games\)/)
  assert.match(why, /so \$8\.2M;/)
  assert.match(why, /129 club games in all titles \(40 or more, so one-way\), so 3 years\./)
})

void test('the "why" text names exactly the numbers the rule used (prospect)', () => {
  const p = proposeContract(m(7, 22, 22, 7.7), MEMBERS, 'NHL 27')
  assert.match(p.why, /^22 club games in all titles, under 40, so 2-way deal for 1 year;/)
  assert.match(p.why, /\$775K plus \$25K for each 5 games \(4 steps\) = \$875K\.$/)
  assert.equal(p.capHit, 775_000 + 4 * 25_000)
  const e = proposeContract(m(8, 1, 1, 2), MEMBERS, 'NHL 27')
  assert.match(e.why, /^1 club game in all titles, under 40, so entry-level for 2 years;/)
  assert.match(e.why, /\(0 steps\) = \$775K\.$/)
})

void test('a goalie is named as a goalie; ties break by games, then id', () => {
  const g = m(20, 100, 30, 8, 'goalie')
  const twin = m(21, 100, 25, 8)
  const p = proposeAll([g, twin], 'NHL 27')
  assert.equal(p.get(20)?.rank, 1)
  assert.equal(p.get(21)?.rank, 2)
  assert.match(p.get(20)?.why ?? '', /\(goalie, 8\.0 per game over 30 club games\)/)
})

void test('the rule is deterministic: same input, same proposal', () => {
  assert.deepEqual(proposeAll(MEMBERS, 'NHL 27'), proposeAll([...MEMBERS].reverse(), 'NHL 27'))
})
