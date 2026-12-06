/**
 * Short player label: the Pair Win Matrix headers and row labels, and the Lines tab cards.
 *
 * Rules (in order):
 *   1. If a player_name is set with a space, use the **last word** ("Igor
 *      Orlov" → "Orlov").
 *   2. If a player_name is set without a space, use it verbatim ("Silky").
 *   3. Otherwise derive from the gamertag: strip trailing digits and pick the
 *      first underscore- or dash-separated chunk ("HighFortniteGuy" stays the
 *      same; "Bill_Hicks4_Life" → "Bill"; "silkyjoker85" → "silkyjoker").
 *
 * Tooltips on the same labels still show the full gamertag for identity.
 */
export function displayAlias(playerName: string | null, gamertag: string): string {
  if (playerName !== null && playerName.trim() !== '') {
    const trimmed = playerName.trim()
    const parts = trimmed.split(/\s+/)
    const last = parts[parts.length - 1]
    return last !== undefined && last !== '' ? last : trimmed
  }
  const cleaned = gamertag.replace(/[0-9]+$/, '').replace(/[_-]+$/, '')
  const firstChunk = cleaned.split(/[_\s-]+/)[0]
  return firstChunk !== undefined && firstChunk.length > 0 ? firstChunk : gamertag
}
