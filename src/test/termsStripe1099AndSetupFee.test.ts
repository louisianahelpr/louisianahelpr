/**
 * THE TERMS NAME STRIPE AS THE 1099-K ISSUER AND DISCLOSE THE ONE-TIME SETUP
 * FEE IN THE FEE LIST (owner 2026-10-21, via the lead).
 *
 * 1. The Terms' tax section said "Helpr issues Form 1099-K". Helpr issues none:
 *    Stripe does (the Rules page and the Money page already say so;
 *    rulesTellTheTruthAbout1099). No Terms sentence may name Helpr (or "we")
 *    as the one who issues, sends or files a 1099.
 * 2. The one-time account setup fee (platform_settings.onboarding_fee_cents,
 *    taken from a Helpr's first payout by release-payout /
 *    process-scheduled-payouts, or added to a first post's checkout by
 *    create-payment) was missing from the "Fee model" row, whose "Total
 *    platform take" named only the Helpr fee. The owner kept the fee and asked
 *    for it there (2026-10-21).
 *    RETIRED 2026-12-15 ~7:45 PM (owner pop-up, audit V-006: "It's gone, fix the
 *    words"; onboarding_fee_cents is 0, nothing charged since 10-30): the Fee
 *    model row, and the Terms as a whole, now name no setup fee, and "Total
 *    platform take" was the service fee alone (since 2026-12-24 the line reads "What we keep from a Helpr’s pay",
 *    FTU-0951, with the other things we charge for named under it).
 *
 * Source scan with comments blanked (blankComments), scoped to the Fee model row.
 *
 * @mutate src/pages/info/legal/TermsSection.tsx | <p>Stripe issues <strong className="text-foreground">Form 1099-K</strong> | <p>Helpr issues <strong className="text-foreground">Form 1099-K</strong>
 * @mutate src/pages/info/legal/TermsSection.tsx | <p><strong className="text-foreground">What we keep from a Helpr’s pay:</strong> | <p><strong className="text-foreground">One-time account setup fee:</strong> once per account. A Helpr pays it out of their first payout.</p>\n            <p><strong className="text-foreground">What we keep from a Helpr’s pay:</strong>
 * @mutate src/pages/info/legal/TermsSection.tsx | <p><strong className="text-foreground">Urgent job fee:</strong> | <p>Setup: $2, once per account.</p>\n            <p><strong className="text-foreground">Urgent job fee:</strong>
 * @mutate src/pages/info/legal/TermsSection.tsx | <strong className="text-foreground">What we keep from a Helpr’s pay:</strong> only the service fee above, plus a card fee you owe for a refund you were at fault for. | <strong className="text-foreground">What we keep from a Helpr’s pay:</strong> the one-time account setup fee and the service fee above.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const terms = blankComments(
  readFileSync(resolve(__dirname, "../pages/info/legal/TermsSection.tsx"), "utf8"),
);
/** The Terms' visible words: JSX tags dropped, whitespace collapsed. */
function stripTags(src: string): string {
  // Until nothing changes (CodeQL js/incomplete-multi-character-sanitization): one pass can leave a tag behind.
  let out = src;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<[^>]+>/g, "");
  }
  return out;
}
const words = stripTags(terms).replace(/\s+/g, " ");

function feeModelRow(): string {
  const start = terms.indexOf('title="Fee model"');
  expect(start, "the Terms have a Fee model row").toBeGreaterThan(-1);
  const end = terms.indexOf("<PolicyRowItem", start);
  expect(end).toBeGreaterThan(start);
  return terms.slice(start, end);
}

describe("the Terms name Stripe as the 1099-K issuer", () => {
  it("the tax section says Stripe issues Form 1099-K", () => {
    expect(terms).toContain('<p>Stripe issues <strong className="text-foreground">Form 1099-K</strong> when federal thresholds are met');
  });

  it("no sentence names Helpr or we as the one who issues, sends or files a 1099", () => {
    const mentions = words.match(/[^.]*1099[^.]*/g) ?? [];
    // Inventory floor: the Terms talk about the 1099 in more than one place, so
    // an empty scan (the wrong file, or the words gone) cannot pass silently.
    expect(mentions.length).toBeGreaterThan(1);
    const claims = mentions.filter((s) =>
      /\b(Helpr|[Ww]e)\b[^.]*\b(issues?|sends?|files?|provides?|mails?)\b[^.]*1099/.test(s),
    );
    expect(claims).toEqual([]);
  });
});

describe("the Terms name no setup fee: it is retired (owner 2026-12-15, audit V-006)", () => {
  it("the Fee model row names no setup fee and no dollar figure; the platform take is the service fee", () => {
    const row = feeModelRow();
    const paras = row.match(/<p>/g) ?? [];
    expect(paras.length).toBeGreaterThan(3);
    expect(row).toContain('<strong className="text-foreground">What we keep from a Helpr’s pay:</strong> only the service fee above, plus a card fee you owe for a refund you were at fault for.</p>');
    expect(row).not.toMatch(/setup fee/i);
    expect(row).not.toMatch(/\$\d/);
  });

  it("no Terms sentence names a setup fee, and the Terms no longer read the fee setting", () => {
    expect(terms).not.toMatch(/setup fee/i);
    expect(terms).not.toMatch(/useOnboardingFeeCents|feeLabel/);
  });
});
