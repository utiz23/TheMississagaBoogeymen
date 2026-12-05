/**
 * Engine table AIP1: the positions of the club's AI players, read from game video by the sister
 * repo (`eanhl-live-engine`). The website only shows it; it is never written to the database.
 *
 * Source: engine repo `docs/planning/2026-11-29-ai-player-positions.md` (main `aa59bfa0`),
 * received 2026-12-04 (operator approval D102). Copy in this repo:
 * `docs/tasks/2026-12-04-web-ai-fill-in-roster.md`, section "Input: engine AIP1 table".
 * Basis: 21 Overhead 6v6 club games, 96 frames, and 1 Dynamic High game shown apart. Names were
 * tied by eye (NHL 26: the jersey name in close crops; NHL 27: the AI name label on the puck
 * carrier).
 *
 * To update: replace the rows below with the engine's new table and change `AIP1_SOURCE`. Text
 * fields are the engine's words, unchanged.
 *
 * Not AI (so not here): JENKINS, NIEWSKI and IAFALLO are in-game names of human players. JACKSON
 * was not seen on video. GILL, BAUMGARTNER, CAP, LEE, DVORAK, DUPUIS and LINDGREN were seen only
 * on other clubs.
 */

export type Aip1Position = 'C' | 'LW' | 'RW' | 'LD' | 'RD' | 'G'
export type Aip1Confidence = 'sure' | 'likely'
export type Aip1Side = 'home' | 'away'

export interface Aip1Entry {
  /** The surname as the game prints it (capitals). The match key, compared without case. */
  surname: string
  position: Aip1Position
  /** How sure the engine is of the position. */
  confidence: Aip1Confidence
  /** Faceoffs the player was seen at (the engine's words). */
  faceoffsSeen: string
  /** Games the player was seen in (the engine's words). */
  gamesSeen: string
  /** The jersey number read from video; null when it could not be read. */
  number: number | null
  /** The engine's remark on the number, when it has one. */
  numberNote: string | null
  /** The game title or titles of the reading (the engine's words). */
  title: string
  /** The bench set the player was seen in. */
  side: Aip1Side
}

export const AIP1_SOURCE = {
  table: 'AIP1',
  received: '2026-12-04',
  document: 'eanhl-live-engine docs/planning/2026-11-29-ai-player-positions.md (main aa59bfa0)',
  basis: '21 Overhead 6v6 club games, 96 frames',
} as const

export const AIP1_ENTRIES: readonly Aip1Entry[] = [
  {
    surname: 'KEITH',
    position: 'C',
    confidence: 'sure',
    faceoffsSeen: '5',
    gamesSeen: '1',
    number: 88,
    numberNote: '2nd digit 8 or 6',
    title: 'NHL 26',
    side: 'home',
  },
  {
    surname: 'WILSON',
    position: 'C',
    confidence: 'sure',
    faceoffsSeen: '3 (named in faceoff rows)',
    gamesSeen: '1',
    number: 88,
    numberNote: '2nd digit 8 or 6',
    title: 'NHL 26',
    side: 'away',
  },
  {
    surname: 'NAGY',
    position: 'RD',
    confidence: 'sure',
    faceoffsSeen: '5',
    gamesSeen: '2',
    number: 4,
    numberNote: null,
    title: 'NHL 26',
    side: 'away',
  },
  {
    surname: 'PETROV',
    position: 'RD',
    confidence: 'sure',
    faceoffsSeen: '5 (+2 on Dynamic High)',
    gamesSeen: '1 (+1 Dynamic High)',
    number: 7,
    numberNote: null,
    title: 'NHL 26 (NHL 27 on Dynamic High only)',
    side: 'home',
  },
  {
    surname: 'HUBER',
    position: 'LD',
    confidence: 'likely',
    faceoffsSeen: '2',
    gamesSeen: '1',
    number: 79,
    numberNote: null,
    title: 'NHL 26',
    side: 'away',
  },
  {
    surname: 'MARTINEZ',
    position: 'RW',
    confidence: 'likely',
    faceoffsSeen: '1',
    gamesSeen: '1',
    number: 24,
    numberNote: null,
    title: 'NHL 27',
    side: 'home',
  },
  {
    surname: 'BRUNNER',
    position: 'LW',
    confidence: 'likely',
    faceoffsSeen: '1 (Dynamic High only)',
    gamesSeen: '1',
    number: null,
    numberNote: 'not readable',
    title: 'NHL 27',
    side: 'home',
  },
  {
    surname: 'LEHMANN',
    position: 'G',
    confidence: 'sure',
    faceoffsSeen: 'in net at 6+',
    gamesSeen: '2 on video, 15 in text rows',
    number: 1,
    numberNote: 'site data says 31',
    title: 'NHL 26 + 27',
    side: 'home',
  },
  {
    surname: 'WAGNER',
    position: 'G',
    confidence: 'sure',
    faceoffsSeen: 'in net at 3',
    gamesSeen: '2 on video, 10 in text rows',
    number: 1,
    numberNote: null,
    title: 'NHL 26 (NHL 27 text only)',
    side: 'away',
  },
]

/** The match key of a name: its last word, lower case ("Matteo Lehmann" gives "lehmann"). */
export function surnameKey(name: string): string {
  const words = name.trim().split(/\s+/)
  return (words[words.length - 1] ?? '').toLowerCase()
}

/** The engine's row for this player, by surname without case; null when the engine has none. */
export function aip1ForName(
  name: string,
  entries: readonly Aip1Entry[] = AIP1_ENTRIES,
): Aip1Entry | null {
  const key = surnameKey(name)
  if (key === '') return null
  return entries.find((e) => e.surname.toLowerCase() === key) ?? null
}
