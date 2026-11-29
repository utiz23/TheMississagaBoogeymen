// The one MEMORY block every writer prompt gets, plus the number and trust helpers the fact check
// and the review pass read. Pure: no I/O.
import { numbersOfText } from '@eanhl/db/news'
import type { AlreadyGiven, MemoryForWriter } from '@eanhl/db/news'

export const MEMORY_START = 'MEMORY (what the desk remembers about the people and the club)'
export const MEMORY_END = 'END OF MEMORY'

/** The fixed rules. The writer sees them only when memory is on. */
export const MEMORY_RULES =
  'What the desk remembers. Use at most one or two lines; none is required. Say it in your own words. ' +
  "Never quote a line, never present one as a player's words, never say where it comes from. " +
  'Every number you write must be on the fact sheet or in these lines. Name only people on the fact sheet. ' +
  'Never use a line to criticise a player; the hard lines and Go easy stay as they are.'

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

/** The prompt block, or null when there is nothing to say (the prompt then stays as it is today). */
export function memoryBlock(mem: MemoryForWriter | null): string | null {
  if (isEmpty(mem)) return null
  const parts = [
    MEMORY_START,
    MEMORY_RULES,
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
