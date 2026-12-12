/**
 * AUD31-25 (audit 10-31, Legal): the Terms said "Declutter emails you only about money", but the Pickups email switch is
 * on by default and pickup and no-show notices are emailed through it (as are price drops and Wanted matches). The
 * Terms now name what is emailed, from the same switch table Settings shows (declutterRows): the rows with no email
 * switch are app only (none since DEC-470, 20261210150000: Listings emails a held, needs-a-change or came-down listing); Sales and Refunds receipts are always emailed; the rest email unless turned off.
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | pickups, refunds, price drops and Wanted matches are emailed too | pickups are emailed too
 * @mutate src/pages/info/legal/TermsSection.tsx | So is a listing that needs a check or a change, or comes down; other listing updates come only | Listings come only
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { declutterRows } from "@/components/notificationPreferences/constants";

const terms = blankComments(readFileSync(resolve(__dirname, "../pages/info/legal/TermsSection.tsx"), "utf8"));
const APP_ONLY = "In the app only, no email for this";

describe("AUD31-25: the Terms say which Declutter notices are emailed", () => {
  it("names every Declutter switch the way Settings treats its email", () => {
    expect(declutterRows.length).toBeGreaterThan(7);
    expect(terms).not.toContain("emails you only about money");
    const sentence = terms.match(/<p>Declutter always emails[^<]*<\/p>/)?.[0] ?? "";
    expect(sentence).not.toBe("");
    const appOnly = declutterRows.filter((r) => r.noEmailSwitch === APP_ONLY).map((r) => r.label.toLowerCase());
    const optional = declutterRows.filter((r) => !r.noEmailSwitch).map((r) => r.label.toLowerCase());
    // H1 (Declutter buy audit 11-08, 20261108202546): offers, buying & selling, pickups and refunds notices email too.
    // Q1-10 (fix queue 1203): questions and answers are emailed now, through their own switch (email_declutter_questions).
    expect(appOnly).toEqual([]);
    expect(sentence).toContain("So is a listing that needs a check or a change, or comes down; other listing updates come only as a push notification and in-app alert.");
    // DEC-035 (fix queue 1203): the "Wanted matches" row is now "Wanted and saved searches" (the save-search sheet names it).
    // FTUD batch (land #5259, 12-11): the "Offers" row is now "Offers and free asks" (one switch, same email); the
    // Terms' "Offers" still names it, as "Wanted matches" names the renamed Wanted row above.
    expect(optional).toEqual(["listings", "offers and free asks", "questions", "buying & selling", "pickups", "refunds", "price drops", "wanted and saved searches"]);
    expect(sentence).toContain("Offers, questions, buying and selling updates, pickups, refunds, price drops and Wanted matches are emailed too unless you turn their email off in Settings.");
    expect(sentence).toContain("always emails your sale, payout and refund receipts");
  });
});
