import type {
  ClubGroupNorm,
  CountedGame,
  DealTerms,
  FoPressLevel,
  ForwardSlot,
  GoalStatus,
  OwnStats,
  PositionGroup,
  PositionSplit,
  TeamRecordSplit,
} from '@eanhl/db/front-office'
import { formatUsdShort } from '../checks.ts'

/**
 * The player dossier (talk v3): what a character knows about the player it talks with. A pure
 * function from a data bundle to Markdown. Urgent facts first (his deal, the talk, his goals, his
 * conduct, his last games), background below (this season against his career, his games by
 * position against the club's norm per position, the team's record with and without him, the
 * storylines and claims of the bot memory, the press). The text has a hard size limit: a part
 * that does not fit is cut from the bottom, so the urgent part always stays.
 *
 * Nothing private goes in: no fair deal, no limit of Ray, no other player's talk. Every number in
 * it is the player's own, the club's public record, or a deal that was said in the thread. Ray,
 * Sully and Hal read the same dossier, so it must be safe for Sully (he must not learn what Ray is
 * willing to do).
 */

/** The hard size limit of a dossier, in tokens (about `CHARS_PER_TOKEN` characters each). */
export const DOSSIER_MAX_TOKENS = 1500
/** A cautious count: real English prose is nearer 4 characters a token. */
export const CHARS_PER_TOKEN = 3.5
export const DOSSIER_MAX_CHARS = Math.floor(DOSSIER_MAX_TOKENS * CHARS_PER_TOKEN)

/** A rough token count of a text (the same rule the size limit uses). */
export function roughTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

export interface DossierGoal {
  /** Plain words: "points a game, target 1.5, over 8 games". */
  text: string
  status: GoalStatus
  setter: string
}

export interface DossierBundle {
  player: { name: string; pressLevel: FoPressLevel }
  season: { label: string; deadlineText: string | null }
  /** His approved deal; null when he has none. */
  deal: {
    contractType: string
    capHit: number
    lengthYears: number
    /** Seasons left, this one included; null when it cannot be worked out. */
    seasonsLeft: number | null
  } | null
  talk: {
    mode: 'self' | 'agent'
    /** Messages of the player so far that Ray answered. */
    turns: number
    /** The deals on the table (said in the thread). */
    table: DealTerms[]
    /** A term sheet is waiting for his Accept. */
    sheetOpen: DealTerms | null
    /** His latest ask (said in the thread). */
    latestAsk: { capHit: number; seasons?: number } | null
    finalGiven: boolean
    /** Rude messages so far in this talk (the screen's grade), for the conduct line. */
    rudeMessages: number
  }
  goals: DossierGoal[]
  /** His most recent counted games, newest first (at most 5 are shown). */
  lastGames: CountedGame[]
  /** This season against his career line; null with too few games. */
  seasonStats: OwnStats | null
  /** His last games by position group; null when it could not be read. */
  split: PositionSplit | null
  /** What the club's players do per position group; null when it could not be read. */
  norms: Record<PositionGroup, ClubGroupNorm> | null
  /** The team's record with and without him; null when it could not be read. */
  record: TeamRecordSplit | null
  storylines: { title: string; angle: string }[]
  claims: { text: string; trust: string }[]
  /** How the press stands with him (a reporter's name and a level word). */
  relationships: { who: string; level: string }[]
}

const GROUP_WORD: Readonly<Record<PositionGroup, string>> = {
  F: 'forward',
  D: 'defence',
  G: 'goalie',
}

const SLOT_WORD: Readonly<Record<ForwardSlot, string>> = {
  LW: 'left wing',
  C: 'centre',
  RW: 'right wing',
}

/** Who set a goal, with his job, so no reader gives the goal to another member of the cast. */
const SETTER_WORD: Readonly<Record<string, string>> = {
  ray: 'Ray, the general manager',
  hal: 'Hal, the owner',
  bunk: 'Bunk, the head coach',
}

const GOAL_STATUS_ORDER: readonly GoalStatus[] = ['active', 'proposed', 'met', 'partly', 'missed']

/** The goals a dossier shows (open and decided ones), open first. */
function shownGoals(goals: readonly DossierGoal[]): DossierGoal[] {
  return goals
    .filter((g) => GOAL_STATUS_ORDER.includes(g.status))
    .sort((a, c) => GOAL_STATUS_ORDER.indexOf(a.status) - GOAL_STATUS_ORDER.indexOf(c.status))
}

/**
 * Who set the goals the dossier shows (`ray`, `hal`, `bunk`), each once. The reply check reads it:
 * a reply that says another member of the cast set a goal is wrong.
 */
export function dossierGoalSetters(b: Pick<DossierBundle, 'goals'>): string[] {
  return [...new Set(shownGoals(b.goals).map((g) => g.setter.toLowerCase()))]
}

const seasonsWord = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`
const gamesWord = (n: number): string => `${String(n)} ${n === 1 ? 'game' : 'games'}`
const pct3 = (x: number): string => x.toFixed(3).replace(/^0/, '')
const dealWords = (d: DealTerms): string =>
  `${d.contractType}, ${formatUsdShort(d.capHit)} a season for ${seasonsWord(d.seasons)}`

const PRESS_WORDS: Readonly<Record<FoPressLevel, string>> = {
  full: 'normal',
  easy: 'Go easy (he asked to be treated gently: no scolding, calm words)',
  out: 'Leave me out',
}

/** The norm is weak when few players or few games are behind it. */
const NORM_MIN_PLAYERS = 2
const NORM_MIN_GAMES = 10

function dealSection(b: DossierBundle): string[] {
  const out = ['## His deal now']
  if (b.deal === null) {
    out.push('- He has no approved deal.')
  } else {
    const left =
      b.deal.seasonsLeft === null
        ? ''
        : b.deal.seasonsLeft <= 1
          ? ' This is the last season of it: his contract year.'
          : ` ${seasonsWord(b.deal.seasonsLeft)} left, this one included.`
    out.push(
      `- ${b.deal.contractType}, ${formatUsdShort(b.deal.capHit)} a season, signed for ${seasonsWord(b.deal.lengthYears)}.${left}`,
    )
  }
  out.push(
    `- Club season: ${b.season.label}.${b.season.deadlineText === null ? '' : ` Signing deadline: ${b.season.deadlineText}.`}`,
  )
  return out
}

function talkSection(b: DossierBundle): string[] {
  const t = b.talk
  const out = ['## This talk']
  out.push(
    `- ${t.mode === 'agent' ? 'Sully speaks for him.' : 'He speaks for himself.'} Messages from him so far: ${String(t.turns)}.`,
  )
  if (t.table.length === 0) out.push('- No deal is on the table yet.')
  else
    out.push(
      `- On the table${t.finalGiven ? ' (the final offer)' : ''}: ${t.table.map(dealWords).join('; or ')}.`,
    )
  if (t.sheetOpen !== null)
    out.push(`- A term sheet waits for his Accept: ${dealWords(t.sheetOpen)}.`)
  if (t.latestAsk !== null)
    out.push(
      `- His latest ask: ${formatUsdShort(t.latestAsk.capHit)} a season${t.latestAsk.seasons === undefined ? '' : ` for ${seasonsWord(t.latestAsk.seasons)}`}.`,
    )
  out.push(
    t.rudeMessages === 0
      ? '- Conduct: fine so far.'
      : `- Conduct: ${String(t.rudeMessages)} rude ${t.rudeMessages === 1 ? 'message' : 'messages'} in this talk.`,
  )
  out.push(`- Press level: ${PRESS_WORDS[b.player.pressLevel]}.`)
  return out
}

function goalsSection(b: DossierBundle): string[] {
  const out = ['## Season goals']
  if (b.goals.length === 0) return [...out, '- None set this season.']
  const shown = shownGoals(b.goals)
  if (shown.length === 0) return [...out, '- None open or decided this season.']
  const word: Partial<Record<GoalStatus, string>> = {
    active: 'OPEN (running)',
    proposed: 'OPEN (proposed, not accepted yet)',
    met: 'MET',
    partly: 'partly met',
    missed: 'missed',
  }
  for (const g of shown) {
    const setter =
      SETTER_WORD[g.setter.toLowerCase()] ??
      `${g.setter.slice(0, 1).toUpperCase()}${g.setter.slice(1)}`
    out.push(`- ${word[g.status] ?? g.status}: ${g.text}. Set by ${setter}.`)
  }
  // Live fixes 1: a line said "the goal Hal set" about a goal that Ray set.
  out.push(
    '- Each goal names who set it. When you speak of a goal, that person set it, and nobody else did.',
  )
  return out
}

/** "Dec 3" in America/Edmonton (the containers run UTC: a late game is the day before in UTC terms). */
function edmontonDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Edmonton',
    month: 'short',
    day: 'numeric',
  }).format(d)
}

function gameLine(g: CountedGame): string {
  const day = edmontonDay(g.playedAt)
  if (g.position === 'G')
    return `- ${day}, goalie: ${String(g.saves)} saves on ${String(g.shotsAgainst)} shots`
  const n = (count: number, word: string): string =>
    `${String(count)} ${word}${count === 1 ? '' : 's'}`
  const where =
    g.position === 'F' && g.slot !== undefined ? SLOT_WORD[g.slot] : GROUP_WORD[g.position]
  return `- ${day}, ${where}: ${n(g.goals, 'goal')}, ${n(g.assists, 'assist')}`
}

function lastGamesSection(b: DossierBundle): string[] {
  if (b.lastGames.length === 0) return []
  return ['## Last games (newest first)', ...b.lastGames.slice(0, 5).map(gameLine)]
}

function seasonSection(b: DossierBundle): string[] {
  const s = b.seasonStats
  if (s === null) return []
  const dir = s.direction === 'down' ? 'a down year' : s.direction === 'up' ? 'an up year' : 'level'
  const line =
    s.kind === 'ppg'
      ? `- ${ppgWords(s.now)} over ${gamesWord(s.games)} this season, against ${String(s.usual)} for his career: ${dir}.`
      : `- ${pct3(s.now)} save percentage over ${gamesWord(s.games)} this season, against ${pct3(s.usual)} for his career: ${dir}.`
  return ['## This season against his career', line]
}

/** "1 point a game", "1.5 points a game". */
function ppgWords(v: number): string {
  return `${String(v)} ${v === 1 ? 'point' : 'points'} a game`
}

function normWords(n: ClubGroupNorm | undefined, group: PositionGroup): string | null {
  if (n === undefined) return null
  const value = group === 'G' ? (n.savePct === null ? null : pct3(n.savePct)) : n.ppg
  if (value === null) return null
  const weak =
    n.players < NORM_MIN_PLAYERS || n.games < NORM_MIN_GAMES
      ? ' (a thin sample: treat it with care)'
      : ''
  const words = group === 'G' ? `${String(value)} save percentage` : ppgWords(Number(value))
  // "The rest of the club": the player is left out of his own norm, so the norm of one position
  // is not the same number in every player's dossier. Players compare, so the words say it.
  return `the rest of the club's ${GROUP_WORD[group]} norm ${words}${weak}`
}

/**
 * His forward games by forward position (left wing, centre, right wing): games and points a game
 * at each one he played. Null when no forward game names a forward position.
 */
function slotLine(sp: PositionSplit): string | null {
  const parts = (['LW', 'C', 'RW'] as const).flatMap((slot) => {
    const l = sp.slots[slot]
    if (l.games === 0) return []
    return [
      `${SLOT_WORD[slot]} ${gamesWord(l.games)}${l.ppg === null ? '' : `, ${ppgWords(l.ppg)}`}`,
    ]
  })
  if (parts.length === 0) return null
  return `- His forward games by position: ${parts.join('; ')}. The forward norm is for all forward positions together.`
}

function splitSection(b: DossierBundle): string[] {
  const sp = b.split
  if (sp === null || sp.games === 0) return []
  const out = [`## His last ${gamesWord(sp.games)} by position`]
  for (const group of ['F', 'D', 'G'] as const) {
    const g = sp.groups[group]
    if (g.games === 0) continue
    const own =
      group === 'G'
        ? g.savePct === null
          ? ''
          : `${pct3(g.savePct)} save percentage`
        : g.ppg === null
          ? ''
          : ppgWords(g.ppg)
    const norm = b.norms === null ? null : normWords(b.norms[group], group)
    out.push(
      `- ${GROUP_WORD[group]}: ${gamesWord(g.games)}${own === '' ? '' : `, ${own}`}${norm === null ? '' : `; ${norm}`}.`,
    )
    if (group === 'F') {
      const slots = slotLine(sp)
      if (slots !== null) out.push(slots)
    }
  }
  if (b.norms !== null)
    out.push(
      '- Compare like with like: his points at defence with the defence norm, at forward with the forward norm.',
      '- A norm here is what the REST of the club does at that position: his own games are left out of it. So it is not the same number for every player. Say "the rest of the club", never "the club".',
    )
  return out
}

function recordSection(b: DossierBundle): string[] {
  const r = b.record
  if (r === null || (r.with.games === 0 && r.without.games === 0)) return []
  const line = (l: TeamRecordSplit['with']): string =>
    `${String(l.wins)}-${String(l.losses)}${l.winPct === null ? '' : ` (${String(l.winPct)}% wins)`}`
  return [
    '## Team record this game title',
    `- With him in the lineup: ${line(r.with)}.`,
    `- Without him: ${r.without.games === 0 ? 'no games' : line(r.without)}.`,
    '- You may cite this record, also when it does not help him.',
  ]
}

function memorySections(b: DossierBundle): string[][] {
  const parts: string[][] = []
  let out: string[] = []
  if (b.storylines.length > 0) {
    out.push('## Storylines about him')
    for (const s of b.storylines.slice(0, 4))
      out.push(`- ${s.title}${s.angle === '' ? '' : `: ${s.angle}`}`)
  }
  parts.push(out)
  out = []
  if (b.claims.length > 0) {
    out.push('## Things he said he would do (claims)')
    for (const c of b.claims.slice(0, 4)) out.push(`- "${c.text}" (${c.trust})`)
  }
  parts.push(out)
  out = []
  if (b.relationships.length > 0) {
    out.push('## The press and him (background only: never name a reporter)')
    out.push(
      `- ${b.relationships
        .slice(0, 6)
        .map((r) => `${r.who}: ${r.level}`)
        .join('; ')}.`,
    )
  }
  parts.push(out)
  return parts
}

/**
 * The dossier as Markdown, urgent first, never longer than `maxChars`. The parts are added in
 * order; a part that would pass the limit is cut line by line from its end, and every later part
 * is left out. The first three parts (deal, talk, goals) are short and always fit.
 */
export function buildDossier(b: DossierBundle, maxChars = DOSSIER_MAX_CHARS): string {
  const parts: string[][] = [
    [`# Player dossier: ${b.player.name}`],
    dealSection(b),
    talkSection(b),
    goalsSection(b),
    lastGamesSection(b),
    seasonSection(b),
    splitSection(b),
    recordSection(b),
    ...memorySections(b),
  ].filter((p) => p.length > 0)
  const NOTE = '(More was left out: the dossier is at its size limit.)'
  const lines: string[] = []
  let size = 0
  let cut = false
  for (const part of parts) {
    if (cut) break
    for (const [i, raw] of part.entries()) {
      const line = raw.replace(/\s+/g, ' ').trim()
      const sep = i === 0 && lines.length > 0 ? 2 : 1
      if (size + sep + line.length + NOTE.length + 2 > maxChars) {
        cut = true
        break
      }
      if (i === 0 && lines.length > 0) lines.push('')
      lines.push(line)
      size += sep + line.length
    }
  }
  // A heading with nothing under it says nothing.
  while (lines.length > 0 && (lines.at(-1)?.startsWith('#') === true || lines.at(-1) === ''))
    lines.pop()
  if (cut) lines.push('', NOTE)
  return lines.join('\n').slice(0, maxChars)
}
