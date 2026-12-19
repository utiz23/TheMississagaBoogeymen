import type {
  DiscordGameResult,
  DiscordNightCard,
  DiscordUnlock,
  DiscordResult,
  DiscordStar,
} from '@eanhl/db/discord'
import { finalsPostLine, type ClubFinalsFacts } from './club-finals.ts'

export const CARDS_FILENAME = 'cards.png'

export interface WebhookEmbed {
  title: string
  url: string
  color: number
  description: string
  image?: { url: string }
}

export interface WebhookPayload {
  /** Always empty: a gamertag like "@everyone" must never ping anyone. */
  allowed_mentions: { parse: never[] }
  embeds: WebhookEmbed[]
  attachments?: { id: number; filename: string }[]
}

/** Mirrors apps/web/src/lib/result-colors.ts. */
const COLORS: Record<DiscordResult, number> = {
  WIN: 0x10b981,
  LOSS: 0xe84131,
  OTL: 0xf59e0b,
  DNF: 0x3a3839,
}

const ORDINALS = ['1st', '2nd', '3rd']

export function resultLabel(result: DiscordResult, overtime: boolean): string {
  switch (result) {
    case 'WIN':
      return overtime ? 'WIN (OT)' : 'WIN'
    case 'LOSS':
      return 'LOSS'
    case 'OTL':
      return 'OT LOSS'
    case 'DNF':
      return 'DNF'
  }
}

/** Backslash-escape every character Discord markdown treats as syntax. */
export function escapeMarkdown(text: string): string {
  return text.replace(/[\\*_~`|<>[\]()#:-]/g, '\\$&')
}

function starLine(s: DiscordStar, siteUrl: string): string {
  const ordinal = ORDINALS[s.rank - 1] ?? `${String(s.rank)}th`
  const name =
    s.kind === 'member' && s.playerId !== null
      ? `[${escapeMarkdown(s.gamertag)}](${siteUrl}/roster/${String(s.playerId)})`
      : s.kind === 'opponent' && s.teamAbbrev !== null
        ? `${escapeMarkdown(s.gamertag)} (${escapeMarkdown(s.teamAbbrev)})`
        : escapeMarkdown(s.gamertag)
  const parts = [`⭐ **${ordinal}**`, name, `**${s.score.toFixed(2)}**`]
  if (s.statLine !== '') parts.push(escapeMarkdown(s.statLine))
  return parts.join(' · ')
}

export function buildGameResultPayload(
  r: DiscordGameResult,
  opts: {
    siteUrl: string
    hasImage: boolean
    /** CF1's stored Club Finals state of the game; null or absent = not a Club Finals game. */
    clubFinals?: ClubFinalsFacts | null
  },
): WebhookPayload {
  const gameUrl = `${opts.siteUrl}/games/${String(r.matchId)}`
  const unix = Math.floor(Date.parse(r.playedAt) / 1000)
  const meta = [r.gameTitleName, r.gameMode, `<t:${String(unix)}:f>`]
    .filter((x): x is string => x !== null && x !== '')
    .join(' · ')
  const body =
    r.result === 'DNF' ? ['Game ended early.'] : r.stars.map((s) => starLine(s, opts.siteUrl))
  // The Club Finals line (CF2) sits first: only CF1's stored round, game and series numbers.
  const finals = opts.clubFinals == null ? [] : [finalsPostLine(opts.clubFinals)]
  const description = [...finals, meta, '', ...body, '', `[Full box score →](${gameUrl})`].join(
    '\n',
  )
  const title =
    `BGM ${String(r.scoreFor)} – ${String(r.scoreAgainst)} ${r.opponentName} · ${resultLabel(r.result, r.overtime)}`.slice(
      0,
      256,
    )

  const embed: WebhookEmbed = { title, url: gameUrl, color: COLORS[r.result], description }
  const payload: WebhookPayload = { allowed_mentions: { parse: [] }, embeds: [embed] }
  // A plain attachment, not embed.image: Discord shows it under the box, larger.
  if (opts.hasImage) payload.attachments = [{ id: 0, filename: CARDS_FILENAME }]
  return payload
}

/** A plain Discord message (no embed): text plus an attached graphic. */
export interface MessagePayload {
  /** `users` lists the one player a new-card post may ping; nothing else ever pings. */
  allowed_mentions: { parse: never[]; users?: string[] }
  content: string
  attachments?: { id: number; filename: string }[]
}

export const UNLOCK_FILENAME = 'unlock.png'

/**
 * One unlock: "**[NAME](<url>)** has unlocked **…**!" — markdown text, the
 * graphic attached under it. The <url> form stops Discord adding a link preview.
 */
export function buildUnlockPayload(
  u: DiscordUnlock,
  opts: { siteUrl: string; hasImage: boolean },
): MessagePayload {
  // Only a new card (tier, mythic) pings, and only the player it is about.
  const pingId = u.kind === 'tier' || u.kind === 'mythic' ? u.discordUserId : null
  const who = `**[${escapeMarkdown(u.name)}](<${opts.siteUrl}/roster/${String(u.playerId)}>)**${pingId === null ? '' : ` <@${pingId}>`}`
  const what = escapeMarkdown(u.subject)
  const content =
    u.kind === 'card_level'
      ? `${who} has reached **card level ${what}**!`
      : `${who} has unlocked the **${what}** card!`
  const payload: MessagePayload = {
    allowed_mentions: pingId === null ? { parse: [] } : { parse: [], users: [pingId] },
    content,
  }
  if (opts.hasImage) payload.attachments = [{ id: 0, filename: UNLOCK_FILENAME }]
  return payload
}

export const NIGHT_FILENAME = 'night.png'

/**
 * The night card: an embed like the game results (title "Friday night: 8-2-1", the night recap
 * article as its link when there is one, else /games) with the card image as a plain attachment,
 * `night.png`. Colour by the record: more wins than losses + OTL = win colour, equal = OTL colour,
 * else loss colour. The embed holds numbers and a weekday only, and `allowed_mentions` is empty
 * anyway: nothing on the card can ping anybody.
 */
export function buildNightPayload(
  card: DiscordNightCard,
  opts: { siteUrl: string; articleUrl: string | null; hasImage: boolean },
): WebhookPayload {
  const gamesUrl = `${opts.siteUrl}/games`
  const { wins, losses, otl } = card.record
  const color = wins > losses + otl ? COLORS.WIN : wins === losses + otl ? COLORS.OTL : COLORS.LOSS
  const title = `${card.dayLabel}${card.soFar ? ' so far' : ''}: ${card.recordText}`.slice(0, 256)
  const description = [
    ...(opts.articleUrl === null ? [] : [`[Read the night recap →](${opts.articleUrl})`]),
    `[All games →](${gamesUrl})`,
  ].join('\n')
  const payload: WebhookPayload = {
    allowed_mentions: { parse: [] },
    embeds: [{ title, url: opts.articleUrl ?? gamesUrl, color, description }],
  }
  if (opts.hasImage) payload.attachments = [{ id: 0, filename: NIGHT_FILENAME }]
  return payload
}
