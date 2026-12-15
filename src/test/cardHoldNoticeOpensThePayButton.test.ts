/**
 * JOB-095 (audit 12-03): a failed, declined or needs-confirming card hold told the poster "Open the job to update your
 * card" / "to confirm it" / "to pay again" and linked /posts?job=<id>. My Posts drops an unpaid ('failed') job, so
 * the link only toasted, and no update-card or confirm control exists. The notice now links the job's own page and
 * names the button it has (Pay to post); a Posted deep link to an unpaid job opens that page too.
 *
 * @mutate supabase/functions/_shared/cardHold.ts | link: `/jobs/${job.id}`, | link: `/posts?job=${job.id}`,
 * @mutate supabase/functions/_shared/cardHoldCopy.ts | Open the job and tap Pay to post to use another card. | Open the job to update your card.
 * @mutate src/components/job-card/useManageDeepLink.ts |   return !!job && job.payment_status === "failed" && | return false && job.payment_status === "failed" &&
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { CARD_HOLD_COPY } from "../../supabase/functions/_shared/cardHoldCopy";
import { failedHoldOpensItsPage } from "@/components/job-card/useManageDeepLink";

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

describe("a card-hold problem notice leads to a button that exists (JOB-095)", () => {
  it("the poster's hold notices link the job's own page", () => {
    const src = code("supabase/functions/_shared/cardHold.ts");
    const at = src.indexOf("export async function notifyPosterOnce");
    expect(at).toBeGreaterThan(0);
    const fn = src.slice(at, src.indexOf("\n}\n", at));
    expect(fn).toContain("link: `/jobs/${job.id}`");
    expect(fn).not.toContain("/posts?job=");
  });
  it("each problem notice names Pay to post, never a control the page lacks", () => {
    const words = [CARD_HOLD_COPY.failed("Mow"), CARD_HOLD_COPY.captureRefused("Mow"), CARD_HOLD_COPY.confirm("Mow")];
    expect(words.length).toBe(3);
    for (const w of words) {
      expect(w).toContain("tap Pay to post");
      expect(w).not.toMatch(/update your card|to confirm it\.|Open the job to pay again/);
    }
  });
  it("a Posted deep link to a live job whose hold failed opens its page, not a toast", () => {
    expect(failedHoldOpensItsPage({ payment_status: "failed", status: "open" })).toBe(true);
    expect(failedHoldOpensItsPage({ payment_status: "failed", status: "cancelled" })).toBe(false);
    expect(failedHoldOpensItsPage({ payment_status: "unpaid", status: "cancelled" })).toBe(false);
    expect(failedHoldOpensItsPage(undefined)).toBe(false);
    expect(code("src/components/job-card/JobListPage.tsx")).toContain('(tab !== "posted" || failedHoldOpensItsPage(postedJobs.find((j) => j.id === deepLinkJobId)))');
  });
});
