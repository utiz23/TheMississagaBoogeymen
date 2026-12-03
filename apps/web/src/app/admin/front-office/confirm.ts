/**
 * FO3 (front office step 1, design 15): when the operator overrides or undoes HIS OWN deal, he
 * types the player's name first. This is the one comparison, used by the front office admin
 * actions and by the GM edit on /admin/contracts. Case and extra spaces do not matter; an empty
 * name never matches.
 */
export function normalizeName(v: string): string {
  return v.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function namesMatch(typed: string | null, expected: string): boolean {
  if (typed === null) return false
  const want = normalizeName(expected)
  return want !== '' && normalizeName(typed) === want
}
