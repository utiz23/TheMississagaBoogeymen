// The one MEMORY block every writer prompt gets, plus the number and trust helpers the fact check
// and the review pass read. Pure: no I/O.
import { numbersOfText } from '@eanhl/db/news'
import type { AlreadyGiven, MemoryForWriter, MemoryWriter } from '@eanhl/db/news'

export const MEMORY_START = 'MEMORY (what the desk remembers about the people and the club)'
export const MEMORY_END = 'END OF MEMORY'

/** The fixed rules, the same for every writer. The writer sees them only when memory is on. */
export const MEMORY_RULES =
  'What the desk remembers: true events and facts about these people and the club, besides the fact sheet. You may state a line as fact, in your own words, although the fact sheet does not carry it. ' +
  "Never quote a line, never present one as a player's words, never say where it comes from. " +
  'Where a line says a player claims something, it stays his claim: never state it as a fact. ' +
  'Every number you write must be on the fact sheet or in these lines. ' +
  'Name only people on the fact sheet, the person you talk to, or a person these lines name; for a person these lines name, this overrides any rule that says to name only the fact-sheet people. ' +
  'Never use a line to criticise a player; the hard lines and Go easy stay as they are.'

/**
 * When to use a line, per writer. A fitting line is used, a forced one is not: "none fits" is always
 * allowed. These lines carry no digit (the block adds no number of its own).
 */
const USE_DEFAULT = 'Use at most one or two lines; none is required.'
const USE_BY_WRITER: Readonly<Record<MemoryWriter, string>> = {
  game_post:
    "How to use them: when a line is about a player on the sheet (his contract year, a feud with the reporter, his return) or about the club situation, one or two of the night's posts carry it, each a different line in a different post, worked in as a clause or one sentence. " +
    'Never more than one line in a post, and no line twice; the other posts stay on the sheet. ' +
    'No post at all uses a line when none fits the game. The main story of the game stays first.',
  game_article:
    'How to use them: when a line is about a player or the club in this story (a returning player, a contract year, a feud with you, the club situation), the piece carries it: one or two lines, woven in as context. ' +
    'No separate section, never more than two lines, none when none fits. ' +
    "The game's main story stays first.",
  night:
    'How to use them: when a line is about a player or the club in this night (a returning player, a contract year, a feud with you, the club situation), the recap carries it: one or two lines, woven in as context. ' +
    'No separate section, never more than two lines, none when none fits. ' +
    "The night's main story stays first.",
  week:
    'How to use them: use up to three lines as storylines of the week, each in a sentence or two, where they fit the week. ' +
    'None when none fits. ' +
    "The week's main story stays first.",
  scrum:
    'How to use them: when a line is about the player you ask (an absence, a contract year, something he claimed), use it: build the question on it, or add it as one clause to a question about the night. ' +
    'One memory angle in a question, never two. None when none fits.',
  interview:
    'How to use them: when a line is about the player you interview (an absence, a contract year, something he claimed), use it: build the question on it. ' +
    'One memory angle in a question, never two. None when none fits.',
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
  return mem === null || (mem.cards.length === 0 && mem.storylines.length === 0)
}

/** The lines the block prints, in print order: each card, then each storyline. */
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
    writer === undefined ? USE_DEFAULT : USE_BY_WRITER[writer],
    ...mem.cards.map((c) => c.text),
    ...mem.storylines.map((s) => `- ${s.text}`),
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
