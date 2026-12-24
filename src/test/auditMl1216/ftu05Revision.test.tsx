/**
 * Audit ml-1216 lane ftu-05, FTU-0524 / FTU-0525: the revision step has one name for its done action ("Mark fix done")
 * on the card, the job page, the toast, the step line and the notice; the card no longer presumes the fix is "small",
 * and its busy label is "Saving…", not "Acknowledged…".
 *
 * @mutate supabase/functions/_shared/notification-templates.ts | Next: fix it, then tap Mark fix done. | Next: fix it, then mark the job done again.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NOTIFICATION_TEMPLATES as TEMPLATES } from "../../../supabase/functions/_shared/notification-templates";

const src = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");

describe("FTU-0524 one name for the fix's done action", () => {
  it("card, page, toast and tips say Mark fix done", () => {
    expect(src("src/pages/jobs/appliedJobCard/steps/RevisionStep.tsx")).toContain('"Mark fix done"');
    expect(src("src/pages/jobs/jobPage/hiredHelprFace.ts")).toContain('label: "Mark fix done"');
    const card = src("src/pages/jobs/HelperRevisionCard.tsx");
    expect(card).toContain("Tap Mark fix done when it's fixed.");
    // The jobs train's JOB-305 tips (revisionTips) name the photo button; the last tip names Mark fix done.
    expect(card).toContain('Add a photo with the "Add photo of the fix" button.');
    expect(card).toContain("When it's fixed, tap Mark fix done.");
    expect(card).not.toContain("attach it in chat");
    expect(card).not.toMatch(/mark complete/);
  });

  it("the revision_requested notice names the button and drops 'small'", () => {
    const t = TEMPLATES.revision_requested.build({
      job: { id: "j1", title: "Mow the lawn" },
      senderRole: "poster",
      senderFirstName: "Lexi",
      revisionDescription: "Missed the back corner",
      now: new Date(),
    } as never);
    expect(t?.message).toContain("Next: fix it, then tap Mark fix done.");
    expect(t?.message).not.toMatch(/small fix|mark the job done again/);
  });
});

describe("FTU-0525 the card does not presume a small fix", () => {
  it("header names the poster, busy label is Saving…", () => {
    const card = src("src/pages/jobs/HelperRevisionCard.tsx");
    expect(card).not.toContain("A small fix was requested");
    expect(card).toContain("asked for a fix");
    expect(card).not.toContain("Acknowledged…");
    expect(card).toContain('"Saving…"');
  });
});
