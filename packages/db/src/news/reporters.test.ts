/**
 * Cast v2 (task 2026-11-29-press-cast-v2-reporters): the 8 live reporters' bios, voices and pair
 * lines, and June Halberd's retirement. Pure: no database.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  REPORTERS,
  REPORTER_IDS,
  RELATIONSHIPS,
  RETIRED_REPORTER_IDS,
  likelyReplyPair,
  pairAttitude,
  type ReporterId,
} from './reporters.js'

/** The live cast: every reporter who is not retired. */
const ACTIVE_REPORTER_IDS: readonly ReporterId[] = REPORTER_IDS.filter(
  (id) => !RETIRED_REPORTER_IDS.includes(id),
)

/** The voice lengths before cast v2 (main at 72f818e4): a new voice is at most about twice as long. */
const OLD_VOICE_LENGTH: Record<string, number> = {
  barlow: 1365,
  voss: 1060,
  mercer: 1139,
  vale: 1210,
  quill: 1048,
  rink: 1029,
  pettibone: 1517,
  bergstrom: 1477,
}

/** Words a reply may not carry (the code check `REPLY_JABS`) plus the bible's other motive words. */
const JAB =
  /\b(clicks|outrage|jealous\w*|env(y|ies|ious)|resents?|clipboard|timing|readership|popularity|career)\b|\bshows up\b/i

void test('cast v2: June Halberd is retired; the other eight are the active cast', () => {
  assert.deepEqual([...RETIRED_REPORTER_IDS], ['halberd'])
  assert.deepEqual(
    [...ACTIVE_REPORTER_IDS],
    ['barlow', 'voss', 'mercer', 'vale', 'quill', 'rink', 'pettibone', 'bergstrom'],
  )
  // Her id, page and old posts stay: she is still a known reporter.
  assert.ok(REPORTER_IDS.includes('halberd'))
  assert.equal(REPORTERS.halberd.slug, 'june-halberd')
  assert.match(REPORTERS.halberd.bio, /retired/i)
  assert.doesNotMatch(REPORTERS.halberd.bio, /breakout lanes|weak-side|coverages|film/i)
})

void test('cast v2: every bio has one canon line (age and years in the trade; Rink stays unknown)', () => {
  const canon: Record<string, RegExp> = {
    pettibone: /\b64\b.*\b39 years\b/,
    mercer: /\b36\b.*\b12 years\b/,
    vale: /\b43\b.*\b20 years\b/,
    barlow: /\b51\b.*\b28 years\b/,
    voss: /\b37\b.*\b15 years\b/,
    quill: /\b47\b.*\b22 years\b/,
    bergstrom: /\b73\b.*\b50 years\b/,
    rink: /nobody knows his real name, his age/i,
  }
  for (const id of ACTIVE_REPORTER_IDS) {
    assert.match(REPORTERS[id].bio, canon[id]!, id)
    assert.ok(REPORTERS[id].bio.length <= 600, `${id}: bio fits the Press Box limit`)
  }
})

void test('cast v2: no bio or voice of the eight claims data the bots lack, or names a dropped name', () => {
  const lacking =
    /shot quality|possession value|breakout|weak-side|coverage|film room|watched|on tape|video/i
  const dropped =
    /Dorothy|Harold|Dexter|Sullivan|Mickey|Callahan|Kate Foster|Eddie|Beckett|Sokolov|Donovan|Halberd/
  for (const id of ACTIVE_REPORTER_IDS) {
    for (const text of [REPORTERS[id].bio, REPORTERS[id].voice]) {
      assert.doesNotMatch(text, lacking, id)
      assert.doesNotMatch(text, dropped, id)
    }
  }
})

void test('cast v2: every voice names what the reporter notices, one flaw, a warm side, and how a wrong fact and a missed prediction are admitted', () => {
  const notices: Record<string, RegExp> = {
    pettibone: /reputation against production/,
    mercer: /contradictions and claims/,
    vale: /most entertaining true detail/,
    barlow: /plain record.*repeatable/,
    quill: /wrong comparison/,
    bergstrom: /long view/,
    voss: /careers, milestones/,
    rink: /big moments only/,
  }
  const flaw: Record<string, RegExp> = {
    pettibone: /His flaw: he gives the verdict first/,
    mercer: /His flaw: he moves the goalposts/,
    vale: /His flaw: he hijacks the talk/,
    barlow: /His flaw: he is too cautious/,
    quill: /Her flaw: she loves one measure/,
    bergstrom: /His flaw: nostalgia/,
    voss: /Her flaw: she clings to a story/,
    rink: /His flaw: he sees meaning in noise/,
  }
  for (const id of ACTIVE_REPORTER_IDS) {
    const v = REPORTERS[id].voice
    assert.match(v, /What (he|she) notices: /, id)
    assert.match(v, notices[id]!, id)
    assert.match(v, flaw[id]!, id)
    assert.match(v, /(His|Her) warm side: /, id)
    assert.match(v, /When a fact of (his|hers) is wrong/, id)
    assert.match(v, /prediction/, id)
    // A flaw is about emphasis and opinion, never a wrong number.
    assert.match(v, /A flaw is about emphasis and opinion, never about a fact or a number\./, id)
  }
})

void test('cast v2: a new voice is at most about twice its old length', () => {
  for (const id of ACTIVE_REPORTER_IDS) {
    const now = REPORTERS[id].voice.length
    assert.ok(
      now <= OLD_VOICE_LENGTH[id]! * 2,
      `${id}: ${String(now)} chars against ${String(OLD_VOICE_LENGTH[id])} before`,
    )
  }
})

void test('cast v2: Gord never apologises for an opinion and always concedes a proved fact (R8)', () => {
  const p = REPORTERS.pettibone
  assert.doesNotMatch(p.bio, /never apologises\b(?! for an opinion)/)
  assert.doesNotMatch(p.voice, /never apologises\b(?! for an opinion)/)
  assert.match(p.voice, /never apologises for an opinion/)
  assert.match(p.voice, /always concedes a number or a fact that the numbers prove wrong/)
  assert.match(p.bio, /last honest man/)
  assert.match(p.voice, /last honest man/)
  assert.match(p.voice, /rare praise/)
})

void test('cast v2: Father Rink never feuds (hard rule): no grudge, anger or disapproval in his text', () => {
  const r = REPORTERS.rink
  assert.match(r.voice, /He never feuds and never holds a grudge/)
  assert.match(r.voice, /blesses, warns and prophesies/)
  assert.equal(r.range.floor, 'neutral')
  for (const text of [r.bio, r.voice]) {
    assert.doesNotMatch(text, /rare grudges|solemn disapproval|\banger\b(?!,? only)/i)
  }
  // His pair lines hold no feud either.
  for (const line of RELATIONSHIPS.filter((x) => x.from === 'rink')) {
    assert.doesNotMatch(line.note, /feud|grudge|rival|mocks|no patience|exhaust/i, line.to)
  }
})

void test('cast v2: favourites, grudges and comparisons obey the press levels', () => {
  for (const id of ['pettibone', 'mercer', 'vale', 'voss', 'quill', 'bergstrom'] as const) {
    assert.match(
      REPORTERS[id].voice,
      /always stays inside each player's press level/,
      `${id}: names favourites or grudges, so it names the press level`,
    )
  }
  // No brief carries the bible's lines that could hit a "Go easy" or "Leave me out" player.
  for (const id of ACTIVE_REPORTER_IDS) {
    assert.doesNotMatch(REPORTERS[id].voice, /silence from his supporters|deafening/i, id)
  }
})

void test('cast v2: mild swearing stays with the same three reporters; no config number changed', () => {
  const mild = REPORTER_IDS.filter((id) => REPORTERS[id].language === 'mild')
  assert.deepEqual(mild, ['mercer', 'vale', 'pettibone'])
  const numbers = (id: ReporterId) => {
    const r = REPORTERS[id]
    return `${String(r.disposition)} ${r.range.floor} ${r.range.ceiling} ${r.taste.map((t) => `${t.stat}${String(t.min)}`).join(',')}`
  }
  assert.equal(numbers('barlow'), '0 feud fan hits6,assists3')
  assert.equal(numbers('voss'), '1 simmering glazing assists3,points4')
  assert.equal(numbers('mercer'), '-1 war fan goals3')
  assert.equal(numbers('vale'), '2 feud glazing goals3,points4')
  assert.equal(numbers('quill'), '-1 feud warm shots8,points4')
  assert.equal(numbers('rink'), '1 neutral glazing saves30,goals3')
  assert.equal(numbers('pettibone'), '-2 war warm points5')
  assert.equal(numbers('bergstrom'), '1 feud glazing shots8,hits6')
})

void test('cast v2: a written pair line for each of the 56 directions among the eight; none names Halberd or a cut character', () => {
  assert.equal(RELATIONSHIPS.length, 56)
  const seen = new Set<string>()
  for (const r of RELATIONSHIPS) {
    assert.ok(ACTIVE_REPORTER_IDS.includes(r.from), r.from)
    assert.ok(ACTIVE_REPORTER_IDS.includes(r.to), r.to)
    assert.notEqual(r.from, r.to)
    seen.add(`${r.from}>${r.to}`)
    for (const text of [r.note, r.reply ?? '']) {
      assert.doesNotMatch(
        text,
        /Halberd|June|Mickey|Callahan|Kate|Foster|Eddie|Simmonds|Adrian|Beckett|Viktor|Sokolov|Jack|Donovan|Sully|Price|Bunk|McAllister|\bRay\b|Dufresne|\bDot\b|Vasquez|\bHal\b|Brennan|Dexter|Dorothy|Harold|Sullivan/,
      )
    }
    // The line names both reporters, so it reads alone in a prompt.
    const said = r.reply ?? r.note
    assert.ok(said.startsWith(REPORTERS[r.from].name), `${r.from}>${r.to} starts with the speaker`)
    assert.ok(
      said.includes(REPORTERS[r.to].name) || said.includes(REPORTERS[r.to].name.split(' ')[0]!),
      `${r.from}>${r.to} names the other`,
    )
    assert.ok(said.length <= 260, `${r.from}>${r.to} is short (${String(said.length)})`)
  }
  assert.equal(seen.size, 56)
})

void test('cast v2: what a reply prompt gets never carries a jab or motive word; a line that has one has a neutral paraphrase', () => {
  for (const r of RELATIONSHIPS) {
    if (JAB.test(r.note)) {
      assert.ok(r.reply !== undefined, `${r.from}>${r.to}: a jab word needs a neutral "reply"`)
    }
    assert.doesNotMatch(pairAttitude(r.from, r.to), JAB, `${r.from}>${r.to}`)
  }
  // The bible's rivalry lines keep their jab words in `note` only.
  assert.match(RELATIONSHIPS.find((r) => r.from === 'mercer' && r.to === 'barlow')!.note, /jealous/)
  assert.match(
    RELATIONSHIPS.find((r) => r.from === 'mercer' && r.to === 'pettibone')!.note,
    /outrage/,
  )
})

void test('cast v2: pair lines are seeded from the canon shared history', () => {
  const line = (from: ReporterId, to: ReporterId) =>
    RELATIONSHIPS.find((r) => r.from === from && r.to === to)!.note
  assert.match(line('bergstrom', 'pettibone'), /knew Gord Pettibone as a young reporter/)
  assert.match(line('bergstrom', 'pettibone'), /Gordon/)
  assert.match(line('quill', 'pettibone'), /for years/)
  assert.match(line('pettibone', 'quill'), /for years/)
  assert.match(line('barlow', 'pettibone'), /for years/)
  assert.match(line('barlow', 'voss'), /colleague/)
  assert.match(line('bergstrom', 'rink'), /known Father Rink a long time/)
})

void test('cast v2: the likelier reply pairs are the old written pairs of the eight plus the principal rivalries', () => {
  const likely = RELATIONSHIPS.filter((r) => r.likely === true).map((r) => `${r.from}>${r.to}`)
  assert.deepEqual(likely.sort(), [
    'barlow>mercer',
    'bergstrom>barlow',
    'bergstrom>vale',
    'mercer>barlow',
    'mercer>pettibone',
    'mercer>quill',
    'mercer>voss',
    'pettibone>mercer',
    'pettibone>quill',
    'quill>mercer',
    'quill>pettibone',
    'quill>vale',
    'rink>barlow',
    'voss>mercer',
  ])
  assert.equal(likelyReplyPair('mercer', 'quill'), true)
  assert.equal(likelyReplyPair('vale', 'barlow'), false)
  assert.equal(likelyReplyPair('vale', 'halberd'), false)
})

void test('cast v2: a pair with the retired reporter still gets a generic, jab-free line', () => {
  for (const id of ACTIVE_REPORTER_IDS) {
    assert.doesNotMatch(pairAttitude(id, 'halberd'), JAB, id)
    assert.doesNotMatch(pairAttitude('halberd', id), JAB, id)
  }
})
