/**
 * Audit 11-30 Jobs, the smaller fixes:
 *   Medium #23: a Helpr who already sent the fix read "Fix it, then tap Mark fix done by Thu, Nov 12" 18 days later. "Sent" is
 *     the tracker's own test (workIsBackWithHelper), so the box says "You sent the fix on <day>."; an unsent fix past its
 *     deadline says "This was due <day>."
 *   Low #69: a finished card's face said the scheduled day beside the status line's "Finished ..." (two dates that can
 *     disagree); done, the face row is the category and the town.
 *   Low #70: "Tip Hallie" was a filled olive button beside the outline "Leave a review"; it is the outline face button.
 *   Low #75: the Spanish short day "dom 6/12" read as June 12; it is "dom 6 dic".
 *
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const sent = !!job.revision_requested_at && !workIsBackWithHelper(job); |   const sent = false;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | {overdue ? `This was due ${stamp(dueMs, false)}.` : | {false ? `This was due ${stamp(dueMs, false)}.` :
 * @mutate src/components/job/JobFaceMeta.tsx |   const done = job.status === "completed"; |   const done = false;
 * @mutate src/pages/posts/postedJobCard/posterFaceAction.ts | onClick: h.tip, tone: "secondary" }; | onClick: h.tip, tone: "primary" };
 * @mutate src/lib/dateUtils.ts |   if (locale === "es-US") return | if (false) return
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import type { Job } from "@/components/job-card/activityConstants";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { RevisionAsk } from "@/pages/jobs/jobPage/JobPageParts";
import { jobFaceRow } from "@/components/job/JobFaceMeta";
import { posterFaceAction } from "@/pages/posts/postedJobCard/posterFaceAction";
import { formatJobDateShort } from "@/lib/dateUtils";

const row = (over: Partial<JobPageRow>): JobPageRow => ({
  id: "j", title: "Scrub a back deck", description: null, category: "cleaning", budget: 96, date_needed: null, start_time: null,
  is_flexible_schedule: false, location: null, customer_id: "p", helper_id: "h", status: "revision_requested", payment_status: "escrow",
  urgent_fee: null, helpers_needed: 1, is_group_job: false, photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 5, poster_fee_flat_cents: null,
  revision_note: "The far corner still has mildew.", revision_deadline: "2026-11-12T18:28:00Z", revision_requested_at: "2026-11-09T18:28:00Z",
  ...over,
} as JobPageRow);

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("audit 11-30 Jobs polish", () => {
  it("#23: a sent fix says when it was sent, never the old deadline", () => {
    const t = render(<RevisionAsk job={row({ helper_completed_at: "2026-11-11T20:00:00Z" })} side="helpr" posterFirst="E2E" />).container.textContent ?? "";
    expect(t).toContain("You sent the fix on Wed, Nov 11.");
    expect(t).not.toMatch(/Fix it, then tap Mark fix done by/);
    cleanup();
    expect(render(<RevisionAsk job={row({ revision_completed_at: "2026-11-11T20:00:00Z" })} side="poster" />).container.textContent).toContain("The fix was sent on Wed, Nov 11.");
  });

  it("#23: an unsent fix past its deadline says it was due, a future one keeps the step's words", () => {
    expect(render(<RevisionAsk job={row({})} side="helpr" />).container.textContent).toContain("This was due Thu, Nov 12.");
    cleanup();
    expect(render(<RevisionAsk job={row({ revision_deadline: "2037-10-21T14:30:00Z" })} side="helpr" />).container.textContent).toContain("Fix it, then tap Mark fix done by Wed, Oct 21, 9:30 AM.");
  });

  it("#69: a finished card's face row is category and town, no second date", () => {
    const base = { category: "yard_work", date_needed: "2037-11-28", start_time: "13:00", is_flexible_schedule: false };
    expect(jobFaceRow({ ...base, status: "completed" }, "Lafayette").words).toMatch(/^Lafayette, [A-Z][\w &]+$/);
    expect(jobFaceRow({ ...base, status: "completed" }, "Lafayette").words).not.toMatch(/11\/28|1 PM/);
    expect(jobFaceRow({ ...base, status: "in_progress" }, "Lafayette").words).toMatch(/^Lafayette, Sat 11\/28, 1 PM, [A-Z][\w &]+$/);
  });

  it("#70: Tip is the outline face button, like Leave a review", () => {
    const job = { id: "j", status: "completed", is_group_job: false } as unknown as Job;
    const noop = () => {};
    const a = posterFaceAction("done_tip_open", job, {
      helperName: "Hallie H.", tipsReady: true, tip: noop, review: noop, manage: noop, message: noop,
    } as unknown as Parameters<typeof posterFaceAction>[2]);
    expect(a?.label).toBe("Tip Hallie");
    expect(a?.tone).toBe("secondary");
  });

  it("#75: the Spanish short day names the month", async () => {
    expect(formatJobDateShort("2037-12-06")).toBe("Sun 12/6");
    setLang("es");
    await ensureLangLoaded();
    expect(formatJobDateShort("2037-12-06")).toBe("dom 6 dic");
  });
});
