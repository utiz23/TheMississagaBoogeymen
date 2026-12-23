// The one MEMORY block every writer prompt gets, plus the number and trust helpers the fact check
// and the review pass read. Pure: no I/O.
import { BANTER_PREFIX, IN_STORY_PREFIX, numbersOfText } from '@eanhl/db/news'
import type { AlreadyGiven, MemoryForWriter, MemoryWriter } from '@eanhl/db/news'

export const MEMORY_START = 'MEMORY (what the desk remembers about the people and the club)'
export const MEMORY_END = 'END OF MEMORY'

/** The fixed rules, the same for every writer. The writer sees them only when memory is on. */
export const MEMORY_RULES =
  'What the desk remembers: true events and facts about these people and the club. ' +
  'These lines are an allowed exception to any rule that says to use only the fact sheet: you may state them as facts, in your own words, although the fact sheet does not carry them. ' +
  'Where a line says a player claims something, it stays his claim: never state it as a fact. ' +
  "Never quote a line, never present one as a player's words, never say where it comes from. " +
  'Every number you write must be on the fact sheet or in these lines. ' +
  'Name only people on the fact sheet, the person you talk to, or a person these lines name; for a person these lines name, this overrides any rule that says to name only the fact-sheet people. ' +
  'Never use a line to criticise a player; the hard lines and Go easy stay as they are.'

/**
 * Added right after the shared rules, only when the block holds a claim line ("<Name> says ..." or a
 * contradicted claim). It is the one place where an attributed paraphrase of a claim is allowed.
 * Digit-free: the block adds no number of its own.
 */
export const CLAIM_VOICING =
  'A line that says "<Name> says ..." is his claim, not a fact: voice it only as his claim, in your own words, never as a direct quote and never as a fact. ' +
  "For such a line this overrides the rule against presenting a line as a player's words: an attributed paraphrase (he says he ...) is allowed. " +
  'A number inside such a line is his number, not a number from the fact sheet: write it only inside the attributed sentence. ' +
  'When a line says the data contradicts his claim, you may voice it once, as a statement about the games (for example, that his recent games were at forward), set against what he says. ' +
  'Never call him a liar and never say he lied.'

/**
 * Added after the shared rules (and the claim rules), only when the block holds a line of the
 * club's story ("In the club's story: ...") or a chat mood line. Digit-free.
 */
export const STORY_VOICING =
  `A line that starts "${IN_STORY_PREFIX}" is part of the club's own story, not real life: tell it as the club's story (for example, in the club's story he is suspended), never as real-life news. ` +
  `A line that starts "${BANTER_PREFIX}" is the mood of the team chat: you may use the mood, but it is mood, never a fact.`

/**
 * When to use a line, per writer. These lines carry no digit (the block adds no number of its own).
 * Long pieces use at least one line when any line is about a player or the club in the piece.
 */
const USE_DEFAULT = 'Use at most one or two lines; none is required.'
const USE_BY_WRITER: Readonly<Record<MemoryWriter, string>> = {
  game_post:
    'How to use them: use at most one line in a post, and only when it fits a player in the post or the club situation; then work it in as a clause or one sentence. ' +
    'Vary across the posts of the night: no line twice, and the other posts stay on the sheet. ' +
    'No line at all when none fits the game. The main story of the game stays first.',
  game_article:
    'How to use them: when any line is about a player or the club in this story (a returning player, a contract year, a feud with you, the club situation), use at least one, woven in as context; two at most. ' +
    'No separate section; none only when no line is about this story. ' +
    "The game's main story stays first.",
  night:
    'How to use them: when any line is about a player or the club in this night (a returning player, a contract year, a feud with you, the club situation), use at least one, woven in as context; two at most. ' +
    'No separate section; none only when no line is about this night. ' +
    "The night's main story stays first.",
  week:
    'How to use them: when any line is about a player or the club in this week, use at least one as a storyline of the week, each in a sentence or two; three at most. ' +
    'None only when no line is about this week. ' +
    "The week's main story stays first.",
  scrum:
    'How to use them: when a line is about the player you ask (an absence, a contract year, something he claimed), use it: build the question on it, or add it as one clause to a question about the night. ' +
    'One memory angle in a question, never two. A contract-year line counts as the one contract question even when his sheet line has no deal. None when none fits.',
  interview:
    'How to use them: when a line is about the player you interview (an absence, a contract year, something he claimed), use it: build the question on it. ' +
    'One memory angle in a question, never two. A contract-year line counts as the one contract question even when his sheet line has no deal. None when none fits.',
  reply:
    'How to use them: when a line is about the person you answer and fits what he wrote, use it in a clause. ' +
    'None when none fits.',
}

/** Nothing already given to the writer by its own prompt. */
export const EMPTY_ALREADY: AlreadyGiven = {
  pinnedStorylineKey: null,
  relationshipPairs: new Set<string>(),
  clubFinalsAttempts: new Set<string>(),
  returnPlayerIds: new Set<number>(),
  contractPlayerIds: new Set<number>(),
  gmNoteIds: new Set<number>(),
}

function isEmpty(mem: MemoryForWriter | null): mem is null {
  return (
    mem === null ||
    (mem.cards.length === 0 && mem.storylines.length === 0 && (mem.banter ?? []).length === 0)
  )
}

/** A lore or conflict line, or a chat mood line: the writer needs STORY_VOICING. */
function hasStoryLines(mem: MemoryForWriter): boolean {
  if ((mem.banter ?? []).length > 0) return true
  return printedLines(mem).some((t) => t.split('\n').some((l) => l.startsWith(IN_STORY_PREFIX)))
}

/**
 * The trusted lines the block prints, in print order: each card, then each storyline. Banter is
 * printed after them but is never here: it is mood, never a number or a fact to rely on.
 */
function printedLines(mem: MemoryForWriter): string[] {
  return [...mem.cards.map((c) => c.text), ...mem.storylines.map((s) => s.text)]
}

/**
 * The prompt block, or null when there is nothing to say (the prompt then stays as it is today).
 * `writer` picks the "how to use them" rule; without it the old general line is printed.
 */
export function memoryBlock(mem: MemoryForWriter | null, writer?: MemoryWriter): string | null {
  if (isEmpty(mem)) return null
  const parts = [
    MEMORY_START,
    MEMORY_RULES,
    ...(mem.claimLineCount > 0 ? [CLAIM_VOICING] : []),
    ...(hasStoryLines(mem) ? [STORY_VOICING] : []),
    writer === undefined ? USE_DEFAULT : USE_BY_WRITER[writer],
    ...mem.cards.map((c) => c.text),
    ...mem.storylines.map((s) => `- ${s.text}`),
    ...(mem.banter ?? []).map((b) => `- ${b}`),
    MEMORY_END,
  ]
  return parts.join('\n')
}

/** Every number of the printed lines: add to `extraNumbers` of the fact check. */
export function memoryNumbers(mem: MemoryForWriter | null): ReadonlySet<number> {
  if (isEmpty(mem)) return new Set<number>()
  return new Set(numbersOfText(printedLines(mem).join('\n')))
}

/** One entry per card and per storyline: material the review pass may treat as trusted. */
export function memoryTrusted(mem: MemoryForWriter | null): string[] {
  if (isEmpty(mem)) return []
  return printedLines(mem)
}

/** Site names of the people the printed lines name: the fact check accepts them besides the sheet's. */
export function memoryNames(mem: MemoryForWriter | null): readonly string[] {
  if (isEmpty(mem)) return []
  return mem.namedPlayers ?? []
}

/** Whether the memory lines name this person (full name, spelled as the fact sheet or the site has it). */
export function memoryNamesPerson(mem: MemoryForWriter | null | undefined, name: string): boolean {
  const key = name.replace(/\s+/g, ' ').trim().toLowerCase()
  return memoryNames(mem ?? null).some((n) => n.replace(/\s+/g, ' ').trim().toLowerCase() === key)
}
