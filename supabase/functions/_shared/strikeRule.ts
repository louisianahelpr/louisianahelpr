/**
 * F466/F502 (whole-app audit 11-10, lead confirmed): the ONE wording of the strike rules, used by every member strike
 * email and push. The enforcement code applies two ladders side by side, and this states exactly what each does:
 *   - strikes from our team: admin-user-actions formal_warning (count of warning/final_warning rows; 3rd = 7 days);
 *   - automatic flags: public.auto_restrict_repeat_violators (own types, last 7 days; 2nd = 7 days, 3rd = 30 days).
 * The same two sentences are written verbatim into that trigger's member notices
 * (supabase/migrations/20261110200605_strike_rule_one_wording.sql); src/test/strikeRuleOneWording.test.ts checks
 * both copies match byte for byte. No apostrophes, so the SQL copy needs no escaping.
 */
export const STRIKE_RULE =
  'Strikes from our team: the 1st is a warning, the 2nd is a final warning, and the 3rd suspends your account for 7 days. Automatic flags from our system, counted over 7 days: the 1st is a final warning, the 2nd suspends your account for 7 days, and the 3rd suspends it for 30 days.'

/**
 * FTU-1650 (fix queue 1203, Q3-44): a strike push or email used to carry the whole two-ladder STRIKE_RULE, which a
 * lock screen cuts off and a first-time member can't read at a glance. A team strike now says only the NEXT step on
 * the team ladder (admin-user-actions formal_warning: 1st = warning, 2nd = final warning, 3rd and every one after =
 * 7-day pause), and the push opens the member's own Warnings tab, which shows the ladder they are on.
 * `strikesSoFar` is the member's team-strike count after this message (0 for a warning with no strike added).
 */
export function teamStrikeNextStep(strikesSoFar: number): string {
  if (strikesSoFar <= 0) return 'If our team adds a strike, the 1st is a warning.'
  if (strikesSoFar === 1) return 'Your next strike from our team is a final warning.'
  if (strikesSoFar === 2) return 'One more strike from our team pauses your account for 7 days.'
  return 'Each strike from our team from now on pauses your account for 7 days.'
}

/** Where a strike push opens: the member's own Warnings tab, not the general rules page. */
export const STRIKE_PUSH_LINK = '/profile?tab=warnings'

/** A push line for a team strike: the reason, any extra sentence, then "strike N of 3" and where to tap. */
export function strikePushBody(reason: string, strikeNumber: number, extra = ''): string {
  return [asSentence(reason), extra.trim(), `This is strike ${strikeNumber} of 3. Tap to see what happens next.`].filter(Boolean).join(' ')
}

/** An admin note as a sentence: trimmed, with a closing period when it has none. */
export function asSentence(text: string): string {
  const r = text.trim()
  return r && !/[.!?]$/.test(r) ? `${r}.` : r
}
