/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inputsFromJson, type InputsJson } from './backfill-input.ts'
import { formatPlan, planBackfill, toBackfillDeals, type PlannedPlayer } from './backfill.ts'
import { EXPLANATION_MAX, bandOf, rankRoster } from './explain.ts'
import { proposeContract } from './proposal.ts'
import { seasonIndexOf } from './seasons.ts'

const json = JSON.parse(
  readFileSync(new URL('./fixtures/live-inputs-2026-11-29.json', import.meta.url), 'utf8'),
) as InputsJson
const inputs = inputsFromJson(json)
const plan = planBackfill({ ...inputs, now: new Date('2026-11-29T18:00:00Z') })
const by = (key: string): PlannedPlayer => {
  const p = plan.players.find((x) => x.entry.key === key)
  assert.ok(p !== undefined, key)
  return p
}
const last = (key: string): string => by(key).explanations.at(-1)!

void test('every deal of every player has an explanation, in one text of at most 4000 characters', () => {
  for (const p of plan.players) {
    assert.equal(p.explanations.length, p.chain.length, p.entry.name)
    for (const text of p.explanations) {
      assert.ok(
        text.length > 100 && text.length <= EXPLANATION_MAX,
        `${p.entry.name} ${String(text.length)}`,
      )
      assert.ok(text.startsWith(`${p.entry.name}: `))
    }
  }
  const rows = toBackfillDeals(plan, {
    seasons: inputs.calendar.seasons.map((s, i) => ({ ...s, id: 100 + i })),
  })
  assert.ok(rows.every((r) => r.explanation !== null && r.explanation.length <= EXPLANATION_MAX))
  // The long chain (Z Wang, 17 deals) still fits.
  assert.ok(by('zwang').chain.length > 12)
})

void test('Erb: the numbers the rule used, his position group, rank, value, band, cap and term', () => {
  const p = by('erb')
  const f = p.final.facts
  const text = last('erb')
  // The stat history, title by title (games and points from the fixture).
  assert.match(text, /NHL 22: 284 games, 705 points \(2\.48 per game\)/)
  assert.match(text, /NHL 26: 581 games, 881 points \(1\.52 per game\)/)
  assert.match(text, new RegExp(`Weighted, that is ${(f.ppg ?? 0).toFixed(2)} points per game`))
  assert.match(text, /each title back counts 0\.8/)
  // The position group and the scale it was judged on.
  assert.match(text, /main position is defenceman/)
  assert.match(text, /0\.80 points per game scores 0 and 2\.10 scores 1/)
  assert.match(text, new RegExp(`scores ${f.quality.toFixed(2)}`))
  // Rank inside the group and overall.
  assert.match(text, /ranks 2 of 2 defencemen/)
  assert.match(text, /Among all \d+ on the roster he ranks \d+/)
  // Value, band, cap hit and term.
  assert.match(
    text,
    new RegExp(`quality x sample weight = ${f.quality.toFixed(2)} x ${f.sample.toFixed(2)}`),
  )
  assert.match(text, new RegExp(`His value is ${f.value.toFixed(2)} out of 1`))
  assert.match(text, /top tier band/)
  assert.match(text, /\$11M after rounding to \$25K/)
  assert.match(text, /rounded to 6 seasons/)
  assert.match(text, /one-way deal/)
  // The chain of earlier deals.
  assert.match(text, /Earlier deals \(5 deals\)/)
  assert.match(text, /1\. Entry-level \$950K, 3 seasons, Season 1, NHL 22 to Season 3, NHL 22/)
  assert.match(text, /Each one ended when its term ran out/)
  assert.match(text, /This is his running deal/)
  // An earlier deal says how it ended and which history it used.
  const early = by('erb').explanations[1]!
  assert.match(early, /deal 2 of 6/)
  assert.match(early, /The history before his signing title/)
  assert.match(early, /How it ended\. It ran its 5 seasons/)
  assert.doesNotMatch(early, /Earlier deals/)
})

void test('entry-level deal: 3 seasons, two-way, $850K-$1M, sized on the first title; a rookie has value 0', () => {
  const first = by('silky').explanations[0]!
  assert.match(
    first,
    /Entry-level deal\. Every player starts on one: 3 seasons, two-way, \$850K to \$1M/,
  )
  assert.match(first, /His first title only/)
  assert.match(first, /\$850K plus \$25K for each sixth of the value/)
  assert.match(first, /It cannot pass \$1M/)
  const rookie = last('utiz23')
  assert.match(rookie, /He has no known game in any title, so his value is 0/)
  assert.match(rookie, /league minimum, \$850K/)
})

void test("Beev's final-season entry-level deal: 12 seasons, the one deal past 7, ends with the current season", () => {
  const text = last('beev')
  assert.match(
    text,
    /Entry-level, \$850K, 12 seasons, from Season 1, NHL 25 to the end of Season 2, NHL 27/,
  )
  assert.match(text, /final-year entry-level deal/)
  assert.match(text, /That is 12 seasons, longer than the normal 3/)
  assert.match(text, /one deal allowed to run past 7 seasons/)
  assert.match(text, /This is his last season on it/)
  assert.match(text, /NHL 25: 35 games, 54 points/)
  // An entry-level deal is not ranked against the roster.
  assert.doesNotMatch(text, /On this roster he ranks/)
})

void test('AI skater: no stats, why the league-minimum two-way call-up deal, jersey and position notes', () => {
  const petrov = last('petrov')
  assert.match(petrov, /AI skater: a computer player from the bench, not a teammate/)
  assert.match(petrov, /Oregon Outlaws call-up/)
  assert.match(petrov, /No stats\. An AI skater has no games, points or ratings/)
  assert.match(petrov, /league minimum, \$850K/)
  assert.match(petrov, /two-way deal/)
  assert.match(petrov, /One season, Season 2, NHL 27/)
  // The jersey rule: Petrov's #7 is a member's number, so he shows #8.
  assert.match(petrov, /wears #7, but a club member has that number/)
  assert.match(petrov, /he shows #8/)
  assert.doesNotMatch(last('jennings'), /Jersey\./)
  // Positions the GM gave.
  assert.match(last('nagy'), /position RD/)
  assert.match(last('gill'), /position RW/)
  assert.match(last('nagy'), /away bench set/)
})

void test('AI goalie: the $2M-$3M band is named with its own curve; a human goalie is not capped', () => {
  const text = last('lehmann')
  assert.match(text, /AI goalies are not teammates, so their deals stay in a \$2M to \$3M band/)
  assert.match(text, /\$2M \+ \$1M x 0\.86\^2\.2/)
  assert.match(text, /= \$2\.7M/)
  assert.match(text, /Special rule\. AI goalie/)
  assert.match(text, /Goalie score/)
  assert.match(text, /NHL 26: 86 games, 55 wins, 78\.39% saves/)
  assert.match(text, /ranks 1 of 3 goalies/)
  assert.doesNotMatch(last('benson'), /AI goalies are not teammates/)
})

void test('expired player: says it is the last deal and why it ends where it does', () => {
  const text = last('adolph')
  assert.match(text, /This was his last deal/)
  assert.match(text, /free agent now/)
  assert.match(text, /archive has no dates inside a title/)
  assert.match(text, /The deal had to end with his last known season, so it is 2 seasons/)
  assert.match(text, /It ends with Season 5, NHL 22/)
  assert.match(text, /sample weight is 0\.41/)
  assert.doesNotMatch(text, /This is his running deal/)
})

void test('bands and ranks', () => {
  assert.equal(bandOf(850_000).name, 'league minimum')
  assert.equal(bandOf(1_500_000).name, 'depth')
  assert.equal(bandOf(5_000_000).name, 'solid regular')
  assert.equal(bandOf(11_000_000).name, 'top tier')
  const ranks = rankRoster([
    {
      key: 'a',
      name: 'A',
      role: 'skater',
      group: 'F',
      value: 0.9,
      weighted: 500,
      hasHistory: true,
    },
    {
      key: 'b',
      name: 'B',
      role: 'skater',
      group: 'D',
      value: 0.7,
      weighted: 500,
      hasHistory: true,
    },
    {
      key: 'c',
      name: 'C',
      role: 'skater',
      group: 'F',
      value: 0.5,
      weighted: 500,
      hasHistory: true,
    },
    { key: 'd', name: 'D', role: 'skater', group: 'F', value: 0.1, weighted: 5, hasHistory: false },
  ])
  assert.deepEqual(ranks.get('c'), {
    rank: 2,
    of: 2,
    label: 'forwards',
    overall: { rank: 3, of: 3 },
  })
  assert.deepEqual(ranks.get('b'), {
    rank: 1,
    of: 1,
    label: 'defencemen',
    overall: { rank: 2, of: 3 },
  })
  assert.equal(ranks.has('d'), false)
})

void test('the CLI table prints the explanation only with the flag', () => {
  assert.doesNotMatch(formatPlan(plan, inputs.calendar), /What was used/)
  assert.match(formatPlan(plan, inputs.calendar, { explain: true }), /What was used/)
})

void test("a proposal ('Propose again') carries an explanation built from the numbers it used", () => {
  const lines = inputs.histories.get(1)!
  const clock = { calendar: inputs.calendar, currentIndex: seasonIndexOf(inputs.calendar, 27, 2)! }
  const p = proposeContract(
    { playerId: 1, lines, preferredPosition: 'leftDefenseMen', name: 'Erb' },
    clock,
  )
  assert.match(p.explanation, /^Erb: the site's proposal for a new deal\./)
  assert.match(p.explanation, /main position is defenceman/)
  assert.match(p.explanation, /Weighted, that is 1\.82 points per game/)
  assert.doesNotMatch(p.explanation, /This is his running deal|Earlier deals/)
  // The short why stays short (the table allows 600 characters).
  assert.ok(p.why.length <= 600)
  // A player with no known game: an entry-level proposal, still explained.
  const rookie = proposeContract({ playerId: 28, lines: [], name: 'Utiz23' }, clock)
  assert.equal(rookie.contractType, 'entry-level')
  assert.match(rookie.explanation, /no known game in any title/)
  // Without a clock the explanation is empty (the callers that need it pass the clock).
  assert.equal(proposeContract({ playerId: 28, lines: [] }).explanation, '')
})

void test('private: no public page, component or view reads the explanation (admin page only)', () => {
  const root = new URL('../../', import.meta.url)
  for (const f of [
    'components/contracts/contracts-board.tsx',
    'components/contracts/contract-band.tsx',
    'app/contracts/page.tsx',
    'lib/contracts/view.ts',
    'components/cards/card-model.ts',
    'components/stats/stats-table/skater-metrics.ts',
  ]) {
    assert.doesNotMatch(readFileSync(new URL(f, root), 'utf8'), /explanation/i, f)
  }
  assert.match(readFileSync(new URL('app/admin/contracts/page.tsx', root), 'utf8'), /Why this deal/)
})
