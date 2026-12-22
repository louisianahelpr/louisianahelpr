/**
 * JOB-171: the Helpr's "New job offer" notice was a separate call the poster's app made after accept_application. When
 * that call failed (signal lost right after the tap) the offer stood and its answer-by clock ran with nobody told. The
 * database writes it now, in the offer's own transaction. Behaviour: src/test/pglite/job171OfferNotice.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221202007_job_offer_notice_with_the_offer.sql |   AFTER UPDATE OF helper_id ON public.jobs |   AFTER INSERT ON public.jobs
 * @mutate supabase/migrations/20261221202007_job_offer_notice_with_the_offer.sql |   AFTER UPDATE OF response_deadline ON public.group_job_helpers |   AFTER INSERT ON public.group_job_helpers
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { readdirSync } from "./helpers/trackedFiles";

const MIG = "supabase/migrations";
/** The newest migration that creates this trigger, comments blanked. */
const newestTrigger = (name: string) =>
  readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()
    .map((f) => blankSqlComments(readFileSync(`${MIG}/${f}`, "utf8")))
    .filter((s) => new RegExp(`CREATE (?:OR REPLACE )?TRIGGER ${name}\\b`).test(s)).slice(-1)[0] ?? "";

describe("a job offer always reaches the Helpr (JOB-171)", () => {
  it("both offer shapes write the notice from the database", () => {
    expect(newestTrigger("trg_notify_helper_on_job_offer")).toMatch(/CREATE TRIGGER trg_notify_helper_on_job_offer\s+AFTER UPDATE OF helper_id ON public\.jobs/);
    expect(newestTrigger("trg_notify_helper_on_crew_offer")).toMatch(/CREATE TRIGGER trg_notify_helper_on_crew_offer\s+AFTER UPDATE OF response_deadline ON public\.group_job_helpers/);
  });

  it("the app does not send its own copy after the hire", () => {
    const src = blankComments(readFileSync("src/components/job-card/activityActions/useOfferHandlers.ts", "utf8"));
    expect(src).toContain("accept_application");
    expect(src).not.toContain('"job_offer"');
  });
});
