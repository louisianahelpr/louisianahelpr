/**
 * JOB-349: stripe-connect `status` answers 403 for a payout account it will not use (ban-evasion match). The status
 * fetcher threw it, so the form said "we just couldn't reach Stripe" with a Retry that got the same 403 forever.
 * Now the 403 carries code payout_account_blocked, the fetcher returns it as a blocked status, and the form shows the
 * real sentence with Help and no Retry (rendered in PayoutSetupForm.test.tsx).
 * @mutate src/lib/payoutSetupQueries.ts | return (await functionErrorBody(err))?.code === "payout_account_blocked"; | return true;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { payoutAccountBlocked } from "@/lib/payoutSetupQueries";

const fnError = (status: number, body: unknown) =>
  Object.assign(new Error("Edge Function returned a non-2xx status code"), {
    context: new Response(JSON.stringify(body), { status }),
  });

describe("JOB-349: a blocked payout account is an answer, not 'couldn't reach Stripe'", () => {
  it("the 403 with the code is blocked; nothing wider", async () => {
    const body = { error: "This payout account can't be used. Please contact support.", code: "payout_account_blocked" };
    expect(await payoutAccountBlocked(fnError(403, body))).toBe(true);
    expect(await payoutAccountBlocked(fnError(403, { error: "x" }))).toBe(false);
    expect(await payoutAccountBlocked(fnError(500, body))).toBe(false);
    expect(await payoutAccountBlocked(new Error("Failed to fetch"))).toBe(false);
  });

  it("the server sends the code, and the fetcher returns before it reports", () => {
    const edge = blankComments(readFileSync("supabase/functions/stripe-connect/index.ts", "utf8"));
    expect(edge).toContain('code: "payout_account_blocked"');
    const src = blankComments(readFileSync("src/lib/payoutSetupQueries.ts", "utf8"));
    const status = src.slice(src.indexOf("export async function fetchPayoutStatus"), src.indexOf("export async function fetchPayoutMethods"));
    const i = status.indexOf("if (await payoutAccountBlocked(err)) return { ...NO_PAYOUT_ACCOUNT, blocked: true };");
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(status.indexOf("report(err"));
  });
});
