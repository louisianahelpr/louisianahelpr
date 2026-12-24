// @mutate supabase/functions/_shared/stalledCompletion.ts | return first ? `Waiting on ${first} to mark it done` : STALLED_APPROVE_DISABLED_LABEL; | return STALLED_APPROVE_DISABLED_LABEL;
/** JOB-282: the stalled box names the Helpr, and the dialog title is the chip's words in sentence case. */
import { describe, expect, it } from "vitest";
import {
  STALLED_APPROVE_DETAIL_TITLE,
  STALLED_APPROVE_DISABLED_LABEL,
  stalledApproveDisabledLabel,
} from "../../supabase/functions/_shared/stalledCompletion";

describe("JOB-282", () => {
  it("names the Helpr by first name, falling back to 'your Helpr'", () => {
    expect(stalledApproveDisabledLabel("Lexi Lombas")).toBe("Waiting on Lexi to mark it done");
    expect(stalledApproveDisabledLabel(null)).toBe("Waiting on your Helpr to mark it done");
    expect(stalledApproveDisabledLabel("  ")).toBe(STALLED_APPROVE_DISABLED_LABEL);
    expect(STALLED_APPROVE_DISABLED_LABEL).not.toContain("the Helpr");
  });
  it("the dialog is titled with the chip's words", () => {
    expect(STALLED_APPROVE_DETAIL_TITLE).toBe("What happens next?");
  });
});
