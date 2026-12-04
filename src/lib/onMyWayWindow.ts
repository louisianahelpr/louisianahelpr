/**
 * When "I'm on my way" turns on in the tracker: 2 hours before the start (owner, 2026-08-24; the server's
 * helper_mark_on_the_way refuses earlier with on_the_way_too_early). The card's face starts showing the step 3 hours
 * before (ON_MY_WAY_LEAD_MS, owner 2026-10-23); between the two it shows it greyed with when it turns on (FTU-0515),
 * so the face never offers a step the tracker draws disabled.
 */
export const ON_MY_WAY_UNLOCK_BEFORE_MS = 2 * 3_600_000;
