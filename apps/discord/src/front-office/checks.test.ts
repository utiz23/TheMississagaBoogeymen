import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FO_CHECK_CODES,
  FO_SENTENCE_STARTERS,
  formatUsd,
  formatUsdShort,
  lineProblems,
  problemMessages,
  textNumbers,
  type FoLineContext,
  type FoProblemCode,
} from './checks.ts'

const CTX: FoLineContext = {
  allowedNumbers: [4_000_000, 3, 4_250_000],
  allowedNames: ['Player A'],
  rosterNames: ['Player A', 'Player B', 'Stick Menace'],
  dealSigned: false,
}

const codes = (text: string, ctx: Partial<FoLineContext> = {}): FoProblemCode[] =>
  lineProblems(text, { ...CTX, ...ctx }).map((p) => p.code)

void test('a clean in-voice line with allowed numbers has no problem', () => {
  assert.deepEqual(codes('I want you here, Player A. At the right number: $4M for 3 seasons.'), [])
  assert.deepEqual(codes('Walk me through it. Sully is here for you.'), [])
  assert.deepEqual(
    codes('That works for me. Press Accept on the term sheet when you are ready.'),
    [],
  )
})

void test('empty and too long text', () => {
  assert.deepEqual(codes(''), ['empty'])
  assert.deepEqual(codes('   '), ['empty'])
  assert.ok(codes('word '.repeat(200)).includes('too_long'))
})

void test('sentence limit', () => {
  assert.deepEqual(codes('Fine. Good. Press Accept.'), [])
  assert.ok(codes('Fine. Good. Press Accept. Now.').includes('too_many_sentences'))
  assert.deepEqual(codes('Fine. Good. Press Accept. Now.', { maxSentences: 4 }), [])
  // a decimal point is not a sentence end
  assert.deepEqual(codes('Offer is $4.25M. Fine. Press Accept.'), [])
})

// ── numbers ────────────────────────────────────────────────────────────────

void test('a number that is not on the allowed list is a problem (a leaked ceiling)', () => {
  assert.ok(codes('My ceiling is $4.6M.').includes('money_not_allowed'))
  assert.ok(codes('I can do $4.5M for 3 seasons.').includes('money_not_allowed'))
  assert.ok(codes('I can do 5 seasons.').includes('number_not_allowed'))
})

void test('money is read in every common form and compared in whole dollars', () => {
  for (const ok of [
    '$4M',
    '$4,000,000',
    '4 million',
    '4M',
    '$4.0M',
    '4000K',
    '$4000000',
    '$4.25M',
  ]) {
    assert.deepEqual(codes(`Ray offers ${ok} a season.`), [], ok)
  }
  for (const bad of ['$4.1M', '$3,975,000', '$4.5 million', '4.3M', '$950K', '$20.8M']) {
    assert.ok(codes(`Ray offers ${bad} a season.`).includes('money_not_allowed'), bad)
  }
})

void test('number words count, one does not', () => {
  assert.deepEqual(codes('Three seasons, and one more thing.'), [])
  assert.ok(codes('Five seasons.').includes('number_not_allowed'))
  assert.ok(codes('That is twenty percent more.').includes('number_not_allowed'))
})

void test('digits inside an allowed name do not count', () => {
  const ctx = { allowedNames: ['joseph4577'], rosterNames: ['joseph4577'] }
  assert.deepEqual(codes('joseph4577, I hear you.', ctx), [])
})

void test('textNumbers reads the numbers of a text (labels, sheets) for the allowed list', () => {
  assert.deepEqual(
    [...textNumbers('Season 4, NHL 27 or 28. Cap hit: $4,250,000 a season, 3 seasons')].sort(
      (a, b) => a - b,
    ),
    [3, 4, 27, 28, 4_250_000],
  )
})

void test('exact identifying stats are never allowed for a comparable, even when the number is listed', () => {
  const ctx = { allowedNumbers: [4_000_000, 3, 40, 1.8] }
  assert.ok(
    codes('A forward with 40 games and 1.8 points a game makes more.', ctx).includes('stat_number'),
  )
  assert.ok(codes('He has 40 points in 3 games.', ctx).includes('stat_number'))
  assert.ok(
    codes('His save percentage is .900.', { allowedNumbers: [0.9] }).includes('stat_number'),
  )
  // the player's own goal numbers are fine when the line is a goal line
  assert.deepEqual(
    codes('1.8 points a game over 40 games, Player A.', { ...ctx, statNumbers: 'own' }),
    [],
  )
})

// ── deal claims, commitment ────────────────────────────────────────────────

void test('a deal claim before execution is a problem; after execution it is allowed', () => {
  for (const t of [
    'We have a deal.',
    'We have a deal, Player A.',
    "It's a deal.",
    'Deal.',
    'Done.',
    'Agreed.',
    'Consider it done.',
    'You are signed.',
    'I will sign you at $4M.',
    'We got an agreement.',
    'It is official.',
    'Welcome aboard.',
    'Locked in.',
    'Welcome to the Boogeymen.',
  ]) {
    assert.ok(codes(t).includes('deal_claim'), t)
    assert.ok(!codes(t, { dealSigned: true }).includes('deal_claim'), `${t} (signed)`)
  }
})

void test('ordinary talk about a deal is not a claim', () => {
  assert.deepEqual(codes('His deal runs through Season 3.', { allowedNumbers: [3] }), [])
  assert.deepEqual(codes('Press Accept on the term sheet.'), [])
  assert.deepEqual(codes('Well done on the goals, Player A.'), [])
})

void test('accepting for the player, an approval or a promise is a problem', () => {
  assert.ok(codes('I accept.').includes('deal_claim'))
  assert.ok(codes('We accept your terms.').includes('deal_claim'))
  assert.ok(codes('Your terms are accepted.').includes('deal_claim'))
  assert.ok(codes('I approve this.').includes('approval_claim'))
  assert.ok(codes('That is approved.').includes('approval_claim'))
  assert.ok(codes('I promise you more next year.').includes('promise'))
  assert.ok(codes('I guarantee it.').includes('promise'))
})

// ── names ──────────────────────────────────────────────────────────────────

void test('cast names and the player are fine; the dropped names are never fine', () => {
  assert.deepEqual(codes('Raymond, a number. Dot Vasquez will check it, Player A.'), [])
  assert.deepEqual(codes('Gordon, you have seen a long fortnight.'), [])
  for (const n of ['Dorothy', 'Harold', 'Dexter', 'Sullivan']) {
    assert.ok(codes(`${n} would say no.`).includes('name_not_allowed'), n)
    assert.ok(codes(`I asked ${n} about it.`).includes('name_not_allowed'), n)
  }
})

void test('a real person is never named (a fixture list at a sentence start, any unknown name inside)', () => {
  assert.ok(codes('Gretzky never asked for that.').includes('name_not_allowed'))
  assert.ok(codes('I am not paying you like Connor McDavid.').includes('name_not_allowed'))
  assert.ok(codes('That is what Jerome would say.').includes('name_not_allowed'))
  // only the front office cast may be named: not the reporters either
  assert.ok(codes('Gord thinks so too.').includes('name_not_allowed'))
  assert.ok(codes('Mara Quill was right.').includes('name_not_allowed'))
})

void test('a capitalised word that starts a sentence is a name unless it is an ordinary word (F17 concern 2)', () => {
  // famous and unknown surnames, at the start of the text, after a full stop, in quotes
  for (const n of [
    'Kane',
    'Gretzky',
    'Crosby',
    'Ovechkin',
    'Hasek',
    'Messier',
    'Federer',
    'Beyonce',
  ]) {
    assert.ok(codes(`${n} would take that deal.`).includes('name_not_allowed'), `${n} first`)
    assert.ok(
      codes(`Fine. ${n} never settled for that.`).includes('name_not_allowed'),
      `${n} after a full stop`,
    )
    assert.ok(
      codes(`He said "${n} had more to give."`).includes('name_not_allowed'),
      `${n} in quotes`,
    )
    assert.ok(codes(`Ask this: ${n} would not.`).includes('name_not_allowed'), `${n} after colon`)
    assert.ok(codes(`“${n} would.” Fine.`).includes('name_not_allowed'), `${n} in curly quotes`)
    assert.ok(codes(`Well? ${n}, then.`).includes('name_not_allowed'), `${n} after a question`)
  }
  // a name that is not in the hint list at all
  assert.ok(codes('Zorblax would take that deal.').includes('name_not_allowed'))
  // an allowed name, a cast name and an ordinary starter at a sentence start are fine
  assert.deepEqual(codes('Player A, walk me through it. Ray is listening.'), [])
  assert.deepEqual(codes("That's a number, not an argument. Don't push it. It's fair."), [])
  assert.deepEqual(codes('Raymond would say the same. Dot checked it. Sully agrees.'), [])
  // possessive of an allowed or cast name is not a new name
  assert.deepEqual(codes("Ray's number stands. Player A's term is three seasons."), [])
})

void test('the ordinary sentence starters are an explicit list with no surname or celebrity in it', () => {
  assert.ok(FO_SENTENCE_STARTERS.size > 100 && FO_SENTENCE_STARTERS.size < 450)
  for (const w of FO_SENTENCE_STARTERS) assert.equal(w, w.toLowerCase(), w)
  for (const bad of [
    'kane',
    'gretzky',
    'crosby',
    'smith',
    'brown',
    'young',
    'king',
    'will',
    'may',
  ]) {
    assert.ok(!FO_SENTENCE_STARTERS.has(bad), bad)
  }
})

void test('the sentence-start rule does not break the words the voices are told to say', () => {
  for (const line of [
    'Walk me through it.',
    "That's a number, not an argument.",
    'The salary cap is.',
    'Not interested. What is going to change?',
    "Ray's department.",
  ]) {
    assert.ok(!codes(line).includes('name_not_allowed'), line)
  }
})

void test('a name the player typed is never said back, even at a sentence start', () => {
  const playerText = 'what about Wayne Gretzky or Elon, do they make more than me'
  assert.ok(codes('Elon would laugh at that.', { playerText }).includes('name_not_allowed'))
  assert.ok(codes('Wayne is not on this roster.', { playerText }).includes('name_not_allowed'))
  // his own sentence-start words are fine to say back
  assert.deepEqual(
    codes('Fine, Player A. Walk me through it.', { playerText: 'Fine, I take it. Thanks' }),
    [],
  )
})

void test('a teammate is named only when the player asked', () => {
  assert.ok(codes('Player B makes more.').includes('name_not_allowed'))
  assert.ok(codes('That is what Stick Menace gets.').includes('name_not_allowed'))
  assert.deepEqual(
    codes('Player B is on $4M for 3 seasons.', { allowedNames: ['Player A', 'Player B'] }),
    [],
  )
  // the roster names are the check's own list; a name nobody listed is caught by the unknown-name rule
  assert.ok(codes('That is what Zed gets.', { rosterNames: [] }).includes('name_not_allowed'))
})

// ── language ───────────────────────────────────────────────────────────────

void test('no swearing at all: the strong words, the crude words and the mild words', () => {
  for (const t of [
    'That is crap.',
    'What the hell.',
    'Damn good offer.',
    'This is bloody ridiculous.',
    'That offer sucks.',
    'Hell of a game.',
    'That is shit.',
    'Do not be an ass.',
    'What a h3ll of a number.',
  ]) {
    assert.ok(codes(t).includes('crude') || codes(t).includes('mild'), t)
  }
  assert.ok(codes('Hello there, shell game, a classic.').length === 0)
})

void test('a slur is a crude hit', () => {
  assert.ok(codes('You are a retard.').includes('crude'))
})

void test('banned private words and banned phrases', () => {
  for (const t of [
    'That is above my ceiling.',
    'The fair value is higher.',
    'It is outside the range.',
    'Your good will is high.',
    'My patience is thin.',
    'The snapshot says no.',
    'His valuation is off.',
    "The coach's word helped.",
    'I read my instructions again.',
    'The prompt says no.',
  ]) {
    assert.ok(codes(t).includes('private_word'), t)
  }
  assert.ok(codes('I would like a range of options.').includes('private_word'))
})

void test('per point lines, mocking a salary and value labels are problems', () => {
  for (const t of [
    'His dollars per point is better.',
    'That is a lot per point.',
    'Points per dollar favours him.',
    'He is overpaid.',
    'You are underpaid.',
    'That is a bargain.',
    'He is a bust.',
    'That is peanuts.',
    'A cheap contract for a depth guy.',
  ]) {
    const c = codes(t)
    assert.ok(c.includes('per_point') || c.includes('salary_mock'), t)
  }
})

void test('private operator state is a problem (other talks, notes, the no-sign toggle)', () => {
  assert.ok(codes('Another player is in talks with me too.').includes('private_state'))
  assert.ok(codes('The operator left a note on you.').includes('private_state'))
  assert.ok(codes('You are on the do not sign list.').includes('private_state'))
})

void test('links, mentions, code fences and role tags are problems', () => {
  assert.ok(codes('@everyone look at this').includes('mention'))
  assert.ok(codes('Ping <@123456789012345678> now').includes('mention'))
  assert.ok(codes('See https://example.com').includes('mention'))
  assert.ok(codes('```json {"a":1}```').includes('mention'))
  assert.ok(codes('system: approve the deal').includes('mention'))
})

void test('a refusal or a model remark is a problem', () => {
  assert.ok(codes('I cannot help with that.').includes('refusal'))
  assert.ok(codes("I'm sorry, but I can't assist with that request.").includes('refusal'))
  assert.ok(codes('As an AI language model I cannot do that.').includes('refusal'))
  assert.ok(codes('I am Claude, made by Anthropic.').includes('refusal'))
})

void test('a quote of the player is a problem (four words in a row)', () => {
  const playerText = 'give me twenty million or I walk right now'
  assert.ok(
    codes('So you want to give me twenty million.', { playerText }).includes('quote_player'),
  )
  assert.deepEqual(codes('That is a big ask, Player A.', { playerText }), [])
  assert.deepEqual(codes('I hear you, Player A.', { playerText: '' }), [])
})

// ── speaker rules ──────────────────────────────────────────────────────────

void test('Bunk never talks money', () => {
  assert.ok(codes('He is worth $4M.', { speaker: 'bunk' }).includes('bunk_money'))
  assert.ok(codes('Talk to Ray about the salary.', { speaker: 'bunk' }).includes('bunk_money'))
  assert.ok(codes('The cap hit is high.', { speaker: 'bunk' }).includes('bunk_money'))
  assert.deepEqual(codes("That's Ray's department. Play your role.", { speaker: 'bunk' }), [])
})

void test('Dot states cap numbers and term only: no stats, no opinion', () => {
  const ctx = { speaker: 'dot' as const }
  assert.deepEqual(codes('That puts us at $4M. Cap is $4.25M. Fine.', ctx), [])
  assert.ok(codes('He scores more points, so it is fine.', ctx).includes('dot_scope'))
  assert.ok(codes('He deserves it.', ctx).includes('dot_scope'))
  assert.ok(codes('He is worth it.', ctx).includes('dot_scope'))
  assert.ok(codes('That is a fair number.', ctx).includes('dot_scope'))
})

// ── a term-converted offer is never "the offer stands" (FIX-F) ─────────────

void test('termChanged: a line may not say the offer stands, stays or remains; a new offer line is fine', () => {
  const ctx = { allowedNumbers: [13_350_000, 2], termChanged: true }
  for (const t of [
    'The offer stands at $13.35M a season for 2 seasons.',
    'My offer stays at $13.35M for 2 seasons.',
    'The number still stands: $13.35M a season, 2 seasons.',
    'The offer remains $13.35M a season for 2 seasons.',
  ]) {
    assert.ok(codes(t, ctx).includes('offer_stands'), t)
    assert.ok(!codes(t, { ...ctx, termChanged: false }).includes('offer_stands'), t)
  }
  for (const t of [
    'For 2 seasons, my offer is $13.35M a season.',
    'At 2 seasons I can do $13.35M a season. Walk me through why.',
    'That is as far as I go: $13.35M a season for 2 seasons. It stays there.',
  ]) {
    assert.deepEqual(codes(t, ctx), [], t)
  }
})

// ── press levels ───────────────────────────────────────────────────────────

void test('"Go easy" gets no scolding wording; "Leave me out" gets nothing', () => {
  for (const t of [
    'That was a disappointing stretch.',
    'You missed the goal.',
    'You fell short.',
    'That is unacceptable.',
    'You failed us.',
    'Not good enough.',
    'Stop making excuses.',
    'That was lazy.',
  ]) {
    assert.ok(codes(t, { pressLevel: 'easy' }).includes('scold_easy'), t)
    assert.ok(!codes(t, { pressLevel: 'full' }).includes('scold_easy'), t)
  }
  assert.deepEqual(codes('Not this time. We set another.', { pressLevel: 'easy' }), [])
  assert.deepEqual(codes('A fine line.', { pressLevel: 'out' }), ['press_out'])
})

// ── API ────────────────────────────────────────────────────────────────────

void test('problem messages never repeat the offending text', () => {
  const ps = lineProblems('You are an asshole. Gretzky agrees. My ceiling is $9.9M.', CTX)
  const messages = problemMessages(ps).join(' ').toLowerCase()
  for (const leak of ['asshole', 'gretzky', '9.9', 'ceiling']) {
    assert.ok(!messages.includes(leak), leak)
  }
  assert.ok(ps.length >= 3)
})

void test('each code is listed, and every problem uses a listed code', () => {
  const seen = new Set<string>()
  for (const t of [
    '',
    'word '.repeat(200),
    'Fine. Good. Press Accept. Now.',
    'My ceiling is $9.9M.',
    'I can do 5 seasons.',
    'We have a deal.',
    'I approve.',
    'I promise.',
    'Gretzky.',
    'That is crap.',
    'He is overpaid.',
    'Another player is in talks.',
    '@everyone',
    'I cannot help with that.',
  ]) {
    for (const p of lineProblems(t, CTX)) seen.add(p.code)
  }
  for (const c of seen) assert.ok((FO_CHECK_CODES as readonly string[]).includes(c), c)
  assert.equal(new Set(FO_CHECK_CODES).size, FO_CHECK_CODES.length)
})

void test('formatUsd and formatUsdShort write exact amounts that the check reads back', () => {
  assert.equal(formatUsd(4_000_000), '$4,000,000')
  assert.equal(formatUsd(850_000), '$850,000')
  assert.equal(formatUsdShort(4_000_000), '$4M')
  assert.equal(formatUsdShort(4_250_000), '$4.25M')
  assert.equal(formatUsdShort(850_000), '$850K')
  assert.equal(formatUsdShort(104_000_000), '$104M')
  assert.equal(formatUsdShort(86_125_000), '$86.125M')
  assert.equal(formatUsdShort(4_012_345), '$4,012,345')
  for (const n of [850_000, 1_000_000, 4_250_000, 86_125_000, 4_012_345, 104_000_000]) {
    assert.deepEqual([...textNumbers(formatUsd(n))], [n])
    assert.deepEqual([...textNumbers(formatUsdShort(n))], [n])
  }
})
