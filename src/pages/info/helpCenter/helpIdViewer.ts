/**
 * FTU-0920 / FTU-0921 / FTU-1527: is the ID check on, for the person READING the Help Center?
 *
 * Help's answers are plain getters (they also feed the support AI's knowledge and the Spanish twin), so they cannot
 * call a hook. They used to read identityCheckOn(), the signed-in member's switch store, which is false for every
 * signed-out visitor: a guest was told no ID is ever checked while /safety and /terms (useIdCheckOnForViewer) told the
 * same guest it is. HelpCenter now publishes useIdCheckOnForViewer() here on every render, so a guest reads the guest
 * answer and a member their own.
 *
 * Before anything is published (the generated support-AI knowledge, a first read) it is OFF, the same as
 * ID_CHECK_BEFORE_ANSWER in src/lib/useIdCheckOnForViewer.ts: identity_check is off on prod (read 12-26). Turning the
 * switch on for everyone also means turning both on and regenerating helpKnowledge.ts, which cannot read the switch.
 * Guards: src/pages/info/helpCenter/helpIdCheckAnswer.test.ts, src/test/idClaimsWaitForTheSwitch1226.test.tsx.
 */
let viewerOn = false;

/** The answer Help's getters read. */
export function helpIdOn(): boolean {
  return viewerOn;
}

/** HelpCenter publishes useIdCheckOnForViewer() here; tests set it directly. */
export function setHelpIdOn(next: boolean): void {
  viewerOn = next;
}
