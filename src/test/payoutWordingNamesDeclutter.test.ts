/**
 * AUD31-56 (audit 10-31, Money): payout wording named only jobs, though the same bank also gets Declutter sales and
 * delivery pay: the "Payout account verified" notice ("receive payments for completed jobs", sent from both writers,
 * accountUpdated.ts and connectGateSync.ts) and Money's bank card ("when jobs are completed"). Each now names all three.
 *
 * @mutate supabase/functions/stripe-webhook/handlers/accountUpdated.ts | You can now get paid for jobs, Declutter sales and deliveries. | You can now receive payments for completed jobs.
 * @mutate supabase/functions/_shared/connectGateSync.ts | You can now get paid for jobs, Declutter sales and deliveries. | You can now receive payments for completed jobs.
 * @mutate src/components/PayoutSetupForm.tsx | Declutter sales and deliveries go there once they're done. Stripe then sends | Pay goes there when jobs are completed. Stripe then sends
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const code = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const SITES = [
  "supabase/functions/stripe-webhook/handlers/accountUpdated.ts",
  "supabase/functions/_shared/connectGateSync.ts",
  "src/components/PayoutSetupForm.tsx",
];

describe("AUD31-56: payout wording names everything the bank is paid for", () => {
  it("no site says payouts are for jobs only", () => {
    for (const f of SITES) {
      const src = code(f);
      expect(src.length, f).toBeGreaterThan(1000);
      expect(src, f).not.toMatch(/payments for completed jobs|when jobs are completed/);
    }
  });

  // FTU-1446: "Payouts are on" (was "Payout account verified ... You can now get paid").
  it("both senders of 'Payouts are on' say the same words, naming Declutter sales and deliveries", () => {
    const words = SITES.slice(0, 2).map((f) => /"Your bank is added\. ([^"]+)"/.exec(code(f))?.[1]);
    expect(words[0]).toBe("Pay for jobs, Declutter sales and deliveries goes there.");
    for (const f of SITES.slice(0, 2)) expect(code(f)).not.toMatch(/You can now get paid|Payout account verified"/);
    expect(words[1]).toBe(words[0]);
    // Q4-71 review (JOB-341): the card now says job pay and Declutter sales and deliveries in two plain sentences.
    expect(code(SITES[2])).toContain("Job pay goes to your Stripe balance");
    expect(code(SITES[2])).toContain("Declutter sales and deliveries go there once they're done.");
  });
});
