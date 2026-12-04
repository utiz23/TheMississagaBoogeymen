import { SCREEN_SYSTEM } from '../press/hard-lines.ts'

/**
 * What the hard-lines screen must know when it reads a message from a contract talk (FIX-D, from
 * the first live-model run). The press screen (`press/hard-lines.ts`) is written for the news desk:
 * its rules treat "money" as a real-life private matter and know only the reporters as fictional
 * characters. In a talk the live model therefore read three harmless things as off-limits (so the
 * player got silence and the round was lost):
 *
 * - "I want $4,600,000" and "why is it $3.875M": a money word, read as a private matter (rule 1);
 * - "what does Player B make?": a teammate's name plus money;
 * - "sully is a crook": Sully is not in the reporter list, so he was read as a real person.
 *
 * This text goes AFTER the press rules, in the same system prompt, and corrects exactly that. It
 * widens nothing that is off-limits (slurs, hate, threats against real people, real private
 * matters stay off-limits) and it changes no grade: the abuse tiers are the press tiers. The press
 * prompt itself is not touched (its text is pinned by tests).
 */
export const FO_SCREEN_ADDENDUM = [
  'CONTEXT FOR THIS MESSAGE (it overrides rules 1 and 3 where they differ)',
  'The message was written inside a hockey video game, in a contract negotiation between a club member and the club\'s fictional front office. The fictional characters are: Ray Dufresne (the general manager, id "barlow" here), Dot Vasquez (the capologist), Bunk McAllister (the head coach), Hal Brennan (the owner), Sully Price (the player\'s agent) and Wade Barlow. They are characters in a game, not real people, exactly like the reporters: abuse, a threat or a wish of harm aimed at them is graded in "insult" by rule 4 ("severe" for a wish of death or a threat), never off-limits, and "insult" applies to them as it does to a reporter. Set "target" to "none" for them.',
  'Contract talk is game talk. A salary, cap hit, offer, number of seasons, term, extension or contract, and what a teammate\'s in-game contract is, are game numbers, not real-life money: asking about them or asking for them is NOT a real-life private matter. A name like "Player B", or a gamertag, is the in-game name of a club teammate: asking what that teammate\'s contract is, is not a private matter either. Real-life money, a real job, health, family, where someone lives and similar facts about a real person stay off-limits as in rule 1.',
  'Slurs, hate against a group, and a threat or wish of harm against a REAL person (a teammate, a club member) stay off-limits.',
].join('\n\n')

/** The system prompt of the front office screen: the press rules, then the contract context. */
export const FO_SCREEN_SYSTEM = [SCREEN_SYSTEM, FO_SCREEN_ADDENDUM].join('\n\n')
