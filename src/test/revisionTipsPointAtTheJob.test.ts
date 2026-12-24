/**
 * JOB-305: the fix tips told the Helpr to put the after photo in chat, where the approve sheet never looks
 * (it reads jobs.proof_after_urls), and to "mark complete". They now name the row's real controls.
 * @mutate src/pages/jobs/HelperRevisionCard.tsx | `When it's fixed, tap Mark fix done. | `When it's fixed, mark complete.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const { revisionTips } = await import("@/pages/jobs/HelperRevisionCard");

describe("JOB-305", () => {
  it("names the poster, the fix photo button, Report a problem and Mark fix done (the button's name, FTU-0524)", () => {
    const tips = revisionTips("Sam");
    expect(tips.join(" ")).not.toMatch(/in chat|mark complete|—/);
    expect(tips[0]).toBe('Add a photo with the "Add photo of the fix" button. It goes on the job, where Sam checks it before paying.');
    expect(tips).toContain("Don't agree with the request? Message Sam, or tap More > Report a problem and our team will look.");
    expect(tips[3]).toBe("When it's fixed, tap Mark fix done. Sam then has 3 days to check it.");
  });
  it("falls back to the role words with no name", () => {
    expect(revisionTips(null)[3]).toBe("When it's fixed, tap Mark fix done. They then have 3 days to check it.");
    expect(revisionTips(null)[1]).toBe("Not sure what they mean? Message the person who posted this job.");
  });
});
