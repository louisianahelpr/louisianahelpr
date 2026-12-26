import { useAuthReady } from "@/hooks/useAuthReady";
import { useIdentityCheckLastAnswerStore } from "@/lib/identityCheckSwitch";
import { useGuestIdCheckAnswer } from "@/lib/guestIdCheckAnswer";

/**
 * What a reader is told about the ID check BEFORE the switch is read (a guest's or a member's first paint, the legal text
 * drawn at build time and served to Google) and when that read fails: OFF. identity_check is off on prod (read 12-26), and
 * a promise of a check that is not made is worse than saying nothing, so an ID sentence shows only once the switch is
 * known to be on (final review 12-26; it was ON from 11-09). Guard: src/test/idClaimsWaitForTheSwitch1226.test.tsx.
 *
 * Q2788: a guest asks identity_check_on_for_everyone() (migration 20261115181414: one boolean, granted to anon;
 * features_open_to_everyone still answers only the section switches), so a guest reads the ID rule once the server says
 * it is on for everyone.
 */
export const ID_CHECK_BEFORE_ANSWER = false;

/**
 * Is the ID check on, for THIS viewer, signed in or not?
 *
 * L003 (landing audit 11-09, High): the public Privacy and Terms pages read the member's switch answer, false for every
 * signed-out visitor, so they told guests ID was optional while the owner's rule (OWNER-DECISIONS.md, 10-30) checks an
 * ID once per account. A member reads their own switch, as before; a guest, ID_CHECK_BEFORE_ANSWER.
 *
 * Page settle (prod-audit 11-15, /profile?tab=legal at 375, CLS 0.035): until the member's switch has a real answer
 * (useIdentityCheckLastAnswerStore: null = not known, kept through a failed refetch) the member reads what the page
 * already said before the session was known, ID_CHECK_BEFORE_ANSWER, so the page does not move while the switch is off;
 * a real "on" adds the ID sentence, and a failed refetch after an answer keeps that answer.
 * Guard: src/pages/info/legal/termsIdLineHoldsUntilAnswer.test.tsx.
 */
export function useIdCheckOnForViewer(): boolean {
  const memberAnswer = useIdentityCheckLastAnswerStore();
  const { user, isReady } = useAuthReady();
  const guestAnswer = useGuestIdCheckAnswer(isReady && !user);
  if (!isReady) return ID_CHECK_BEFORE_ANSWER;
  if (!user) return guestAnswer ?? ID_CHECK_BEFORE_ANSWER;
  return memberAnswer ?? ID_CHECK_BEFORE_ANSWER;
}

/** The owner's rule (10-30) in one clause, for the legal pages' short versions. */
export const ID_ONCE_PER_ACCOUNT =
  "a photo ID, checked once per account: the first time you send a Helpr an offer, get hired or take a delivery";
