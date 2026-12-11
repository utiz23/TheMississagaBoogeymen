import type { ReadyBot, ReadyRest } from './ready-rest.ts'
import type { AllowedMentions } from './ready-text.ts'
import type { ReadyAuditRow, ReadyMember, ReadyStore } from './ready.ts'

/** Fakes for the ready ping tests: an in-memory audit table and a recording Discord. */

export const IDS = {
  silky: '100000000000000001',
  stick: '100000000000000002',
  henry: '100000000000000003',
  sam: '100000000000000004',
  cam: '100000000000000005',
  joey: '100000000000000006',
  homie: '100000000000000007',
  stranger: '100000000000000099',
} as const

export const MEMBERS: ReadyMember[] = [
  { playerId: 3, gamertag: 'Stick Menace', name: 'Stick', discordUserId: IDS.stick, games: 173 },
  { playerId: 2, gamertag: 'silkyjoker85', name: 'Silky', discordUserId: IDS.silky, games: 159 },
  { playerId: 1, gamertag: 'HenryTheBobJr', name: 'Henry', discordUserId: IDS.henry, games: 147 },
  { playerId: 8, gamertag: 'Ordinary_Samich', name: 'Sam', discordUserId: IDS.sam, games: 106 },
  { playerId: 6, gamertag: 'camrazz', name: 'Cam', discordUserId: IDS.cam, games: 88 },
  { playerId: 5, gamertag: 'JoeyFlopfish', name: 'Joey', discordUserId: IDS.joey, games: 60 },
  { playerId: 11, gamertag: 'MrHomiecide', name: 'Homie', discordUserId: IDS.homie, games: 41 },
  // A member with no Discord ID stored: never tagged, never counted.
  { playerId: 20, gamertag: 'NoDiscord', name: 'NoDiscord', discordUserId: null, games: 5 },
]

export interface SentMessage {
  bot: ReadyBot
  content: string
  allowed: AllowedMentions
  image: boolean
  replyTo?: string
  id: string
}

export function makeFakes(opts?: {
  members?: ReadyMember[]
  finals?: Awaited<ReturnType<ReadyStore['openFinals']>>
  titleId?: number | null
  /** The win streak the fake store returns; 'fail' makes the read throw. Default 0. */
  streak?: number | 'fail'
}) {
  const audit: ReadyAuditRow[] = []
  const sent: SentMessage[] = []
  const reactions = { yes: [] as string[], no: [] as string[] }
  const added: string[] = []
  const state = {
    finals: opts?.finals ?? null,
    failSend: false,
    failWriteKind: null as string | null,
  }
  let n = 0
  const store: ReadyStore = {
    activeTitleId: () => Promise.resolve(opts?.titleId === undefined ? 7 : opts.titleId),
    members: () => Promise.resolve(opts?.members ?? MEMBERS),
    winStreak: () =>
      opts?.streak === 'fail'
        ? Promise.reject(new Error('streak read failed'))
        : Promise.resolve(opts?.streak ?? 0),
    openFinals: () => Promise.resolve(state.finals),
    audit: (since) => Promise.resolve(audit.filter((r) => r.at >= since)),
    write: (entry, at) => {
      if (state.failWriteKind === entry.kind) return Promise.reject(new Error('write failed'))
      audit.push({ at, ...entry })
      return Promise.resolve()
    },
  }
  const rest: ReadyRest = {
    send: (bot, content, allowed) => {
      if (state.failSend) return Promise.reject(new Error('Discord bot HTTP 500'))
      n += 1
      const id = `9000${String(n)}`
      sent.push({ bot, content, allowed, image: false, id })
      return Promise.resolve(id)
    },
    sendImage: (bot, content, allowed, _png, replyTo) => {
      n += 1
      const id = `9000${String(n)}`
      sent.push({ bot, content, allowed, image: true, replyTo, id })
      return Promise.resolve(id)
    },
    react: (_bot, _id, emoji) => {
      added.push(emoji)
      return Promise.resolve()
    },
    reactors: (_bot, _id, emoji) =>
      Promise.resolve(emoji === '✅' ? [...reactions.yes] : [...reactions.no]),
  }
  const renders: { titleId: number; playerIds: number[] }[] = []
  const render = (titleId: number, playerIds: readonly number[]): Promise<Uint8Array> => {
    renders.push({ titleId, playerIds: [...playerIds] })
    return Promise.resolve(new Uint8Array([137, 80, 78, 71]))
  }
  const logs: string[] = []
  return { audit, sent, reactions, added, state, store, rest, render, renders, logs }
}
