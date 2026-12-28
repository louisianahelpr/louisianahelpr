import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { trackedFiles } from "./helpers/trackedFiles";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

/**
 * FTU-1456: the one-time fee has one name on the app's screens, "account setup fee" ("tarifa ... de configuración de
 * la cuenta" in Spanish). It used to read "setup fee" on some screens and "account setup fee" on others. It is shown
 * only with a real amount (Q2895 retired the fee), so this pins the name, not whether it appears. The server's
 * own lines (Stripe line item, payout label, notices, emails) still say "setup fee"; see KEEPS_BARE.
 *
 * @mutate src/lib/i18n/enDeliverFee.ts | After the one-time {fee} account setup fee, | After the one-time {fee} setup fee,
 * @mutate src/lib/i18n/esDeliverFee.ts | por la tarifa única de configuración de la cuenta." | por el cargo único de apertura."
 * @mutate src/components/quotes/QuotePriceStepper.tsx | after the one-time account setup fee | after the one-time setup fee
 */
const ROOT = resolve(__dirname, "../..");

/** Lines that keep the bare words, each `file::text on the line`, and why. */
const KEEPS_BARE: Record<string, string> = {
  "src/lib/i18n/enJobPoster.ts::jp.adminRemoveRefund": "staff words, drawn only by Admin > Jobs, Remove Job",
  "src/components/admin/adminusers/AdminUserRow.tsx::urgent bonus, tax and setup fee": "staff tooltip",
  "src/components/notificationPanel/notificationPanelHelpers.tsx::Setup fee coming back": "matches the stored notice title",
  "src/lib/i18n/enPostJob.ts::postJob.co.setupFee": "JOB-122: named like the Stripe line on the same payment (create-payment)",
  "src/pages/post-job/PaidAmountLine.tsx::pd.inAllBoth": "the same payment again, beside cardHoldCopy.ts's own 'setup fee' line",
  "src/pages/post-job/PaidAmountLine.tsx::pd.inAllFee": "the same payment again, beside cardHoldCopy.ts's own 'setup fee' line",
  // JPO-24: the lookup rows the paid screen's Spanish is typed against; the English is the server's own line, word for word.
  "src/lib/i18n/enQuotePages.ts::\"pd.heldFee\"": "cardHoldCopy.ts's held line",
  "src/lib/i18n/enQuotePages.ts::\"pd.savedFee\"": "cardHoldCopy.ts's scheduled line",
  "src/lib/i18n/enQuotePages.ts::\"pd.inAllFee\"": "PaidAmountLine.tsx's line",
  "src/lib/i18n/enQuotePages.ts::\"pd.inAllBoth\"": "PaidAmountLine.tsx's line",
  "src/lib/i18n/enMoneyPages.ts::mny.x.plSetupFee": "the payout line's own label, as stripe-payouts/payoutDetail.ts sends it",
};
const BARE = /(?<!account )setup fee\b/i;
const NAMED = /account setup fee/i;

describe("FTU-1456: the setup fee has one name", () => {
  it("no member screen or dictionary says a bare 'setup fee'", () => {
    const files = trackedFiles("src").filter((f) => /\.tsx?$/.test(f) && !f.startsWith("src/test/") && !/\.test\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(1000);
    const bare: string[] = [];
    let named = 0;
    for (const f of files) {
      const src = blankComments(readFileSync(resolve(ROOT, f), "utf8"));
      if (NAMED.test(src)) named += 1;
      for (const line of src.split("\n")) {
        if (!BARE.test(line)) continue;
        const kept = Object.keys(KEEPS_BARE).find((k) => k.startsWith(`${f}::`) && line.includes(k.slice(f.length + 2)));
        bare.push(kept ?? `${f}: ${line.trim()}`);
      }
    }
    expect(named).toBeGreaterThan(15);
    // Two-way: a line that stops saying it leaves the list too.
    expect(bare.sort()).toEqual(Object.keys(KEEPS_BARE).sort());
  });

  it("every English line with the name says it the same way in Spanish", () => {
    const keys = (Object.keys(en) as (keyof typeof en)[]).filter((k) => NAMED.test(en[k]));
    expect(keys.length).toBeGreaterThan(18);
    const off = keys.filter((k) => !/tarifa (única )?de configuración de la cuenta/i.test(es[k]));
    expect(off.map((k) => `${k}: ${es[k]}`)).toEqual([]);
  });
});
