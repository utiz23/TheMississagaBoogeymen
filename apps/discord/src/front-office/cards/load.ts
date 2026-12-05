/* eslint-disable @typescript-eslint/dot-notation -- raw JSON records and the env: tsc (noPropertyAccessFromIndexSignature) needs brackets */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { FO_BOT_IDS, type FoBotId } from '../config.ts'
import { voiceBlock } from '../voices.ts'

/**
 * The character cards (talk v3): one Markdown file per character in `cards/characters/`. The
 * operator can edit them. They are read at runtime, once per process (a restart loads an edit), so
 * the system prompt of a character is the same bytes on every call and the prompt cache holds.
 *
 * Where the files are: next to this module when the source runs (tests, `node --test` on `.ts`),
 * and under `src/` when the built code runs from `dist/` (tsc does not copy `.md` files; the Docker
 * image holds the whole `apps/discord` folder, `src/` included). `FO_CARDS_DIR` overrides both.
 *
 * A card that cannot be read is not an outage: the short built-in voice (`voices.ts`) is used and
 * one line is logged.
 */

const HERE = new URL('./characters/', import.meta.url)
const FROM_DIST = new URL('../../../src/front-office/cards/characters/', import.meta.url)

/** The folder the cards are read from; null when none of the candidates exists. */
export function cardsDir(env: Record<string, string | undefined> = process.env): string | null {
  const override = env['FO_CARDS_DIR']?.trim() ?? ''
  const candidates = [
    ...(override === '' ? [] : [override]),
    fileURLToPath(HERE),
    fileURLToPath(FROM_DIST),
  ]
  return candidates.find((dir) => existsSync(dir)) ?? null
}

/** The card text can be large, but not unbounded: a card over this is cut (a paste mistake). */
export const CARD_MAX_CHARS = 12_000

export interface CardLoader {
  /** The Markdown of one character's card. Never throws. */
  card(id: FoBotId): string
  /** True when the card came from its file (false: the built-in voice was used). */
  fromFile(id: FoBotId): boolean
}

export function createCardLoader(
  opts: { dir?: string | null; log?: (m: string) => void } = {},
): CardLoader {
  const dir = opts.dir === undefined ? cardsDir() : opts.dir
  const cache = new Map<FoBotId, { text: string; file: boolean }>()
  const read = (id: FoBotId): { text: string; file: boolean } => {
    const hit = cache.get(id)
    if (hit !== undefined) return hit
    let entry: { text: string; file: boolean }
    try {
      if (dir === null) throw new Error('no cards folder')
      const sep = dir.endsWith('/') ? '' : '/'
      const text = readFileSync(`${dir}${sep}${id}.md`, 'utf8').trim().slice(0, CARD_MAX_CHARS)
      if (text === '') throw new Error('empty card')
      entry = { text, file: true }
    } catch (err: unknown) {
      opts.log?.(
        `[frontoffice] character card ${id}.md not read (${err instanceof Error ? err.message : String(err)}); the built-in voice is used`,
      )
      entry = { text: voiceBlock(id, [...FO_BOT_IDS]), file: false }
    }
    cache.set(id, entry)
    return entry
  }
  return { card: (id) => read(id).text, fromFile: (id) => read(id).file }
}

let shared: CardLoader | null = null
/** The process-wide loader (the cards are read once). */
export function characterCards(): CardLoader {
  shared ??= createCardLoader({
    log: (m) => {
      console.log(m)
    },
  })
  return shared
}
