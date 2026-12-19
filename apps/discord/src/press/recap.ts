import { type RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js'
import { RECAP_TEXT, decideRecap, type RecapSnapshotInput } from '../night-rules.ts'
import type { PressConfig } from './config.ts'
import type { InteractionInput } from './gateway.ts'
import { TEXT, type Reply } from './interactions.ts'

/**
 * `/recap`: ask for the night card on demand. The press process only WRITES a request row; the
 * `discord` service posts the card, so it always comes from Sped Bot (the webhook), never from a
 * reporter. Same people as `/scrum`: the GM and every member whose Discord is linked on the site. The
 * answer is private (ephemeral). Registered only while the night card switch is on
 * (`DISCORD_NIGHT_CARD=1`).
 */

/** What `/recap` reads and writes (one DB-backed implementation: recap-db.ts; fakes in tests). */
export interface RecapPort {
  getPlayerForDiscordUser(userId: string): Promise<{ playerId: number; name: string } | null>
  snapshot(): Promise<RecapSnapshotInput>
  /** Writes the manual request; null when one is already open (the unique index said no). */
  request(night: string, requestedBy: string): Promise<number | null>
}

const say = (text: string): Reply => ({ kind: 'ephemeral', text })

/** The `/recap` command. */
export function recapCommand(): RESTPostAPIChatInputApplicationCommandsJSONBody {
  return {
    name: 'recap',
    description: "Post the night card (the night's record, results and top scorers) in the channel",
  }
}

/** The command set with `/recap` added, only when the night card switch is on. The input is not changed. */
export function withRecapCommand(
  defs: readonly RESTPostAPIChatInputApplicationCommandsJSONBody[],
  nightCard: boolean,
): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const out = defs.filter((d) => d.name !== 'recap')
  if (nightCard) out.push(recapCommand())
  return out
}

export async function onRecapCommand(
  port: RecapPort,
  config: Pick<PressConfig, 'gmUserId'>,
  userId: string,
  now: Date,
): Promise<Reply> {
  if (userId !== config.gmUserId && (await port.getPlayerForDiscordUser(userId)) === null) {
    return say(TEXT.link)
  }
  const decision = decideRecap(await port.snapshot(), now)
  if (!decision.ok) return say(decision.text)
  const id = await port.request(decision.night, userId)
  // Lost a race with another request: the same answer as a waiting request.
  return say(id === null ? RECAP_TEXT.waiting : RECAP_TEXT.ok)
}

/** How the router opens the response, as in gateway.ts (`reply` = a private defer). */
export interface RecapPlan {
  kind: string
  open: 'reply'
  run: () => Promise<Reply>
}

/**
 * The plan for a `/recap` interaction, or null (the router goes on): not `/recap`, the switch is off,
 * or no port was given. With the switch off the command is not registered either.
 */
export function recapPlan(
  input: InteractionInput,
  config: Pick<PressConfig, 'gmUserId' | 'nightCard'>,
  port: RecapPort | undefined,
  now: () => Date,
): RecapPlan | null {
  if (input.type !== 'command' || input.name !== 'recap' || input.subcommand !== null) return null
  if (config.nightCard !== true || port === undefined) return null
  return {
    kind: 'recap',
    open: 'reply',
    run: () => onRecapCommand(port, config, input.userId, now()),
  }
}
