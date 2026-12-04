import type { ReporterId } from '@eanhl/db/news'
import type { BenchRole } from './bench.ts'

/**
 * Fixed lines for the moments the model could not write one (a failed code
 * check or review, an outage, a spent budget). A small pool per reporter, in
 * the reporter's voice, with no numbers and no name but the asked player's:
 * so a failed write never costs a vanished question or one stock line posted
 * again and again. `fallbackLine` never gives the same line twice in one
 * scrum thread (while the pool lasts, per `owner`).
 */

export type FallbackKind = 'question' | 'closing' | 'ack' | 'followup'

/** A question fallback: the asked player's name goes in. */
type QuestionLine = (name: string) => string

const QUESTIONS: Record<ReporterId, readonly QuestionLine[]> = {
  barlow: [
    (n) => `Walk me through that one, ${n}.`,
    (n) => `${n}, what was the plan on the ice tonight, and did it hold?`,
    (n) => `What did you see out there that decided it, ${n}?`,
    (n) => `${n}, what is the one thing you would fix first?`,
  ],
  voss: [
    (n) => `How did tonight feel from the inside, ${n}?`,
    (n) => `${n}, where was your head when the game turned?`,
    (n) => `What was the mood on the ice after that stretch, ${n}?`,
    (n) => `${n}, what will you carry out of this game?`,
  ],
  mercer: [
    (n) => `Be straight with me, ${n}: was that your best?`,
    (n) => `${n}, somebody has to own tonight. Is it you?`,
    (n) => `What would you do differently, ${n}, and do not dodge it?`,
    (n) => `${n}, was that good enough? Yes or no.`,
  ],
  halberd: [
    (n) => `${n}, what changed in your positioning as the game went on?`,
    (n) => `Where did the breakout break down tonight, ${n}?`,
    (n) => `${n}, what did the other team do that you had not planned for?`,
    (n) => `Which adjustment worked best for you, ${n}?`,
  ],
  vale: [
    (n) => `${n}, give me the headline: what just happened out there?`,
    (n) => `Quick one, ${n}: best moment of the night, go!`,
    (n) => `${n}, was that drama or just hockey?`,
    (n) => `Hot mic, ${n}. What do you want the fans to know?`,
  ],
  quill: [
    (n) => `${n}, does the game feel the way it looked on paper?`,
    (n) => `What part of your game was the most efficient tonight, ${n}?`,
    (n) => `${n}, where did you leave something on the table?`,
    (n) => `If you could change one decision tonight, ${n}, which?`,
  ],
  rink: [
    (n) => `${n}, what did the ice say to you tonight?`,
    (n) => `Did the game haunt you or free you, ${n}?`,
    (n) => `${n}, what will you remember about this one?`,
    (n) => `Tell me what you felt on that last shift, ${n}.`,
  ],
  pettibone: [
    (n) => `${n}, give me something I can print. What happened?`,
    (n) => `Straight answer, ${n}: who was better tonight?`,
    (n) => `${n}, what is the excuse, and is it a good one?`,
    (n) => `Where did it get away from you, ${n}?`,
  ],
  bergstrom: [
    (n) => `${n}, did the team compete tonight?`,
    (n) => `What did the game ask of you, ${n}, and did you answer it?`,
    (n) => `${n}, what is the lesson you take from this one?`,
    (n) => `Tell me about the effort, ${n}. Was it there?`,
  ],
}

/**
 * T7: question fallbacks for a person who did not play (a bench person, the coach). They never
 * presume a play, a stat or a position: only what someone watching could answer.
 */
const BENCH_QUESTIONS: Record<BenchRole, readonly QuestionLine[]> = {
  bench: [
    (n) => `${n}, how did the team look from where you watched?`,
    (n) => `What stood out to you from the call tonight, ${n}?`,
    (n) => `${n}, was there a stretch where the team's plan worked best?`,
    (n) => `What would you tell the team to change first, ${n}?`,
  ],
  coach: [
    (n) => `${n}, how did the plan hold up tonight?`,
    (n) => `What did you want to see more of from the team, ${n}?`,
    (n) => `${n}, which adjustment mattered most tonight?`,
    (n) => `What is the first thing the team should work on, ${n}?`,
  ],
}

/**
 * The line that ends a reporter's part of the round, and the line posted when a player does not
 * answer in time. Each one says plainly that the talk is over (task clear-endings), in the reporter's
 * voice. None reads like an acknowledgement in the middle of a round (that is `ACKS`).
 */
const CLOSINGS: Record<ReporterId, readonly string[]> = {
  barlow: [
    'That is all from me. Thanks for your time.',
    'That wraps it up on my side. Thank you.',
    'We are done here. Thanks for talking to us.',
    'That is the end of it. Thanks.',
  ],
  voss: [
    'That is all for now. Thank you for sharing that.',
    'We are finished here. I appreciate you talking to us.',
    'This talk is over. Thanks, that means something.',
    'That is the end of my questions. Thank you.',
  ],
  mercer: [
    'That is all. We will see next game.',
    'I am done here. I will be watching.',
    'We are finished. That will have to do.',
    'That is it. We are done.',
  ],
  halberd: [
    'That is all I need. Back to the film.',
    'We are done here. That is useful.',
    'That wraps it up. Thank you.',
    'That is the last question from me. We are done.',
  ],
  vale: [
    'And that is a wrap. Thanks!',
    'That is all, folks. Thanks for stopping by.',
    'Great stuff. We are done here.',
    'Back to the studio, we are off the air. Thanks!',
  ],
  quill: [
    'That is all for the file. Thanks.',
    'We are finished here. Thank you.',
    'Logged, and we are done. Thanks.',
    'That settles it for now. We are done.',
  ],
  rink: [
    'The ice has heard you, and this talk is over. Thank you.',
    'So it is written. We are done. Thanks.',
    'Go in peace. This talk is over.',
    'The talk is over until the next game. Thanks.',
  ],
  pettibone: [
    'That is all. We are done here.',
    'That will do. We are finished. Thanks.',
    'Noted. That is the end of it.',
    'I am done. Good enough.',
  ],
  bergstrom: [
    'That is all I need. We are done. Thank you.',
    'We are finished here. Keep working.',
    'That is the end of it. Thanks.',
    'Fair enough. That wraps it up.',
  ],
}

/** After an answer the desk could not use, when the round goes on: it only says the answer arrived. */
const ACKS: Record<ReporterId, readonly string[]> = {
  barlow: [
    'Noted. Moving on.',
    'Got it. Next question.',
    'Understood. Let us go on.',
    'Okay. Moving along.',
  ],
  voss: [
    'I hear you. Let us go on.',
    'Thank you. One more angle.',
    'Understood. Moving on.',
    'Got it. Here comes the next.',
  ],
  mercer: [
    'Right. Moving on.',
    'Noted. Do not get comfortable.',
    'Okay. Next.',
    'Heard. Here is another.',
  ],
  halberd: [
    'Noted. Next topic.',
    'Got it. Let us look at something else.',
    'Understood. Moving on.',
    'Okay. A different angle.',
  ],
  vale: [
    'Heard you, loud and clear! Next!',
    'Ha, got it. On we go!',
    'Noted! Here comes another.',
    'Okay, okay! Moving on!',
  ],
  quill: [
    'Noted. Next question.',
    'Received. Moving on.',
    'Got it. Different angle.',
    'Understood. Next.',
  ],
  rink: [
    'I heard. Let us go on.',
    'So it is. The next one.',
    'Noted. The ice moves on.',
    'Understood. Onward.',
  ],
  pettibone: [
    'Heard. Next.',
    'Okay, okay. Moving on.',
    'Noted. Do not go quiet on me.',
    'Got it. Here is another.',
  ],
  bergstrom: [
    'Noted. Moving on.',
    'Understood. Next question.',
    'Got it. On we go.',
    'Okay. Let us carry on.',
  ],
}

/**
 * T8: the follow-up of a test scrum (no model writes one there). Neutral: it asks for more of
 * the last answer and names nothing, no number and no play.
 */
const FOLLOWUPS: Record<ReporterId, readonly string[]> = {
  barlow: [
    'Stay with that for a second. What did you see?',
    'Give me a little more on that.',
    'Take me through that part again.',
    'And what did that look like from where you stood?',
  ],
  voss: [
    'How did that sit with you afterwards?',
    'Say a little more about how that felt.',
    'What was going through your mind there?',
    'Did that change the mood for you?',
  ],
  mercer: [
    'Is that all you have? Say it plainly.',
    'That dodged half of it. Try again.',
    'Come on, give me the real answer.',
    'And whose fault was that, honestly?',
  ],
  halberd: [
    'What is the detail behind that?',
    'Walk me through the reasoning there.',
    'What would you adjust to make that work?',
    'Where exactly did that start?',
  ],
  vale: [
    'Ooh, say more! What happened next?',
    'Wait, back up. Give me the good part!',
    'And then? Do not leave us hanging!',
    'Hold on, that is a story. Tell it!',
  ],
  quill: [
    'Can you put that more precisely?',
    'What is the one detail that explains it?',
    'Which part of that matters most?',
    'And what does that mean for the next game?',
  ],
  rink: [
    'What does the ice say about that?',
    'Go on. The rink is listening.',
    'And what stays with you from it?',
    'Say more. The boards remember.',
  ],
  pettibone: [
    'That is thin. What else?',
    'Give me something I can actually print.',
    'Is that the full story, or the polite one?',
    'Try that again, with feeling.',
  ],
  bergstrom: [
    'And what does that ask of the team?',
    'How do you answer that next time?',
    'What would the best version of that look like?',
    'Tell me more about the effort in that moment.',
  ],
}

/**
 * T6: the line a reporter posts under the recap when a player steps up to the mic ("Talk to the
 * press", `/scrum`): the player's own scrum thread starts from it. `who` is the player's mention.
 * No numbers, no other name.
 */
const STEP_UPS: Record<ReporterId, readonly ((who: string) => string)[]> = {
  barlow: [(w) => `${w} steps up to the mic.`, (w) => `${w} is on the record.`],
  voss: [(w) => `${w} has a moment for us.`, (w) => `${w} stops to talk.`],
  mercer: [(w) => `${w} steps up. Let us see what they say.`, (w) => `${w} takes the mic.`],
  halberd: [(w) => `${w} comes to the board.`, (w) => `${w} steps up to the mic.`],
  vale: [(w) => `${w} grabs the mic!`, (w) => `Look who steps up: ${w}!`],
  quill: [(w) => `${w} steps up to the mic.`, (w) => `${w} is ready for questions.`],
  rink: [(w) => `${w} walks up to the mic.`, (w) => `${w} comes to speak with the ice.`],
  pettibone: [(w) => `${w} steps up. Finally.`, (w) => `${w} takes the mic.`],
  bergstrom: [(w) => `${w} steps up to the mic.`, (w) => `${w} is here to talk.`],
}

/** The step-up line of a reporter (`seed` picks one). */
export function stepUpLine(reporter: ReporterId, who: string, seed: number): string {
  const pool = STEP_UPS[reporter]
  return pool[Math.abs(Math.trunc(seed)) % pool.length]!(who)
}

/** Every line of a kind for a reporter, as text (the name filled in for questions). */
export function fallbackPool(
  kind: FallbackKind,
  reporter: ReporterId,
  name = 'Player',
  bench?: BenchRole,
): string[] {
  if (kind === 'question' && bench !== undefined) return BENCH_QUESTIONS[bench].map((q) => q(name))
  if (kind === 'question') return QUESTIONS[reporter].map((q) => q(name))
  if (kind === 'followup') return [...FOLLOWUPS[reporter]]
  return [...(kind === 'closing' ? CLOSINGS : ACKS)[reporter]]
}

/** The lines posted per scrum (a scrum thread), per owner (the process's deps). Bounded: the oldest scrum goes first. */
const usedBy = new WeakMap<object, Map<number, Set<string>>>()
const USED_SCRUMS_MAX = 50

/**
 * A fallback line: the first of the reporter's pool that this scrum's thread
 * has not had, starting at `seed`. `alsoUsed` are lines already known to be in
 * the thread (the scrum's questions). When the whole pool has been used, the
 * seeded line repeats. The choice is remembered for the scrum.
 */
export function fallbackLine(
  owner: object,
  args: {
    scrumId: number
    kind: FallbackKind
    reporter: ReporterId
    name: string
    seed: number
    alsoUsed?: readonly string[]
    /** T7: a person who did not play gets bench questions (never "your game"). */
    bench?: BenchRole
  },
): string {
  let used = usedBy.get(owner)
  if (used === undefined) usedBy.set(owner, (used = new Map()))
  const pool = fallbackPool(args.kind, args.reporter, args.name, args.bench)
  let seen = used.get(args.scrumId)
  if (seen === undefined) {
    seen = new Set()
    used.set(args.scrumId, seen)
    if (used.size > USED_SCRUMS_MAX) used.delete(used.keys().next().value as number)
  }
  const taken = new Set([...seen, ...(args.alsoUsed ?? [])])
  const start = Math.abs(Math.trunc(args.seed)) % pool.length
  let line = pool[start]!
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[(start + i) % pool.length]!
    if (!taken.has(candidate)) {
      line = candidate
      break
    }
  }
  seen.add(line)
  return line
}
