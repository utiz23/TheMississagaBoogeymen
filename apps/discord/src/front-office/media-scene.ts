import { REPORTERS, REPORTER_IDS, type ReporterId } from '@eanhl/db/news'
import type { FoPressLevel } from '@eanhl/db/front-office'
import { isRetired } from '../news/assign.ts'
import { repeatsBrief } from '../press/brief.ts'
import { lineProblems, textNumbers, type FoLineContext, type FoProblem } from './checks.ts'
import { FO_VOICES } from './voices.ts'

/**
 * Media scenes (task press-fo-media): a reporter puts a question to the front office in public, the
 * front office character answers in voice, and the reporter may ask one follow-up that the
 * character answers. This file is the PURE core: who may answer, the facts each speaker sees, the
 * code checks of a reporter line and of an answer, and the fixed lines used when the model cannot
 * give a line that passes. No model, no clock, no database.
 *
 * Rules (task file "Rules to keep" and the operator's stance of 2026-12-04):
 * - Dot never answers. Hal answers only on a big moment. Sully speaks for a client (a player).
 * - A "Leave me out" player: no scene at all. "Go easy": no criticism (the `scold_easy` check).
 * - Every number in a line is a number of the facts (code reads them from data). A rumour is the
 *   only made-up thing: it must be labelled as one, and the answer never confirms it. A scene is
 *   never stored as a fact (nothing here writes anything).
 * - The front office stays clean (the line checks of checks.ts). Reporters keep their own language
 *   rule (mild words only for the three reporters with `language: 'mild'`).
 * - No private negotiation state: the facts carry only the public deal on /contracts, and a talk
 *   that ended has no reason. Bunk and Hal never see money; Hal sees no number at all.
 */

export const MEDIA_SPEAKERS = ['ray', 'bunk', 'sully', 'hal'] as const
export type MediaSpeaker = (typeof MEDIA_SPEAKERS)[number]

/**
 * What the scene is about. `availability`: a player's time away (LTIR / IR is the club's play-along
 * word). `contract`: a signing, the deadline or talks that ended. `rumour`: a made-up locker-room
 * rumour. `night`: the last game night. `big_moment`: a Club Finals round or title. `open`: the
 * GM's brief alone.
 */
export const MEDIA_ANGLES = [
  'availability',
  'contract',
  'rumour',
  'night',
  'big_moment',
  'open',
] as const
export type MediaAngle = (typeof MEDIA_ANGLES)[number]

export interface MediaTitleLine {
  /** The title's name, e.g. "NHL 27". */
  title: string
  /** The player's games in that title (as stored: the operator's stance of 2026-12-06). */
  gamesPlayed: number
  /** The club's games in that title. */
  clubGames: number
}

/** The public deal of a player, in the words of the site (/contracts). */
export interface MediaDeal {
  typeText: string
  capText: string
  termText: string
  seasons: number
}

export interface MediaPlayerFacts {
  /** The site display name. */
  name: string
  pressLevel: FoPressLevel
  /** Newest title first; at most the two latest titles he played. */
  titles: MediaTitleLine[]
  daysSinceLastGame: number | null
  clubGamesSinceLastGame: number | null
  /** What he said about himself in the press (memory claims with no digit): "he has been on IR". His claim, never a fact. */
  says: string[]
  /** His approved deal (public), or null. */
  deal: MediaDeal | null
}

export interface MediaNightFacts {
  games: number
  wins: number
  losses: number
  otl: number
  goalsFor: number
  goalsAgainst: number
}

export interface MediaFacts {
  player: MediaPlayerFacts | null
  night: MediaNightFacts | null
  /** A short label from data, e.g. "won a Club Finals round"; null = no big moment. */
  bigMoment: string | null
  /** `signed`: a new deal (on `player.deal`). `deadline`: a deadline deal. `talks_ended`: talks ended with no deal (no reason is known here). */
  contractEvent: 'signed' | 'deadline' | 'talks_ended' | null
}

export interface SceneRequest {
  who: MediaSpeaker
  angle: MediaAngle
  reporter: ReporterId
  /** The GM's brief (or the automatic rule's): an idea for the reporter, never posted word for word. */
  brief: string
  facts: MediaFacts
  /** Picks a fixed line variant. */
  seed: number
}

export type SceneRefusal =
  | 'dot_never'
  | 'press_out'
  | 'hal_big_moments_only'
  | 'sully_needs_client'
  | 'needs_player'
  | 'unknown_reporter'
  | 'retired_reporter'

/** Plain words for a refusal (the GM's private reply and a log line; never a name). */
export const REFUSAL_TEXT: Readonly<Record<SceneRefusal, string>> = {
  dot_never: 'Dot does not take media questions.',
  press_out: 'That player asked to be left out of the press. No scene.',
  hal_big_moments_only: 'Hal speaks to the media only on a big moment (angle big_moment).',
  sully_needs_client: 'Sully speaks for a client: name the player.',
  needs_player: 'This angle needs a player.',
  unknown_reporter: 'Unknown reporter.',
  retired_reporter: 'That reporter is retired and does not ask questions.',
}

/** Who may answer what. Runs before any model call. */
export function planScene(req: SceneRequest): { ok: true } | { ok: false; why: SceneRefusal } {
  if (!(MEDIA_SPEAKERS as readonly string[]).includes(req.who))
    return { ok: false, why: 'dot_never' }
  if (!(REPORTER_IDS as readonly string[]).includes(req.reporter))
    return { ok: false, why: 'unknown_reporter' }
  // The news desk's retired list (news/assign.ts), the same check the press uses: no model call.
  if (isRetired(req.reporter)) return { ok: false, why: 'retired_reporter' }
  const p = req.facts.player
  if (p !== null && p.pressLevel === 'out') return { ok: false, why: 'press_out' }
  if (req.who === 'hal' && req.angle !== 'big_moment')
    return { ok: false, why: 'hal_big_moments_only' }
  if (req.who === 'sully' && p === null) return { ok: false, why: 'sully_needs_client' }
  if (
    (req.angle === 'availability' || req.angle === 'contract' || req.angle === 'rumour') &&
    p === null
  )
    return { ok: false, why: 'needs_player' }
  return { ok: true }
}

/**
 * A copy of the facts with the public fields ONLY (like `makeBrief` of prompts.ts): a wider object
 * that carries more (a snapshot, a note, another talk) through a cast loses it here, so nothing
 * but these fields can reach a prompt (boundary.test.ts pins that).
 */
export function publicFacts(f: MediaFacts): MediaFacts {
  const p = f.player
  const n = f.night
  return {
    player:
      p === null
        ? null
        : {
            name: p.name,
            pressLevel: p.pressLevel,
            titles: p.titles.map((t) => ({
              title: t.title,
              gamesPlayed: t.gamesPlayed,
              clubGames: t.clubGames,
            })),
            daysSinceLastGame: p.daysSinceLastGame,
            clubGamesSinceLastGame: p.clubGamesSinceLastGame,
            says: p.says.map((s) => String(s)),
            deal:
              p.deal === null
                ? null
                : {
                    typeText: p.deal.typeText,
                    capText: p.deal.capText,
                    termText: p.deal.termText,
                    seasons: p.deal.seasons,
                  },
          },
    night:
      n === null
        ? null
        : {
            games: n.games,
            wins: n.wins,
            losses: n.losses,
            otl: n.otl,
            goalsFor: n.goalsFor,
            goalsAgainst: n.goalsAgainst,
          },
    bigMoment: f.bigMoment,
    contractEvent: f.contractEvent,
  }
}

/**
 * The facts one speaker's scene may see (the reporter of that scene sees the same, so a question
 * never asks Bunk for a number he may not say). Bunk: no money. Hal: no number at all. Always a
 * public copy (`publicFacts`).
 */
export function factsForSpeaker(who: MediaSpeaker, facts: MediaFacts): MediaFacts {
  const f = publicFacts(facts)
  if (who !== 'bunk' && who !== 'hal') return f
  const p = f.player
  const player =
    p === null
      ? null
      : who === 'bunk'
        ? { ...p, deal: null }
        : { ...p, deal: null, titles: [], daysSinceLastGame: null, clubGamesSinceLastGame: null }
  return { ...f, player, night: who === 'hal' ? null : f.night }
}

// The words of the site (`apps/web/src/lib/contracts/format.ts`), as in announce-barlow.ts.
const dealTypeText = (t: string): string =>
  t === 'entry-level' ? 'Entry-level (2-way)' : t === 'two-way' ? '2-way deal' : 'One-way'
const dealCapText = (dollars: number): string => {
  if (dollars < 1_000_000) return `$${String(Math.round(dollars / 1000))}K`
  const trimmed = (dollars / 1_000_000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `$${trimmed}M`
}

/** A public deal in the words of the site. */
export function dealWords(d: {
  contractType: string
  capHit: number
  lengthYears: number
}): MediaDeal {
  return {
    typeText: dealTypeText(d.contractType),
    capText: dealCapText(d.capHit),
    termText: `${String(d.lengthYears)} ${d.lengthYears === 1 ? 'season' : 'seasons'}`,
    seasons: d.lengthYears,
  }
}

/** "$4.25M" / "$850K" to whole dollars. */
function capDollars(text: string): number | null {
  const m = /^\$(\d+(?:\.\d+)?)([MK])$/.exec(text.trim())
  if (m === null) return null
  return Math.round(Number(m[1]) * (m[2] === 'M' ? 1_000_000 : 1_000))
}

/** Every number the facts state (sorted, no repeats): the only numbers a line may carry. */
export function allowedSceneNumbers(facts: MediaFacts): number[] {
  const out = new Set<number>()
  const p = facts.player
  if (p !== null) {
    for (const t of p.titles) {
      out.add(t.gamesPlayed)
      out.add(t.clubGames)
      for (const n of textNumbers(t.title)) out.add(n)
    }
    if (p.daysSinceLastGame !== null) out.add(p.daysSinceLastGame)
    if (p.clubGamesSinceLastGame !== null) out.add(p.clubGamesSinceLastGame)
    if (p.deal !== null) {
      out.add(p.deal.seasons)
      const dollars = capDollars(p.deal.capText)
      if (dollars !== null) out.add(dollars)
      for (const m of p.deal.capText.matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]))
      for (const n of textNumbers(p.deal.termText)) out.add(n)
      for (const n of textNumbers(p.deal.typeText)) out.add(n)
    }
  }
  const n = facts.night
  if (n !== null) for (const v of Object.values(n)) out.add(v)
  return [...out].sort((a, b) => a - b)
}

// ── the checks ─────────────────────────────────────────────────────────────

export const MEDIA_EXTRA_CODES = [
  'brief_echo',
  'outside_media',
  'not_a_question',
  'health',
  'play_along',
  'rumour_unlabelled',
  'rumour_confirmed',
] as const
export type MediaExtraCode = (typeof MEDIA_EXTRA_CODES)[number]

export interface MediaProblem {
  code: FoProblem['code'] | MediaExtraCode
  /** Plain words for the rewrite. Never holds the offending text. */
  message: string
}

const EXTRA_MESSAGES: Readonly<Record<MediaExtraCode, string>> = {
  brief_echo: "The line repeats the desk's brief word for word. Use its idea in your own words.",
  outside_media: 'You are outside media: never write "we", "us" or "our". Write "the club".',
  not_a_question: 'Ask a question: end it with a question mark.',
  health:
    "The line talks about a real injury, a body part, a doctor or health. IR is the club's word for time away from games: talk about games, time away and the return only.",
  play_along:
    'The line says "play-along". Use "IR" and "LTIR" as plain hockey words: never explain them and never say anything is pretend.',
  rumour_unlabelled:
    'The rumour is not labelled. Say it is a rumour ("word is", "there is a rumour", "a source tells me"); never state it as a fact or as the player\'s words.',
  rumour_confirmed:
    'The answer confirms the rumour. Confirm nothing: deny it, deflect it or laugh it off.',
}

const extra = (code: MediaExtraCode): MediaProblem => ({ code, message: EXTRA_MESSAGES[code] })

const OUR = /\b(we|us|our|ours)\b/i
const HEALTH =
  /\b(concussions?|concussed|surger(?:y|ies)|surgical|doctors?|hospital\w*|knees?|shoulders?|ankles?|wrists?|groin|hamstrings?|illness|medical|medicine|diagnos\w*|physio\w*|x-?rays?|mri|sprain\w*|fractur\w*|torn|broken\s+(?:bone|leg|arm|hand|foot)|injur(?:y|ies|ed)\s+to\s+his)\b/i
const PLAY_ALONG = /play[\s-]*along/i
const RUMOUR_LABEL =
  /\b(rumou?rs?|rumou?red|word\s+is|word\s+around|the\s+word|whispers?|whispered|hearing|i\s+hear|i'm\s+told|i\s+am\s+told|chatter|scuttlebutt|sources?|a\s+little\s+bird|talk\s+(?:around|in|out\s+of)|unconfirmed|speculation)\b/i
const CONFIRMS =
  /\b(?:that'?s|it'?s|that\s+is|it\s+is)\s+(?:true|right|correct|accurate)\b|(?<!\b(?:not|never|won't|wont|can't|cant|cannot|don't|dont|doesn't|didn't|nothing\s+to|no)\s+(?:\w+\s+)?)\bconfirm(?:s|ed)?\b|^\s*yes\b/im

/** Names a line may use besides the cast and the player: words of the facts that look like names. */
function factNames(facts: MediaFacts): string[] {
  const out: string[] = ['Club Finals', 'LTIR', 'IR']
  if (facts.player !== null) {
    out.push(facts.player.name)
    if (facts.player.deal !== null) out.push(facts.player.deal.typeText)
  }
  return out
}

function ctxOf(req: SceneRequest, rosterNames: readonly string[]): FoLineContext {
  const facts = factsForSpeaker(req.who, req.facts)
  return {
    allowedNumbers: allowedSceneNumbers(facts),
    allowedNames: factNames(facts),
    rosterNames,
    dealSigned: facts.contractEvent === 'signed' || facts.contractEvent === 'deadline',
    statNumbers: 'own',
    pressLevel: facts.player?.pressLevel ?? 'full',
    lenientStart: true,
  }
}

const norm = (text: string): string => text.replace(/[‘’]/g, "'")

/** Checks both kinds of line share: health words, the brief copied. */
function sharedExtras(text: string, req: SceneRequest): MediaProblem[] {
  const out: MediaProblem[] = []
  if (repeatsBrief(text, req.brief)) out.push(extra('brief_echo'))
  if (HEALTH.test(text)) out.push(extra('health'))
  if (PLAY_ALONG.test(text)) out.push(extra('play_along'))
  return out
}

/** Codes of the front office line check that bind the front office, not a reporter. */
const NOT_FOR_REPORTERS = new Set<FoProblem['code']>(['deal_claim', 'promise', 'approval_claim'])

/**
 * The code check of a reporter line (the question or the follow-up). Empty = it may be posted.
 * The reporter keeps his own language rule; everything else is the front office line check.
 */
export function questionProblems(
  text: string,
  req: SceneRequest,
  rosterNames: readonly string[],
): MediaProblem[] {
  const t = norm(text)
  const reporter = REPORTERS[req.reporter]
  const found: MediaProblem[] = lineProblems(t, {
    ...ctxOf(req, rosterNames),
    maxChars: 280,
  }).filter(
    (p) => !NOT_FOR_REPORTERS.has(p.code) && !(p.code === 'mild' && reporter.language === 'mild'),
  )
  if (t.trim() === '') return found
  if (OUR.test(t)) found.push(extra('outside_media'))
  if (!t.includes('?')) found.push(extra('not_a_question'))
  if (req.angle === 'rumour' && !RUMOUR_LABEL.test(t)) found.push(extra('rumour_unlabelled'))
  return [...found, ...sharedExtras(t, req)]
}

/** The code check of a front office answer. Empty = it may be posted. */
export function answerProblems(
  text: string,
  req: SceneRequest,
  rosterNames: readonly string[] = [],
): MediaProblem[] {
  const t = norm(text)
  const found: MediaProblem[] = lineProblems(t, {
    ...ctxOf(req, rosterNames),
    speaker: req.who,
    maxChars: 420,
  })
  if (t.trim() === '') return found
  if (req.angle === 'rumour' && CONFIRMS.test(t)) found.push(extra('rumour_confirmed'))
  return [...found, ...sharedExtras(t, req)]
}

// ── the fixed lines ────────────────────────────────────────────────────────

const first = (who: MediaSpeaker): string => FO_VOICES[who].name.split(' ')[0] ?? ''

/** The fixed question of an angle (used when the model gives no line that passes). */
export function questionTemplate(req: SceneRequest): string {
  const w = first(req.who)
  const p = req.facts.player?.name ?? null
  switch (req.angle) {
    case 'availability':
      return `${w}, ${p ?? 'the player'} has been away for a while now. When do you expect him back, and how much does the time away concern you?`
    case 'contract':
      if (req.facts.contractEvent === 'talks_ended')
        return `${w}, the talks with ${p ?? 'the player'} ended without a deal. Where do things stand now?`
      if (req.facts.contractEvent === 'signed' || req.facts.contractEvent === 'deadline')
        return `${w}, what does the new deal for ${p ?? 'the player'} say about where the club is going?`
      return `${w}, where do things stand with ${p ?? 'the player'} and his contract?`
    case 'rumour':
      return `${w}, word is ${p ?? 'a player'} wants a bigger role. Is there anything to it?`
    case 'night':
      return `${w}, what did you make of the group on the last game night?`
    case 'big_moment':
      return `${w}, what does a moment like this mean for the club?`
    case 'open':
      return p === null
        ? `${w}, what is your read on the club right now?`
        : `${w}, what is your read on ${p} right now?`
  }
}

/** The fixed answer of a speaker and an angle. Clean, no number, no name but the player's. */
export function answerTemplate(req: SceneRequest): string {
  const p = req.facts.player?.name ?? null
  const a = req.angle
  switch (req.who) {
    case 'ray':
      if (a === 'availability')
        return 'He comes back when he is ready to help this team, and not a day sooner. We want him sharp, not rushed.'
      if (a === 'contract')
        return `We are comfortable with where things stand with ${p ?? 'the player'}. The rest stays between the player and the front office.`
      if (a === 'rumour')
        return `I don't comment on rumours. ${p ?? 'Every player'} knows where he stands with us, and that is where it stays.`
      if (a === 'night')
        return 'It was a good look at where the group is. There is work to do, and we will do it.'
      if (a === 'big_moment')
        return 'A night like this is why we build the way we do. Enjoy it, then back to work.'
      return 'We like where things are heading. The work is not finished.'
    case 'bunk':
      if (a === 'availability')
        return "He's back when he's ready to compete. Until then, the guys in the lineup have a job to do."
      if (a === 'contract') return "That's Ray's department. I coach the players I have."
      if (a === 'rumour') return 'Not interested in rumours. He plays his role, and we go to work.'
      if (a === 'night') return 'Compete level was there. Details need work. Next game.'
      if (a === 'big_moment') return 'Good night for the group. Enjoy it, then back to work.'
      return p === null
        ? "The group knows what is expected. That doesn't change."
        : 'He knows his role. My job is to get the best out of him.'
    case 'sully':
      if (a === 'availability')
        return 'My client will be back when he is ready, and he will be worth the wait. That is all I will say today.'
      if (a === 'contract')
        return 'My client is focused on hockey. Anything about his contract stays between us and the front office.'
      if (a === 'rumour')
        return 'That rumour is news to me and to my client. Print what you like; he is focused on hockey.'
      return 'My client is focused on hockey, and so am I. Next question.'
    case 'hal':
      return 'This is what the Boogeymen are built for. Savour it, gentlemen, and then win the next one.'
  }
}

/** The thread name: the reporter and the speaker. Never the player (a thread name is not checked text). */
export function sceneTitle(req: Pick<SceneRequest, 'reporter' | 'who'>): string {
  return `Media: ${REPORTERS[req.reporter].name} and ${FO_VOICES[req.who].name}`
}
