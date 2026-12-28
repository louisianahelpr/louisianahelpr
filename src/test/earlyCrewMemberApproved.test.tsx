// JOB-508 (owner 2026-12-22): a crew member who finishes early is approved on their own 24 hours after their Done. The
// server half is proven on a fixed clock by src/test/pglite/approveEarlyCrewMembersClock.pglite.mjs; this holds the
// window equal on both sides, and the line each person reads, in both languages.
// @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql | AS $function$ SELECT interval '24 hours' $function$; | AS $function$ SELECT interval '48 hours' $function$;
// @mutate src/lib/crewLifecycle.ts | + APPROVAL_WINDOW_HOURS * 3_600_000 | + 72 * 3_600_000
// @mutate src/lib/crewLifecycle.ts |   if (job.helper_completed_at && Date.parse(slot.helper_completed_at) >= Date.parse(job.helper_completed_at)) return null;\n | \n
// @mutate src/components/GroupJobHelpers.tsx | {confirmByNote(h) && ( | {false && (
// @mutate src/pages/jobs/appliedJobCard/CrewMemberSection.tsx |   const approvedAloneBy = approvesAlone ? crewApprovedAloneBy(slot, job) : null; |   const approvedAloneBy = null as string \| null;
// @mutate supabase/functions/_shared/noticeEs.ts |   ['Your work was approved', 'Se aprobó su trabajo'],\n | \n
import { afterEach, describe, expect, it } from "vitest";
import { act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { crewApprovedAloneBy, crewConfirmByNote } from "@/lib/crewLifecycle";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { APPROVAL_WINDOW_HOURS } from "../../supabase/functions/_shared/escrowTiming";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankComments } from "./helpers/blankNonCode";

const DONE = "2026-07-10T20:00:00Z"; // 3 PM in Louisiana
const slot = { helper_completed_at: DONE, poster_confirmed_completion_at: null };

afterEach(() => __resetLangForTests());

describe("JOB-508: an early finisher is approved on their own", () => {
  it("the database waits the same hours the app says", () => {
    const def = effectiveDefs("supabase/migrations").get("crew_member_approval_window");
    expect(def?.stmt).toContain(`interval '${APPROVAL_WINDOW_HOURS} hours'`);
  });

  // A job scheduled before the start date exists would approve crew jobs posted under the old wording.
  // @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql | PERFORM cron.schedule('approve-early-crew-members', | PERFORM cron.schedule('approve-early-crew-members-x',
  // @mutate supabase/migrations/20261222200206_early_crew_member_approved_alone.sql | CREATE OR REPLACE FUNCTION public.approve_early_crew_members() | CREATE OR REPLACE FUNCTION public.approve_early_crew_members_x()
  it("the start date and the approver exist before the timer is switched on", () => {
    const sql = readFileSync(`supabase/migrations/${effectiveDefs("supabase/migrations").get("approve_early_crew_members")!.file.split("/").pop()}`, "utf8");
    const since = sql.indexOf("CREATE FUNCTION public.crew_auto_approval_since()");
    const approver = sql.indexOf("CREATE OR REPLACE FUNCTION public.approve_early_crew_members()");
    const timer = sql.indexOf("cron.schedule('approve-early-crew-members',");
    expect(since).toBeGreaterThan(-1);
    expect(approver).toBeGreaterThan(since);
    expect(timer).toBeGreaterThan(approver);
  });

  // Restated 2026-12-28 as prod's own moment: a start date that moved would change when crew members are paid.
  // @mutate supabase/migrations/20261228041811_crew_auto_approval_since_restated.sql | SELECT '2026-12-24 21:21:24.796656+00'::timestamptz | SELECT now()
  it("the start date is the fixed moment prod wrote, never a moving one", () => {
    const stmt = effectiveDefs("supabase/migrations").get("crew_auto_approval_since")?.stmt ?? "";
    expect(stmt).toContain("AS $fn$ SELECT '2026-12-24 21:21:24.796656+00'::timestamptz $fn$");
  });

  it("names the day and time, 24 hours after their own Done, in both languages", async () => {
    expect(crewApprovedAloneBy(slot, { status: "in_progress" })).toBe("Sat, Jul 11 at 3:00 PM");
    expect(crewConfirmByNote("Sat, Jul 11 at 3:00 PM")).toMatch(/^Confirm their work by Sat, Jul 11 at 3:00 PM, or their part is approved on its own\./);
    act(() => setLang("es"));
    await ensureLangLoaded();
    expect(crewApprovedAloneBy(slot, { status: "in_progress" })).toMatch(/11 de jul a las 3:00/);
    expect(crewConfirmByNote("X")).toMatch(/^Confirme su trabajo antes del X, o su parte se aprueba sola\./);
  });

  it("no deadline for a part already confirmed, a job not under way, or the Helpr who finished the crew", () => {
    expect(crewApprovedAloneBy({ ...slot, poster_confirmed_completion_at: DONE }, { status: "in_progress" })).toBeNull();
    expect(crewApprovedAloneBy(slot, { status: "revision_requested" })).toBeNull();
    expect(crewApprovedAloneBy(slot, { status: "in_progress", helper_completed_at: DONE })).toBeNull();
    expect(crewApprovedAloneBy(slot, { status: "in_progress", helper_completed_at: "2026-07-10T21:00:00Z" })).not.toBeNull();
  });

  it("the poster's crew list and the Helpr's own card both show it", () => {
    const poster = blankComments(readFileSync("src/components/GroupJobHelpers.tsx", "utf8"));
    expect(poster).toContain("{confirmByNote(h) && (");
    const mine = blankComments(readFileSync("src/pages/jobs/appliedJobCard/CrewMemberSection.tsx", "utf8"));
    expect(mine).toContain("const approvedAloneBy = approvesAlone ? crewApprovedAloneBy(slot, job) : null;");
    expect(mine).toContain('wordInLang("jw.crewDoneBy"');
  });

  it("the notices read in Spanish", () => {
    expect(noticeInSpanish("Your work was approved")).toBe("Se aprobó su trabajo");
    expect(noticeInSpanish("Hallie H. finished their part")).toBe("Hallie H. terminó su parte");
    expect(noticeInSpanish("Hallie H.'s part was approved")).toBe("Se aprobó la parte de Hallie H.");
    expect(noticeInSpanish(`Hallie H. finished their part of "Mow". Next: tap Confirm work by Fri, Nov 6 at 3:00 PM. If you don't, it's approved on its own. If something is wrong, report a problem before then.`)).toMatch(/^Hallie H\. terminó su parte de "Mow"\. Siguiente: toque Confirm work antes del vie 6 nov/);
    expect(noticeInSpanish(`Hallie H. finished their part of "Mow". The crew's pay stays on hold until our team decides the dispute.`)).toMatch(/^Hallie H\. terminó su parte de "Mow"\. El pago del equipo queda retenido/);
    expect(noticeInSpanish(`Your part of "Mow" was approved on its own after 24 hours. You'll be paid on Fri, Nov 6.`)).toBe('Su parte de "Mow" se aprobó sola después de 24 horas. Se le paga el vie 6 nov.');
    expect(noticeInSpanish(`Hallie H.'s part of "Mow" was approved on its own after 24 hours. They're paid on Fri, Nov 6.`)).toBe('La parte de Hallie H. en "Mow" se aprobó sola después de 24 horas. Se le paga el vie 6 nov.');
  });
});
