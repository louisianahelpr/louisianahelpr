/**
 * Round 4 (PR #5364, owner decisions 2026-12-22) changed what the money code does. The Terms and the
 * Community rules must say the same. Each row is one changed behaviour and the sentence that states it;
 * GONE holds the promises the code no longer keeps.
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | On a job with one Helpr, payment is never released on a timer. | Payment is never released on a timer.
 * @mutate src/pages/info/legal/CommunitySection.tsx | on a job with one Helpr, nothing is released on a timer. | nothing is released on a timer.
 * @mutate src/pages/info/legal/TermsSection.tsx | with any raise added in full, paid to the exact cent. | with any raise added in full, paid in whole dollars rounded down.
 * @mutate src/pages/info/legal/CommunitySection.tsx | has 24 hours to pick a new date; if they don’t, the job is cancelled and they get everything they paid back. | gets most of their money back.
 * @mutate src/lib/reliabilityLadder.ts | A final warning ends after 90 days | A final warning ends after 60 days
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { FINAL_WARNING_ENDS } from "@/lib/reliabilityLadder";

/** Tags out, repeated until none is left: one pass can join two halves into a new tag. */
const withoutTags = (html: string) => {
  let prev: string;
  let out = html;
  do {
    prev = out;
    out = prev.replace(/<[^>]+>/g, "");
  } while (out !== prev);
  return out;
};
const page = (f: string) =>
  withoutTags(blankComments(readFileSync(`src/pages/info/legal/${f}`, "utf8"))).replace(/\s+/g, " ");
const TERMS = page("TermsSection.tsx");
const RULES = page("CommunitySection.tsx");

const SAYS: [id: string, where: string, text: string][] = [
  ["JOB-508", TERMS, "On a job with one Helpr, payment is never released on a timer."],
  ["JOB-508", TERMS, "a Helpr who finishes before the rest of the crew is approved on their own {APPROVAL_WINDOW_HOURS} hours after marking their part done"],
  ["JOB-508", RULES, "on a job with one Helpr, nothing is released on a timer. On a crew job, a Helpr who finishes before the rest is approved on their own after {APPROVAL_WINDOW_HOURS} hours"],
  ["FTU-0805", TERMS, "for a job or a delivery, is paid to the exact cent."],
  ["FTU-0805", TERMS, "with any raise added in full, paid to the exact cent."],
  ["JOB-112", TERMS, "You can pay from your bank only when the job starts 7 or more days away."],
  ["JOB-099", TERMS, "the gift pays first, and a card for the rest is charged only when a Helpr accepts."],
  ["JOB-454", TERMS, "The Helpr has 2 days to answer."],
  ["JOB-576", TERMS, "If our team decides the Helpr should not be paid, the job is cancelled and the person who posted is refunded."],
  ["FTU-0293", TERMS, "A full refund is what was paid, less the card or bank processing cost"],
  ["JOB-389", TERMS, "we hold the tip and send it in full once they can."],
  ["JOB-392", TERMS, "your maximum covers the whole crew."],
  ["JOB-379", TERMS, "If the tipper’s bank takes a tip back, that amount comes out of the Helpr’s balance"],
  ["V-622", TERMS, "or everything you paid if the item was not as described"],
  ["JOB-417", RULES, "has 24 hours to pick a new date; if they don’t, the job is cancelled and they get everything they paid back."],
  ["JOB-503", RULES, "Removing a Helpr who already accepted from a crew that is still filling, less than 24 hours before the start, counts as a late cancel."],
  ["JOB-505", RULES, "On a crew job, you can back out until 2 hours before the start."],
  ["FTU-0555", RULES, "If you haven’t set out, you can still back out after the start time, but it counts as a late cancel."],
];

const GONE = [/(?<!with one Helpr, )payment is never released on a timer/i, /rounded down|keeps? the (?:leftover )?cents/i, /(?<!with one Helpr, )nothing is released on a timer/i];

describe("the Terms and Rules state what round 4's code does", () => {
  it("lists every changed behaviour", () => expect(new Set(SAYS.map(([id]) => id)).size).toBeGreaterThanOrEqual(14));

  it.each(SAYS)("%s", (_id, where, text) => expect(where).toContain(text));

  it.each(GONE)("no longer promises %s", (re) => {
    expect(TERMS).not.toMatch(re);
    expect(RULES).not.toMatch(re);
  });

  it("FTU-1652: both strike ladders say when a final warning ends", () => {
    expect(FINAL_WARNING_ENDS).toContain("A final warning ends after 90 days with no new strike");
    expect(RULES.match(/\{FINAL_WARNING_ENDS\}/g)).toHaveLength(2);
  });
});
