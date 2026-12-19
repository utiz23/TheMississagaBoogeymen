// The recipe lab (plan Task 3). Runs the real rules from `packages/db` on the export and writes the
// report for the operator.
//
//   pnpm --filter @eanhl/db build
//   node docs/planning/overall/lab.ts <rows.csv> <names.csv> [--check]
//
// `--check` only runs the parity test against the numbers that `parts.py` and `parts2.py` print.
// Without it the lab also tests the open choices (the rules are in README.md, fixed before the
// results were seen) and writes `report.html` and `results.json` next to this file.
// Never commit the CSV files, the report or the JSON: they hold real names and game data.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildReference,
  computeOveralls,
  DRAFT_RECIPE,
  gameParts,
  LEFT_OUT_OF_OVERALL,
  newGameScore,
  skaterBreakdown,
  todaySkaterScore,
  type CountedGame,
  type GameParts,
  type PlayerOverall,
  type SkaterLine,
  type SkillRecipe,
} from '../../../packages/db/dist/skill/index.js'

const HERE = dirname(fileURLToPath(import.meta.url))

// ─── Reading the export ─────────────────────────────────────────────────────────

interface Row {
  idx: number
  side: 'us' | 'opp'
  slug: string
  mid: number
  mode: string
  result: string
  sf: number
  sa: number
  t: number
  pid: string
  ai: boolean
  position: string
  isGoalie: boolean
  toi: number | null
  dnf: boolean
  goals: number
  assists: number
  pm: number
  shots: number
  hits: number
  pim: number
  tk: number
  gv: number
  ic: number
  bs: number
  pd: number
  fw: number
  fl: number
  pa: number
  pc: number
  poss: number
  saves: number | null
  ga: number | null
  sha: number | null
  ro: number | null
  rd: number | null
}

function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      if (row.length > 1 || row[0] !== '') out.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    out.push(row)
  }
  return out
}

function readTable(path: string): Record<string, string>[] {
  const [head, ...body] = parseCsv(readFileSync(path, 'utf8'))
  if (head === undefined) throw new Error(`${path} is empty`)
  return body.map((cells) => Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ''])))
}

const num = (s: string | undefined): number | null =>
  s === undefined || s === '' ? null : Number(s)
const n0 = (s: string | undefined): number => num(s) ?? 0
const bool = (s: string | undefined): boolean => s === 't' || s === 'true' || s === 'True'

function readRows(path: string): Row[] {
  return readTable(path).map((r, idx) => ({
    idx,
    side: r.side === 'us' ? 'us' : 'opp',
    slug: r.slug ?? '',
    mid: n0(r.mid),
    mode: r.game_mode ?? '',
    result: r.result ?? '',
    sf: n0(r.sf),
    sa: n0(r.sa),
    t: n0(r.t),
    pid: r.pid ?? '',
    ai: bool(r.ai),
    position: r.position ?? '',
    isGoalie: bool(r.is_goalie),
    toi: num(r.toi),
    dnf: bool(r.dnf),
    goals: n0(r.goals),
    assists: n0(r.assists),
    pm: n0(r.pm),
    shots: n0(r.shots),
    hits: n0(r.hits),
    pim: n0(r.pim),
    tk: n0(r.tk),
    gv: n0(r.gv),
    ic: n0(r.ic),
    bs: n0(r.bs),
    pd: n0(r.pd),
    fw: n0(r.fw),
    fl: n0(r.fl),
    pa: n0(r.pa),
    pc: n0(r.pc),
    poss: n0(r.poss),
    saves: num(r.saves),
    ga: num(r.ga),
    sha: num(r.sha),
    ro: num(r.ro),
    rd: num(r.rd),
  }))
}

interface Names {
  name: Map<string, string>
  member: Set<string>
}

function readNames(path: string): Names {
  const name = new Map<string, string>()
  const member = new Set<string>()
  for (const r of readTable(path)) {
    name.set(r.player_id ?? '', r.gamertag ?? '')
    if (bool(r.member)) member.add(r.player_id ?? '')
  }
  return { name, member }
}

function toLine(r: Row): SkaterLine {
  return {
    goals: r.goals,
    assists: r.assists,
    plusMinus: r.pm,
    shots: r.shots,
    hits: r.hits,
    interceptions: r.ic,
    blockedShots: r.bs,
    takeaways: r.tk,
    giveaways: r.gv,
    faceoffWins: r.fw,
    faceoffLosses: r.fl,
    penaltiesDrawn: r.pd,
    pim: r.pim,
    position: r.position === '' ? null : r.position,
    toiSeconds: r.toi,
    passAttempts: r.pa,
    passCompletions: r.pc,
    possession: r.poss,
    ratingOffense: r.ro,
    ratingDefense: r.rd,
    won: r.sf > r.sa,
  }
}

/** Finished 6s games, skaters, no synthetic goalie, our own DNF lines out. The library does the rest. */
function universe(rows: readonly Row[], slug: string): Row[] {
  return rows.filter(
    (r) =>
      r.slug === slug &&
      r.mode === '6s' &&
      r.result !== 'DNF' &&
      !r.isGoalie &&
      !r.ai &&
      !(r.side === 'us' && r.dnf),
  )
}

// ─── Scoring one title ──────────────────────────────────────────────────────────

interface Scored {
  row: Row
  line: SkaterLine
  parts: GameParts
  /** The new game score. */
  score: number
}

function scoreTitle(rows: readonly Row[], slug: string, recipe: SkillRecipe): Scored[] {
  const all = universe(rows, slug)
  const lines = all.map(toLine)
  const ref = buildReference(
    lines.filter((_, i) => all[i]?.side === 'opp'),
    lines,
    recipe,
  )
  const out: Scored[] = []
  all.forEach((row, i) => {
    const line = lines[i] as SkaterLine
    const parts = gameParts(line, ref, recipe)
    if (parts !== null)
      out.push({ row, line, parts, score: newGameScore(line, parts, ref, recipe) })
  })
  return out
}

const isLeftOut = (r: Row): boolean =>
  LEFT_OUT_OF_OVERALL.some(
    (x) => String(x.playerId) === r.pid && r.mid >= x.fromMatchId && r.mid <= x.toMatchId,
  )

/** Our lines as games for the Overall, oldest first. */
function countedGames(scored: readonly Scored[], keep: (r: Row) => boolean): CountedGame[] {
  return scored
    .filter((s) => s.row.side === 'us' && keep(s.row))
    .sort((a, b) => a.row.t - b.row.t || a.row.mid - b.row.mid || a.row.idx - b.row.idx)
    .map((s) => ({
      playerId: Number(s.row.pid),
      matchId: s.row.mid,
      position: s.parts.position,
      offence: s.parts.offence,
      defence: s.parts.defence,
      possession: s.parts.possession,
    }))
}

/** The Overall without the rank work, for tests that run many times. */
const fast = (r: SkillRecipe): SkillRecipe => ({ ...r, rank: { ...r.rank, draws: 1 } })

// ─── Stars ──────────────────────────────────────────────────────────────────────

interface StarTable {
  games: number
  stars: number
  firstD: number
  firstC: number
  firstW: number
  allD: number
  big: number
  missed: number
}

/** The three stars among counted skaters, as `parts2.py` picks them (ties go to the earlier row). */
function starTable(scored: readonly Scored[]): StarTable {
  const byGame = new Map<number, Scored[]>()
  for (const s of scored) byGame.set(s.row.mid, [...(byGame.get(s.row.mid) ?? []), s])
  const t: StarTable = {
    games: 0,
    stars: 0,
    firstD: 0,
    firstC: 0,
    firstW: 0,
    allD: 0,
    big: 0,
    missed: 0,
  }
  for (const list of byGame.values()) {
    const ranked = [...list].sort((a, b) => b.score - a.score || a.row.idx - b.row.idx)
    t.games++
    ranked.forEach((s, i) => {
      const isBig = s.row.goals >= 4 || s.row.goals + s.row.assists >= 6
      if (isBig) {
        t.big++
        if (i >= 3) t.missed++
      }
      if (i >= 3) return
      t.stars++
      if (s.parts.position === 'D') t.allD++
      if (i === 0) {
        if (s.parts.position === 'D') t.firstD++
        else if (s.parts.position === 'C') t.firstC++
        else t.firstW++
      }
    })
  }
  return t
}

const pct = (x: number, of: number): number => (of === 0 ? 0 : (100 * x) / of)

// ─── The parity test ────────────────────────────────────────────────────────────

/** What `parts.py` and `parts2.py` print on the same rows.csv (player ids, not names). */
const PARITY = {
  counted: { nhl27: { us: 862, opp: 822 }, nhl26: { us: 522, opp: 480 } },
  // id: games, offence, defence, possession, Overall (parts.py, whole numbers), Overall (parts2.py, one decimal)
  regulars: {
    '3': [173, 88, 76, 95, 87, 87.0],
    '1': [158, 90, 79, 93, 87, 86.7],
    '5': [73, 85, 74, 90, 83, 82.6],
    '2': [148, 84, 75, 87, 81, 81.5],
    '6': [81, 86, 73, 76, 80, 80.0],
    '11': [36, 81, 62, 76, 71, 71.4],
    '8': [106, 77, 67, 65, 70, 69.5],
  } as Record<string, number[]>,
  // share: first stars D, C, W (%), all three stars D (%), big nights, big nights that miss the stars
  stars: {
    0: [10, 27, 62, 21, 38, 0],
    0.2: [14, 24, 62, 25, 38, 0],
    0.3: [17, 22, 61, 26, 38, 0],
    0.4: [18, 23, 60, 27, 38, 1],
    0.5: [20, 22, 59, 28, 38, 1],
    0.6: [25, 20, 55, 30, 38, 1],
    0.7: [29, 19, 52, 31, 38, 3],
    0.8: [30, 18, 52, 34, 38, 3],
    1: [40, 14, 46, 36, 38, 4],
  } as Record<number, number[]>,
}

function runParity(rows: readonly Row[]): { ok: boolean; lines: string[]; worst: number } {
  const lines: string[] = []
  let ok = true
  let worst = 0
  const fail = (m: string): void => {
    ok = false
    lines.push(`FAIL ${m}`)
  }
  const recipe: SkillRecipe = { ...DRAFT_RECIPE, halfWeightGames: null }
  const s27 = scoreTitle(rows, 'nhl27', recipe)
  const s26 = scoreTitle(rows, 'nhl26', recipe)

  for (const [slug, s] of [
    ['nhl27', s27],
    ['nhl26', s26],
  ] as const) {
    const us = s.filter((x) => x.row.side === 'us').length
    const opp = s.length - us
    const want = PARITY.counted[slug]
    if (us !== want.us || opp !== want.opp)
      fail(`${slug} counted lines ${us}/${opp}, wanted ${want.us}/${want.opp}`)
  }

  // Regulars: every counted line of ours, no member rule, no left-out games (as parts.py does).
  const games = countedGames(s27, () => true)
  const gp = new Map<number, number>()
  for (const g of games) gp.set(g.playerId, (gp.get(g.playerId) ?? 0) + 1)
  const regulars = new Set([...gp].filter(([, n]) => n >= 20).map(([id]) => id))
  if (regulars.size !== Object.keys(PARITY.regulars).length)
    fail(`regulars: ${[...regulars].join(',')}`)
  const out = computeOveralls(
    games.filter((g) => regulars.has(g.playerId)),
    fast(recipe),
  )
  for (const p of out) {
    const want = PARITY.regulars[String(p.playerId)]
    if (want === undefined || p.main === null) {
      fail(`player ${p.playerId} is not a regular in parts.py`)
      continue
    }
    const [n, off, def, pos, ovr, ovr1] = want as [number, number, number, number, number, number]
    const diffs = [
      p.main.offence - off,
      p.main.defence - def,
      p.main.possession - pos,
      p.main.overall - ovr,
      p.main.overall - ovr1,
    ].map(Math.abs)
    worst = Math.max(worst, diffs[4] as number)
    const bad = diffs.some((d) => d > 0.5 + 1e-9) || p.games !== n
    lines.push(
      `${bad ? 'FAIL' : 'ok  '} player ${String(p.playerId).padStart(2)}: ${p.games} games (py ${n}); off/def/pos/ovr ` +
        `${p.main.offence}/${p.main.defence}/${p.main.possession}/${p.main.overall} ` +
        `(py ${off}/${def}/${pos}/${ovr1}), largest gap ${Math.max(...diffs).toFixed(2)}`,
    )
    if (bad) ok = false
  }

  // The star table, share by share.
  for (const [share, want] of Object.entries(PARITY.stars)) {
    const r = { ...recipe, gameScorePartsShare: Number(share) }
    const t = starTable(scoreTitle(rows, 'nhl27', r))
    const got = [
      Math.round(pct(t.firstD, t.games)),
      Math.round(pct(t.firstC, t.games)),
      Math.round(pct(t.firstW, t.games)),
      Math.round(pct(t.allD, t.stars)),
      t.big,
      t.missed,
    ]
    const same = got.every((g, i) => g === want[i])
    lines.push(`${same ? 'ok  ' : 'FAIL'} share ${share}: ${got.join(' ')} (py ${want.join(' ')})`)
    if (!same) ok = false
  }
  return { ok, lines, worst }
}

// ─── The open choices (rules in README.md) ──────────────────────────────────────

type Mix = SkillRecipe['overallMix']

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length

function correlation(a: readonly number[], b: readonly number[]): number {
  const ma = mean(a)
  const mb = mean(b)
  let sab = 0
  let saa = 0
  let sbb = 0
  a.forEach((x, i) => {
    const y = b[i] as number
    sab += (x - ma) * (y - mb)
    saa += (x - ma) ** 2
    sbb += (y - mb) ** 2
  })
  return sab / Math.sqrt(saa * sbb)
}

function ranksOf(xs: readonly number[]): number[] {
  const order = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0])
  const out: number[] = []
  order.forEach(([, i], r) => (out[i] = r + 1))
  return out
}

const spearman = (a: readonly number[], b: readonly number[]): number =>
  correlation(ranksOf(a), ranksOf(b))

function byPlayer(games: readonly CountedGame[]): Map<number, CountedGame[]> {
  const m = new Map<number, CountedGame[]>()
  for (const g of games) m.set(g.playerId, [...(m.get(g.playerId) ?? []), g])
  return m
}

const mixed = (g: CountedGame, mix: Mix): number => {
  const m = mix[g.position]
  return m.offence * g.offence + m.defence * g.defence + m.possession * g.possession
}

/** Report rules: members only, the games on a borrowed account left out. */
const reportKeep =
  (names: Names) =>
  (r: Row): boolean =>
    names.member.has(r.pid) && !isLeftOut(r)

function regularGames(scored: readonly Scored[], names: Names): Map<number, CountedGame[]> {
  const all = byPlayer(countedGames(scored, reportKeep(names)))
  return new Map([...all].filter(([, g]) => g.length >= 20))
}

interface HalfWeightResult {
  rows: { halfWeightGames: number | null; error: number; pairs: number }[]
  chosen: number | null
}

function testHalfWeight(rows: readonly Row[], names: Names, base: SkillRecipe): HalfWeightResult {
  const regulars = regularGames(scoreTitle(rows, 'nhl27', base), names)
  const out: HalfWeightResult['rows'] = []
  for (const h of [null, 30, 60, 120]) {
    const recipe = fast({ ...base, halfWeightGames: h })
    const errors: number[] = []
    for (const games of regulars.values()) {
      for (let c = 20; c + 10 <= games.length; c += 10) {
        const main = computeOveralls(games.slice(0, c), recipe)[0]?.main
        if (main === undefined || main === null) continue
        const predicted = (main.overall - recipe.scale.centre) / recipe.scale.perStep
        const actual = mean(games.slice(c, c + 10).map((g) => mixed(g, base.overallMix)))
        errors.push(Math.abs(predicted - actual))
      }
    }
    out.push({ halfWeightGames: h, error: mean(errors), pairs: errors.length })
  }
  const keep = out.find((r) => r.halfWeightGames === 60) as HalfWeightResult['rows'][number]
  const better = out
    .filter((r) => r.halfWeightGames !== 60 && r.error < keep.error * 0.98)
    .sort((a, b) => a.error - b.error)[0]
  return { rows: out, chosen: (better ?? keep).halfWeightGames }
}

const PARTS_ORDER = ['offence', 'defence', 'possession'] as const

function mixVariants(base: Mix): { name: string; mix: Mix }[] {
  const third = { offence: 1 / 3, defence: 1 / 3, possession: 1 / 3 }
  const out = [
    { name: 'draft', mix: base },
    { name: 'equal thirds', mix: { C: third, W: third, D: third } },
  ]
  for (const from of PARTS_ORDER) {
    for (const to of PARTS_ORDER) {
      if (from === to) continue
      const shift = (m: Mix['C']): Mix['C'] => ({ ...m, [from]: m[from] - 0.1, [to]: m[to] + 0.1 })
      out.push({
        name: `0.10 from ${from} to ${to}`,
        mix: { C: shift(base.C), W: shift(base.W), D: shift(base.D) },
      })
    }
  }
  return out
}

interface MixResult {
  rows: { name: string; goalDifference: number; oddEven: number; gainGd: number; gainOe: number }[]
  chosen: string
}

function testMix(rows: readonly Row[], names: Names, base: SkillRecipe): MixResult {
  const both = [...scoreTitle(rows, 'nhl27', base), ...scoreTitle(rows, 'nhl26', base)]
  const regulars = regularGames(scoreTitle(rows, 'nhl27', base), names)
  const games = new Map<number, Scored[]>()
  for (const s of both) games.set(s.row.mid, [...(games.get(s.row.mid) ?? []), s])
  const results = mixVariants(base.overallMix).map(({ name, mix }) => {
    const x: number[] = []
    const gd: number[] = []
    for (const list of games.values()) {
      const us = list.filter((s) => s.row.side === 'us')
      const opp = list.filter((s) => s.row.side === 'opp')
      if (us.length < 4 || opp.length < 4) continue
      const value = (s: Scored): number => mixed({ ...s.parts, playerId: 0, matchId: 0 }, mix)
      x.push(mean(us.map(value)) - mean(opp.map(value)))
      gd.push((us[0] as Scored).row.sf - (us[0] as Scored).row.sa)
    }
    const recipe = fast({
      ...base,
      overallMix: mix,
      halfWeightGames: null,
      minGames: { position: 1, main: 1 },
    })
    const halves: [CountedGame[], CountedGame[]] = [[], []]
    for (const g of regulars.values()) g.forEach((game, i) => halves[i % 2]?.push(game))
    const value = (h: CountedGame[]): number[] =>
      computeOveralls(h, recipe)
        .sort((a, b) => a.playerId - b.playerId)
        .map((p) => p.main?.overall ?? Number.NaN)
    return {
      name,
      goalDifference: correlation(x, gd),
      oddEven: spearman(value(halves[0]), value(halves[1])),
    }
  })
  const draft = results[0] as (typeof results)[number]
  const scored = results.map((r) => ({
    ...r,
    gainGd: r.goalDifference - draft.goalDifference,
    gainOe: r.oddEven - draft.oddEven,
  }))
  const winner = scored
    .filter((r) => r.name !== 'draft' && r.gainGd >= 0.05 - 1e-9 && r.gainOe >= 0.05 - 1e-9)
    .sort((a, b) => Math.min(b.gainGd, b.gainOe) - Math.min(a.gainGd, a.gainOe))[0]
  return { rows: scored, chosen: winner?.name ?? 'draft' }
}

interface ShareResult {
  rows: { share: number; title: string; table: StarTable }[]
  passes: Record<string, boolean>
  chosen: number | null
}

function testShare(rows: readonly Row[], base: SkillRecipe): ShareResult {
  const out: ShareResult['rows'] = []
  for (const share of [0, 0.2, 0.3, 0.4]) {
    for (const title of ['nhl27', 'nhl26']) {
      const table = starTable(scoreTitle(rows, title, { ...base, gameScorePartsShare: share }))
      out.push({ share, title, table })
    }
  }
  const at = (share: number, title: string): StarTable =>
    (out.find((r) => r.share === share && r.title === title) as ShareResult['rows'][number]).table
  const passes: Record<string, boolean> = {}
  for (const share of [0.2, 0.3, 0.4]) {
    const a = at(share, 'nhl27')
    passes[String(share)] =
      a.missed === 0 && at(share, 'nhl26').missed === 0 && pct(a.allD, a.stars) >= 25
  }
  const ok = Object.entries(passes)
    .filter(([, v]) => v)
    .map(([k]) => Number(k))
  const chosen = ok.length > 1 ? 0.3 : (ok[0] ?? null)
  return { rows: out, passes, chosen: chosen !== null && ok.includes(chosen) ? chosen : null }
}

interface ConstantsResult {
  rows: {
    name: string
    overall: Record<string, number>
    order: number[]
    sameOrder: boolean
    largestMove: number
    firstStarsD: number
    missed: number
  }[]
}

function testConstants(rows: readonly Row[], names: Names, base: SkillRecipe): ConstantsResult {
  const half = (v: number): SkillRecipe['passPct'] => ({
    addCompleted: base.passPct.addCompleted * v,
    addAttempts: base.passPct.addAttempts * v,
  })
  const variants: [string, SkillRecipe][] = [
    ['draft (cap 3)', base],
    ['cap 2.5', { ...base, cap: 2.5 }],
    ['cap 4', { ...base, cap: 4 }],
    [
      'constants halved',
      {
        ...base,
        passPct: half(0.5),
        giveaways: {
          add: base.giveaways.add * 0.5,
          addPossessionSeconds: base.giveaways.addPossessionSeconds * 0.5,
        },
      },
    ],
    [
      'constants doubled',
      {
        ...base,
        passPct: half(2),
        giveaways: {
          add: base.giveaways.add * 2,
          addPossessionSeconds: base.giveaways.addPossessionSeconds * 2,
        },
      },
    ],
  ]
  const results = variants.map(([name, recipe]) => {
    const r = fast({ ...recipe, halfWeightGames: null })
    const scored = scoreTitle(rows, 'nhl27', r)
    const regulars = [...regularGames(scored, names)].flatMap(([, g]) => g)
    const out = computeOveralls(regulars, r).filter((p) => p.main !== null)
    const table = starTable(scored)
    return {
      name,
      overall: Object.fromEntries(out.map((p) => [String(p.playerId), p.main?.overall ?? 0])),
      order: out.map((p) => p.playerId),
      sameOrder: true,
      largestMove: 0,
      firstStarsD: pct(table.firstD, table.games),
      missed: table.missed,
    }
  })
  const draft = results[0] as (typeof results)[number]
  for (const r of results) {
    r.sameOrder = r.order.join() === draft.order.join()
    r.largestMove = Math.max(
      ...Object.keys(draft.overall).map((k) =>
        Math.abs((r.overall[k] ?? 0) - (draft.overall[k] ?? 0)),
      ),
    )
  }
  return { rows: results }
}

// ─── The three stars as the site picks them ─────────────────────────────────────

/** Today's goalie score. The export lacks desperation saves, breakaway saves, penalty-shot saves and pokechecks (0 here). */
function goalieScore(r: Row, won: boolean): number {
  const saves = r.saves ?? 0
  const sa = r.sha ?? 0
  const svPct = sa > 0 ? saves / sa : 0
  const volume = Math.min(1, sa / 15)
  return saves * 0.2 + svPct * 15 * volume - (r.ga ?? 0) * 0.8 + (won ? 1 : 0)
}

const hasActivity = (r: Row): boolean =>
  r.isGoalie
    ? (r.saves ?? 0) > 0 || (r.ga ?? 0) > 0 || (r.sha ?? 0) > 0
    : r.goals > 0 ||
      r.assists > 0 ||
      r.pm !== 0 ||
      r.shots > 0 ||
      r.hits > 0 ||
      r.ic > 0 ||
      r.bs > 0 ||
      r.tk > 0 ||
      r.gv > 0 ||
      r.fw > 0 ||
      r.fl > 0 ||
      r.pd > 0 ||
      r.pim > 0

interface Star {
  key: string
  name: string
  position: string
  side: 'us' | 'opp'
  statLine: string
  score: number
}

interface GameStars {
  mid: number
  t: number
  sf: number
  sa: number
  old: Star[]
  next: Star[]
}

function positionLetter(r: Row): string {
  if (r.isGoalie) return 'G'
  return r.position === 'center'
    ? 'C'
    : r.position === 'defenseMen'
      ? 'D'
      : r.position === ''
        ? '?'
        : 'W'
}

function siteStars(
  rows: readonly Row[],
  names: Names,
  slug: string,
  scored: readonly Scored[],
): GameStars[] {
  const newScore = new Map(scored.map((s) => [s.row.idx, s.score]))
  const games = new Map<number, Row[]>()
  for (const r of rows) {
    if (r.slug !== slug || r.mode !== '6s' || r.result === 'DNF' || !hasActivity(r)) continue
    games.set(r.mid, [...(games.get(r.mid) ?? []), r])
  }
  const pick = (list: Row[], score: (r: Row) => number): Star[] =>
    list
      .map((r) => ({ r, score: score(r) }))
      .filter(({ r }) => !r.isGoalie || ((r.sha ?? 0) > 0 && (r.saves ?? 0) / (r.sha ?? 1) >= 0.9))
      .sort((a, b) => b.score - a.score || a.r.idx - b.r.idx)
      .slice(0, 3)
      .map(({ r, score: sc }) => ({
        key: `${r.side}:${r.pid}`,
        name:
          r.side === 'us'
            ? (names.name.get(r.pid) ?? `player ${r.pid}`)
            : `Opponent ${positionLetter(r)}`,
        position: positionLetter(r),
        side: r.side,
        statLine: r.isGoalie
          ? `${r.saves ?? 0} saves, ${r.ga ?? 0} goals against`
          : `${r.goals} G ${r.assists} A`,
        score: sc,
      }))
  return [...games.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([mid, list]) => {
      const first = list[0] as Row
      const old = (r: Row): number => {
        const won = r.sf > r.sa
        return r.isGoalie ? goalieScore(r, won) : todaySkaterScore(toLine(r), won)
      }
      return {
        mid,
        t: first.t,
        sf: list.find((r) => r.side === 'us')?.sf ?? first.sa,
        sa: list.find((r) => r.side === 'us')?.sa ?? first.sf,
        old: pick(list, old),
        next: pick(list, (r) => newScore.get(r.idx) ?? old(r)),
      }
    })
}

const sameStars = (a: Star[], b: Star[]): boolean =>
  [...a.map((s) => s.key)].sort().join() === [...b.map((s) => s.key)].sort().join()

interface StarCounts {
  firstOld: number
  firstNew: number
  allOld: number
  allNew: number
}

function countStars(games: readonly GameStars[]): Map<string, StarCounts & { label: string }> {
  const out = new Map<string, StarCounts & { label: string }>()
  const get = (s: Star): StarCounts & { label: string } => {
    const label = s.side === 'us' ? s.name : `Opponents, ${s.position}`
    const key = s.side === 'us' ? s.key : `opp:${s.position}`
    let e = out.get(key)
    if (e === undefined) {
      e = { label, firstOld: 0, firstNew: 0, allOld: 0, allNew: 0 }
      out.set(key, e)
    }
    return e
  }
  for (const g of games) {
    g.old.forEach((s, i) => {
      get(s).allOld++
      if (i === 0) get(s).firstOld++
    })
    g.next.forEach((s, i) => {
      get(s).allNew++
      if (i === 0) get(s).firstNew++
    })
  }
  return out
}

function shareD(games: readonly GameStars[], which: 'old' | 'next', mineOnly: boolean): number {
  const stars = games.flatMap((g) => g[which]).filter((s) => !mineOnly || s.side === 'us')
  return pct(stars.filter((s) => s.position === 'D').length, stars.length)
}

// ─── The report ─────────────────────────────────────────────────────────────────

const esc = (s: string | number): string =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  )
const f1 = (x: number): string => x.toFixed(1)
const f2 = (x: number): string => x.toFixed(2)
const pc0 = (x: number): string => `${Math.round(x)}%`
const signed = (x: number): string => (x > 0 ? `+${x}` : String(x))

function table(head: string[], body: (string | number)[][], cls = ''): string {
  const th = head.map((h) => `<th>${h}</th>`).join('')
  const tr = body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')
  return `<div class="scroll"><table class="${cls}"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`
}

const dateOf = (t: number): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Edmonton',
    month: 'short',
    day: 'numeric',
  }).format(new Date(t * 1000))

interface Ranking {
  title: string
  label: string
  players: (PlayerOverall & { name: string })[]
}

function rankingTable(r: Ranking, recipe: SkillRecipe): string {
  const ranked = r.players.filter((p) => p.main !== null)
  const shared = new Set(
    ranked
      .filter((p, _, all) => all.filter((q) => q.rank === p.rank).length > 1)
      .map((p) => p.rank),
  )
  const span = recipe.scale.max - recipe.scale.min
  const body = ranked.map((p) => {
    const m = p.main as NonNullable<PlayerOverall['main']>
    const positions = p.positions
      .map((x) =>
        x.numbers === null
          ? `<span class="muted">${x.position}: ${x.games} ${x.games === 1 ? 'game' : 'games'}, too few</span>`
          : `${x.position} <b>${f1(x.numbers.overall)}</b> <span class="muted">(${x.games} g)</span>`,
      )
      .join('<br>')
    return [
      `<b>${p.rank}</b>${shared.has(p.rank) ? ' <span class="tag">tied</span>' : ''}`,
      esc(p.name),
      `<b class="big">${f1(m.overall)}</b><div class="bar"><i style="width:${((m.overall - recipe.scale.min) / span) * 100}%"></i></div>`,
      f1(m.offence),
      f1(m.defence),
      f1(m.possession),
      positions,
      p.games,
    ]
  })
  const rest = r.players.filter((p) => p.main === null)
  return (
    `<h3>${esc(r.label)}</h3>` +
    (body.length > 0
      ? table(
          ['Rank', 'Player', 'Overall', 'Offence', 'Defence', 'Possession', 'By position', 'Games'],
          body,
        )
      : '<p>Nobody has 20 games yet.</p>') +
    (rest.length > 0
      ? `<p class="muted">Not ranked yet (under ${recipe.minGames.main} games): ${rest
          .map((p) => `${esc(p.name)} ${p.games} of ${recipe.minGames.main}`)
          .join(', ')}.</p>`
      : '')
  )
}

function starLine(s: Star, i: number): string {
  return `<li><span class="n">${i + 1}</span> <b>${esc(s.name)}</b> <span class="muted">${s.position} · ${esc(s.statLine)} · ${f1(s.score)}</span></li>`
}

function gameBlock(g: GameStars): string {
  const set = sameStars(g.old, g.next)
  const order = g.old.map((s) => s.key).join() === g.next.map((s) => s.key).join()
  const tag = !set
    ? '<span class="tag red">stars changed</span>'
    : order
      ? ''
      : '<span class="tag">same stars, new order</span>'
  return `<div class="game${set ? '' : ' changed'}"><div class="gh"><b>Game ${g.mid}</b> · ${dateOf(g.t)} · ${g.sf > g.sa ? 'W' : 'L'} ${g.sf}-${g.sa} ${tag}</div>
<div class="two"><div><div class="muted">Old stars</div><ul>${g.old.map(starLine).join('')}</ul></div>
<div><div class="muted">New stars</div><ul>${g.next.map(starLine).join('')}</ul></div></div></div>`
}

function starCountTable(games: readonly GameStars[]): string {
  const counts = [...countStars(games).values()]
    .filter((c) => c.allOld + c.allNew >= 4)
    .sort((a, b) => b.allNew - a.allNew)
  return table(
    ['Who', 'First stars: old → new', 'All stars: old → new', 'Change'],
    counts.map((c) => [
      esc(c.label),
      `${c.firstOld} → ${c.firstNew}`,
      `${c.allOld} → ${c.allNew}`,
      `<b class="${c.allNew > c.allOld ? 'up' : c.allNew < c.allOld ? 'down' : ''}">${signed(c.allNew - c.allOld)}</b>`,
    ]),
  )
}

interface Ctx {
  recipe: SkillRecipe
  half: HalfWeightResult
  mix: MixResult
  share: ShareResult
  constants: ConstantsResult
  rankings: Ranking[]
  last30: GameStars[]
  season: Record<string, GameStars[]>
  shareRule: Record<string, StarTable>
  parity: { worst: number }
  nGames: number
  lender: string
  borrowed: string
  players: Record<string, number>
}

function renderReport(c: Ctx): string {
  const changedSet = c.last30.filter((g) => !sameStars(g.old, g.next)).length
  const changedFirst = c.last30.filter((g) => g.old[0]?.key !== g.next[0]?.key).length
  const s27 = c.season.nhl27 as GameStars[]
  const dOld = shareD(s27, 'old', false)
  const dNew = shareD(s27, 'next', false)
  const top = (c.rankings[0] as Ranking).players.filter((p) => p.rank === 1)
  const top27 = (c.rankings[0] as Ranking).players.filter((p) => p.main !== null)

  const halfName = (h: number | null): string => (h === null ? 'none' : `${h} games`)
  const shareRows = c.share.rows.map((r) => [
    r.share === 0 ? '0% (today)' : pc0(r.share * 100),
    r.title === 'nhl27' ? 'NHL 27' : 'NHL 26',
    pc0(pct(r.table.firstD, r.table.games)),
    `${pct(r.table.allD, r.table.stars).toFixed(1)}%`,
    r.table.big,
    r.table.missed,
  ])
  const playerLabel = (id: string): string => `player ${id}`

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Player Overall: the recipe report</title>
<style>
:root{--bg:#0a0a0b;--panel:#141417;--line:#2a2a30;--text:#ececf0;--muted:#9a9aa6;--red:#e11d2e;--green:#3ecf8e}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:980px;margin:0 auto;padding:20px 14px 60px}
h1{font-size:26px;margin:8px 0 4px;letter-spacing:.02em;text-transform:uppercase}
h1 span{color:var(--red)}
h2{font-size:20px;margin:40px 0 8px;padding-left:10px;border-left:4px solid var(--red);text-transform:uppercase;letter-spacing:.04em}
h3{font-size:17px;margin:22px 0 6px}
p,li{max-width:70ch}
.muted{color:var(--muted)}
.lead{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--red);padding:12px 14px;margin:14px 0}
.lead li{margin:4px 0}
.scroll{overflow-x:auto;margin:8px 0;border:1px solid var(--line);background:var(--panel)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:15px}
th{text-align:left;color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.05em;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
tr:last-child td{border-bottom:0}
.big{font-size:19px}
.bar{height:5px;background:#26262c;margin-top:4px;min-width:90px}.bar i{display:block;height:5px;background:var(--red)}
.tag{display:inline-block;font-size:11px;text-transform:uppercase;letter-spacing:.05em;border:1px solid var(--line);padding:0 6px;color:var(--muted)}
.tag.red{border-color:var(--red);color:var(--red)}
.game{background:var(--panel);border:1px solid var(--line);margin:10px 0;padding:10px 12px}
.game.changed{border-left:4px solid var(--red)}
.gh{margin-bottom:6px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:620px){.two{grid-template-columns:1fr}}
ul{margin:4px 0;padding-left:0;list-style:none}
li .n{display:inline-block;width:18px;color:var(--red);font-weight:700}
.up{color:var(--green)}.down{color:var(--red)}
.pass{color:var(--green)}.fail{color:var(--red)}
code{background:#1d1d22;padding:1px 5px}
</style></head><body><main>
<h1>Player <span>Overall</span>: the recipe report</h1>
<p class="muted">Made from ${c.nGames} finished 6s games (NHL 26 and NHL 27). Recipe: ${esc(c.recipe.key)} with the results of section 4 (half-weight: ${halfName(c.half.chosen)}). Nothing on the site has changed.</p>

<div class="lead"><b>In short</b><ul>
<li>The Overall ranks our members. 70 means "the same as the average opponent in that position". The scale runs from 40 to 99.</li>
<li>${top27.length > 0 ? `In NHL 27 the first rank is shared by ${top.map((p) => esc(p.name)).join(' and ')}. A shared rank means the numbers are too close to call.` : 'Nobody has enough NHL 27 games yet.'}</li>
<li>In the last 30 NHL 27 games the three stars change in <b>${changedSet}</b> games. The first star changes in <b>${changedFirst}</b>.</li>
<li>Defencemen get <b>${pc0(dOld)}</b> of the stars today and <b>${pc0(dNew)}</b> with the new game score (NHL 27, all finished 6s games).</li>
<li>Three choices were left open. Fixed rules settled them: half-weight <b>${halfName(c.half.chosen)}</b>, Overall mix <b>${esc(c.mix.chosen)}</b>, parts share in the game score <b>${c.share.chosen === null ? 'none passes' : pc0(c.share.chosen * 100)}</b>.</li>
</ul></div>

<h2>1. The ranking</h2>
<p>Only games with 20 or more minutes count, and only for members. Games 3413 to 3420 (${esc(c.borrowed)} played on ${esc(c.lender)}'s account) are left out. A player needs 20 games for a rank and 10 games for a position number. Players with the same rank are too close to call: we are not 80% sure that the lower one is really lower.${c.half.chosen === null ? ' Old and new games of a title count the same.' : ''}</p>
${c.rankings.map((r) => rankingTable(r, c.recipe)).join('')}

<h2>2. The last 30 games: old stars and new stars</h2>
<p>Old stars use today's game score. New stars use the new one: today's formula, corrected by the three parts (${pc0(c.recipe.gameScorePartsShare * 100)} parts). Goalies keep today's formula in both. The star needs a goalie save % of .900 or better, as today. ${changedSet} of 30 games have different stars (the first star differs in ${changedFirst}). Each line shows the position, the goals and assists, and the score.</p>
${c.last30.slice().reverse().map(gameBlock).join('')}

<h2>3. Who gains stars and who loses them</h2>
<p>All finished NHL 27 6s games (${s27.length}). Players with fewer than 4 stars in total are not listed.</p>
${starCountTable(s27)}
<p>Stars that go to defencemen, all players of both teams: today <b>${pc0(dOld)}</b>, new <b>${pc0(dNew)}</b>. Our own players only: today <b>${pc0(shareD(s27, 'old', true))}</b>, new <b>${pc0(shareD(s27, 'next', true))}</b>.</p>
<p class="muted">Same test on the star rule's own basis (counted skaters only, 20 or more minutes): defencemen get ${pc0(pct((c.shareRule.nhl27 as StarTable).allD, (c.shareRule.nhl27 as StarTable).stars))} of all three stars in NHL 27 and ${pc0(pct((c.shareRule.nhl26 as StarTable).allD, (c.shareRule.nhl26 as StarTable).stars))} in NHL 26. Defencemen are about 38% of the lines. They are not meant to reach that share: the stars reward the big night, and the Overall is where a defenceman is judged fairly.</p>
<h3>NHL 26</h3>
${starCountTable(c.season.nhl26 as GameStars[])}

<h2>4. The open choices and what the rules gave</h2>
<p>The rules were fixed before the tests ran (see <code>docs/planning/overall/README.md</code>). The sample is small, so the rule keeps the draft unless another option is clearly better.</p>

<h3>Half-weight (how fast old games fade)</h3>
<p>For each regular, the Overall from his earlier games predicts the average of his next 10 games. A smaller error is better. Rule: keep 60 games unless another is more than 2% better.</p>
${table(
  ['Games until a game counts half', 'Mean error (Overall points)', 'Predictions'],
  c.half.rows.map((r) => [
    halfName(r.halfWeightGames),
    f2(r.error * c.recipe.scale.perStep),
    r.pairs,
  ]),
)}
<p><b>Result: ${halfName(c.half.chosen)}.</b></p>

<h3>Overall mix (offence / defence / possession)</h3>
<p>Two numbers per mix: how well the team's mean Overall tracks the goal difference of a game (higher is better) and whether a player's odd and even games give the same order (higher is better). Rule: keep the draft unless another mix is better by 0.05 or more in both.</p>
${table(
  ['Mix', 'Link with goal difference', 'Odd/even order', 'Gain, goal difference', 'Gain, odd/even'],
  c.mix.rows.map((r) => [
    esc(r.name),
    f2(r.goalDifference),
    f2(r.oddEven),
    signed(Number(f2(r.gainGd))),
    signed(Number(f2(r.gainOe))),
  ]),
)}
<p><b>Result: ${esc(c.mix.chosen)}.</b></p>

<h3>How much of the game score comes from the parts</h3>
<p>Big night = 4 or more goals, or 6 or more points. Stars are picked among counted skaters. A share passes when no big night misses the stars in either title and defencemen get 25% or more of all stars in NHL 27.</p>
${table(['Parts share', 'Title', 'First stars to D', 'All stars to D', 'Big nights', 'Big nights that miss the stars'], shareRows)}
<p>${Object.entries(c.share.passes)
    .map(
      ([k, v]) =>
        `${pc0(Number(k) * 100)}: <b class="${v ? 'pass' : 'fail'}">${v ? 'passes' : 'fails'}</b>`,
    )
    .join(' · ')}</p>
<p><b>Result: ${c.share.chosen === null ? 'none passes, stop and ask' : pc0(c.share.chosen * 100)}.</b></p>

<h3>The cap and the small constants</h3>
<p>Rule: keep the draft. The table shows what moves in NHL 27 (regulars, no half-weight). "Largest move" is the biggest change of any regular's Overall.</p>
${table(
  ['Variant', 'Same order of regulars?', 'Largest move', 'First stars to D', 'Big nights missed'],
  c.constants.rows.map((r) => [
    esc(r.name),
    r.sameOrder ? 'yes' : '<b class="fail">no</b>',
    f2(r.largestMove),
    pc0(r.firstStarsD),
    r.missed,
  ]),
)}

<h2>5. What we are not sure of</h2>
<ul>
<li><b>Few regulars.</b> Only ${top27.length} ${top27.length === 1 ? 'member has' : 'members have'} 20 or more NHL 27 games. Read the order as a guide, not as a result.</li>
<li><b>Same games for choosing and testing.</b> The star rule was chosen on the same games that test it. It may look better here than it will on new games.</li>
<li><b>Offence settles slowly.</b> In the design test, Possession needed about 7 games to become steady, Defence about 23 and Offence about 70. A player's offence number can still move after 20 games.</li>
<li><b>Possession may show a role.</b> A player who carries the puck passes more. Part of the number can be the role, not the skill.</li>
<li><b>EA's own ratings are inside.</b> EA offence is 35% of Offence and EA defence is 50% of Defence. We do not know how EA makes them.</li>
<li><b>Goalies in the star lists are approximate.</b> The export has no desperation saves, breakaway saves, penalty-shot saves or pokechecks, so goalie scores here are a little low. This affects old and new stars the same way.</li>
<li><b>The last 30 games are a small sample.</b> They show what the change looks like, not how often it will happen.</li>
<li><b>Borrowed account.</b> Games 3413 to 3420 are left out of ${esc(c.lender)}'s number. Their effect on the ranking was 0.1 point in the design test.</li>
<li><b>NHL 26 has a smaller comparison group</b> (about 106 centres, 185 defencemen, 189 wingers against 177, 317 and 328 in NHL 27). Its numbers are less steady.</li>
</ul>
<p class="muted">Check: this lab gives the same numbers as the first test scripts (<code>parts.py</code> and <code>parts2.py</code>). The largest gap in any regular's Overall is ${f2(c.parity.worst)} points (limit 0.5), and the star tables are equal.</p>
</main></body></html>
`
}

// ─── Main ───────────────────────────────────────────────────────────────────────

const args = process.argv.slice(2)
const files = args.filter((a) => !a.startsWith('--'))
if (files.length < 2) {
  console.error('usage: node lab.ts <rows.csv> <names.csv> [--check]')
  process.exit(2)
}
const rows = readRows(files[0] as string)
const names = readNames(files[1] as string)

const parity = runParity(rows)
console.log(parity.lines.join('\n'))
if (!parity.ok) {
  console.log('parity FAILED')
  process.exit(1)
}
console.log(
  `parity OK (largest Overall gap to parts2.py ${parity.worst.toFixed(2)}, limit 0.5; ` +
    'the whole-number columns of parts.py are rounded, so their gaps up to 0.5 are rounding)',
)
if (args.includes('--check')) process.exit(0)

const base = DRAFT_RECIPE
const half = testHalfWeight(rows, names, base)
console.log('half-weight', JSON.stringify(half))
const mix = testMix(rows, names, base)
console.log(
  'mix',
  JSON.stringify(
    mix.rows.map((r) => [r.name, +r.goalDifference.toFixed(3), +r.oddEven.toFixed(3)]),
  ),
  mix.chosen,
)
const share = testShare(rows, base)
console.log('share passes', JSON.stringify(share.passes), 'chosen', share.chosen)
if (share.chosen === null) {
  console.log('No parts share passes the star rule. Stop and ask the Lead.')
  process.exit(3)
}
const constants = testConstants(rows, names, base)
console.log(
  'constants',
  JSON.stringify(constants.rows.map((r) => [r.name, r.sameOrder, +r.largestMove.toFixed(2)])),
)

const chosenMix =
  mixVariants(base.overallMix).find((v) => v.name === mix.chosen)?.mix ?? base.overallMix
const FINAL: SkillRecipe = {
  ...base,
  halfWeightGames: half.chosen,
  overallMix: chosenMix,
  gameScorePartsShare: share.chosen,
}

const rankings: Ranking[] = []
const season: Record<string, GameStars[]> = {}
const shareRule: Record<string, StarTable> = {}
let last30: GameStars[] = []
for (const [title, label] of [
  ['nhl27', 'NHL 27'],
  ['nhl26', 'NHL 26'],
] as const) {
  const scored = scoreTitle(rows, title, FINAL)
  shareRule[title] = starTable(scored)
  const overalls = computeOveralls(countedGames(scored, reportKeep(names)), FINAL)
  rankings.push({
    title,
    label: `${label}: members`,
    players: overalls.map((p) => ({
      ...p,
      name: names.name.get(String(p.playerId)) ?? `player ${p.playerId}`,
    })),
  })
  season[title] = siteStars(rows, names, title, scored)
  if (title === 'nhl27') last30 = (season[title] as GameStars[]).slice(-30)
}

const nGames = new Set(rows.filter((r) => r.mode === '6s' && r.result !== 'DNF').map((r) => r.mid))
  .size
const ctx: Ctx = {
  recipe: FINAL,
  half,
  mix,
  share,
  constants,
  rankings,
  last30,
  season,
  shareRule,
  parity: { worst: parity.worst },
  nGames,
  lender: names.name.get('5') ?? 'player 5',
  borrowed: names.name.get('2') ?? 'player 2',
  players: Object.fromEntries(
    rankings.flatMap((r) => r.players.map((p) => [String(p.playerId), p.games])),
  ),
}
writeFileSync(join(HERE, 'report.html'), renderReport(ctx))

const s27 = season.nhl27 as GameStars[]
const results = {
  recipe: {
    key: FINAL.key,
    halfWeightGames: FINAL.halfWeightGames,
    overallMix: FINAL.overallMix,
    gameScorePartsShare: FINAL.gameScorePartsShare,
  },
  parity: { worstOverallGap: parity.worst },
  choices: {
    halfWeight: half,
    overallMix: mix,
    partsShare: { rows: share.rows, passes: share.passes, chosen: share.chosen },
    constants: constants.rows,
  },
  ranking: Object.fromEntries(
    rankings.map((r) => [
      r.title,
      r.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        games: p.games,
        rank: p.rank,
        main: p.main,
        positions: p.positions,
      })),
    ]),
  ),
  stars: {
    last30: {
      changedSet: last30.filter((g) => !sameStars(g.old, g.next)).length,
      changedFirst: last30.filter((g) => g.old[0]?.key !== g.next[0]?.key).length,
      games: last30.map((g) => ({
        matchId: g.mid,
        old: g.old.map((s) => `${s.name} ${s.position} ${s.statLine} ${s.score.toFixed(2)}`),
        next: g.next.map((s) => `${s.name} ${s.position} ${s.statLine} ${s.score.toFixed(2)}`),
        changed: !sameStars(g.old, g.next),
      })),
    },
    nhl27: {
      games: s27.length,
      shareToDOld: shareD(s27, 'old', false),
      shareToDNew: shareD(s27, 'next', false),
      ourShareToDOld: shareD(s27, 'old', true),
      ourShareToDNew: shareD(s27, 'next', true),
    },
    starRuleBasis: Object.fromEntries(
      Object.entries(shareRule).map(([k, t]) => [
        k,
        { ...t, shareAllStarsToD: pct(t.allD, t.stars) },
      ]),
    ),
    perPlayer: Object.fromEntries(
      Object.entries(season).map(([k, g]) => [
        k,
        [...countStars(g).entries()].map(([id, c]) => ({ id, ...c })),
      ]),
    ),
  },
}
writeFileSync(join(HERE, 'results.json'), JSON.stringify(results, null, 1))
console.log('wrote report.html and results.json')
