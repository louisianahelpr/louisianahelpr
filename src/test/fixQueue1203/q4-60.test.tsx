/**
 * Fix queue 1203, packet Q4-60: Jobs cancellations, no-shows and expired listings.
 *
 * JOB-432: the late-cancel button said "Cancel · pay $12.50", read as a new charge. Now "Cancel job · $12.50 kept for Lexi"
 *          (crew: "kept for your crew"; no name: "kept for your Helpr"). The refund label stays "Cancel · refund $X".
 * JOB-424: the three strike rungs sat side by side in one flex row; now a stacked list, and the panel's repeated
 *          "Full Cancellation Policy" / "How strikes work" headings inside the link are gone.
 * JOB-425: a held card with nobody hired showed no money line; now "Your card / Not charged / the hold is let go
 *          within about 10 minutes", and no cancel_quote round trip holds Confirm.
 * JOB-427: the reason box now says who reads it (the Helpr by name, or the people who applied).
 * JOB-421: the nobody-came crew card promised "all of your money"; the crew charge keeps its card and service fees,
 *          so it says "most of your money" (the exact number is the server's "Back to you" row below it).
 * JOB-430: a failed fee transfer was "on its way". Now: waiting on payout setup (with Finish payout setup) when the
 *          payout account is not ready, else delayed; pending says usually within the hour; no row says we'll tell you.
 * JOB-416 / JOB-418 / JOB-423: migration 20261209212000. Backend proof:
 *          src/test/pglite/q460CancelTrackingBackout.pglite.mjs (NEW_MIGRATION=skip red, 9 FAIL; after, ALL PASS). Review
 *          round: revision_requested and the post-release 'done' write stay allowed (5 FAIL on the first cut). The
 *          client side (the en-route watch stops when the job leaves the Helpr) is q4-60-tracking.test.tsx.
 *
 * @mutate src/components/cancellationDialog/cancelDialogCopy.ts |       ? wordInLang("jw.cx.feeToName", `Cancel job · ${fee} kept for ${name}`, { fee, name }) |       ? wordInLang("jw.cx.feeToName", `Cancel · pay ${fee}`, { fee, name })
 * @mutate src/components/CancellationDialog.tsx |     if (cardHeld && !hasHelper) { setQuote(null); setQuoteLoading(false); setQuoteAnswered(true); return; } |
 * @mutate src/components/CancellationDialog.tsx |           {cardHeld && !wasFunded && <CancelCardHeldRow />} |
 * @mutate src/pages/jobs/appliedJobCard/CancellationFeePill.tsx |   if (row?.status === "failed") { |   if (row?.status === "failed" && false) {
 * @mutate supabase/migrations/20261209212000_q4_60_cancel_tracking_backout_rows.sql |     NEW.helper_on_the_way_at := NULL;\n |
 * @mutate supabase/migrations/20261209212000_q4_60_cancel_tracking_backout_rows.sql | j.status::text IN ('accepted', 'in_progress', 'revision_requested', 'completed') | j.status::text IN ('accepted', 'in_progress')
 * @mutate supabase/migrations/20261221203010_backout_notices_visits_and_crews.sql |       DELETE FROM public.notifications o | PERFORM 1; DELETE FROM public.notifications o WHERE false AND
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticSuccess: vi.fn(), hapticLight: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })) })) })),
    })),
    rpc: vi.fn(),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}));

import { CancellationDialog } from "@/components/CancellationDialog";
import { cancelButtonLabel, cancelReasonLabel } from "@/components/cancellationDialog/cancelDialogCopy";
import { cancellationFeeLine } from "@/pages/jobs/appliedJobCard/CancellationFeePill";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

// A start 3 hours out: inside 24 h, a 25% late cancel with a committed Helpr.
const soon = new Date(Date.now() + 3 * 3600e3);
const ymd = soon.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const hm = soon.toLocaleTimeString("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const base = { jobId: "job-1", jobTitle: "Mow the lawn", jobDate: ymd, jobStartTime: hm, jobBudget: 50, open: true, onClose: vi.fn(), onCancelled: vi.fn() };
const lateQuote = { can_cancel: true, fee_cents: 1250, fee_percent: 25, back_to_you_cents: 3610, unquoted_reason: null, charge_state: "captured" };

describe("Q4-60 cancel sheet", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: lateQuote, error: null });
  });

  it("JOB-432 FTU-0395: the late-cancel button says where the kept part goes, never 'pay'", async () => {
    render(<CancellationDialog {...base} hasHelper wasFunded helperName="Lexi Lombas" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel job · $12.50 kept for Lexi" })).toBeEnabled());
    expect(document.body.textContent).not.toMatch(/Cancel · pay/);
    expect(cancelButtonLabel({ cancelling: false, fee: 30, backToYouCents: null, crew: true, helperName: undefined })).toBe("Cancel job · $30 kept for your crew");
    expect(cancelButtonLabel({ cancelling: false, fee: 12.5, backToYouCents: null, crew: false, helperName: "the Helpr" })).toBe("Cancel job · $12.50 kept for your Helpr");
    expect(cancelButtonLabel({ cancelling: false, fee: 0, backToYouCents: 4000, crew: false, helperName: "Lexi" })).toBe("Cancel · refund $40");
  });

  it("JOB-424: the strike rungs are a stacked list and the panel names itself once", async () => {
    render(<CancellationDialog {...base} hasHelper wasFunded helperName="Lexi Lombas" />);
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    const list = document.querySelector("[data-cancel-strike-rungs]");
    expect(list?.tagName).toBe("UL");
    expect(list?.querySelectorAll(":scope > li")).toHaveLength(3);
    const policy = document.querySelector("[data-cancel-policy]")?.textContent ?? "";
    expect(policy.match(/How strikes work/g)).toHaveLength(1);
    expect(policy).not.toMatch(/Full Cancellation Policy/);
  });

  it("JOB-425: a held card with nobody hired says Not charged at once, with no quote round trip", () => {
    render(<CancellationDialog {...base} hasHelper={false} wasFunded={false} cardHeld />);
    const row = screen.getByTestId("cancel-card-held");
    expect(row).toHaveTextContent("Your card");
    expect(row).toHaveTextContent("Not charged");
    expect(row).toHaveTextContent("The hold on it is let go within about 10 minutes.");
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Cancel job" })).toBeEnabled();
  });

  it("JOB-427: the reason box says who will read it", () => {
    render(<CancellationDialog {...base} hasHelper={false} wasFunded={false} cardHeld />);
    expect(screen.getByLabelText("Why are you cancelling? (optional) People who applied will see this.")).toHaveAttribute(
      "placeholder", "Something came up and I don't need it done anymore.",
    );
    expect(cancelReasonLabel(true, "Lexi Lombas")).toBe("Tell Lexi why (optional). They'll see this.");
    expect(cancelReasonLabel(true, undefined)).toBe("Tell your Helpr why (optional). They'll see this.");
  });

  it("JOB-421: when nobody from the crew came, the card says most of the money, not all", () => {
    render(<CancellationDialog {...base} hasHelper={false} wasFunded nobodyLeft crew={{ needed: 2, members: [] }} />);
    const card = screen.getByTestId("cancel-nobody-left");
    expect(card).toHaveTextContent("Cancel now and most of your money comes back to your card.");
    expect(card.textContent).not.toMatch(/all of your money/);
  });
});

describe("Q4-60 JOB-430: the Helpr's cancelled-job pay line follows the transfer", () => {
  const EST = "$9";
  it("JOB-430: failed + payout not set up: waiting on payout setup, with the setup link", () => {
    const l = cancellationFeeLine("charged", { status: "failed", helper_amount: 9 }, EST, false);
    expect(l).toEqual({ label: "About $9 for the cancelled job is waiting until you add your bank.", sent: false, finishSetup: true });
  });
  it("JOB-430: failed for another reason (or unknown): delayed, never 'on its way'", () => {
    for (const ready of [true, null]) {
      const l = cancellationFeeLine("charged", { status: "failed", helper_amount: 9 }, EST, ready);
      expect(l.label).toBe("About $9 for the cancelled job is delayed. We'll try again and tell you when it's sent.");
      expect(l.label).not.toMatch(/on its way/);
      expect(l.finishSetup).toBeUndefined();
    }
  });
  it("JOB-430: pending is on its way within the hour; no row only promises a notice", () => {
    expect(cancellationFeeLine("charged", { status: "pending", helper_amount: 9 }, EST).label).toBe("About $9 for the cancelled job is on its way, usually within the hour.");
    expect(cancellationFeeLine("charged", null, EST).label).toBe("About $9 for the cancelled job. We'll tell you when it's sent.");
  });
  it("JOB-430: the pill links Finish with Stripe to Earnings and reads the same payout status", () => {
    const src = readFileSync(resolve(__dirname, "../../pages/jobs/appliedJobCard/CancellationFeePill.tsx"), "utf8");
    expect(src).toContain('<Link to="/profile?tab=earnings"');
    expect(src).toContain("queryKeys.payoutSetup.status(helperId)");
    expect(src).toContain('enabled: feeRow?.status === "failed" && !!helperId');
  });
});

describe("Q4-60 copy: every new string has Spanish and reads like a person", () => {
  it("JOB-432 JOB-425 JOB-427 JOB-421 JOB-430: the jw.cx keys exist in English and Spanish, no em dash", () => {
    const keys = Object.keys(enJobWorking).filter((k) => k.startsWith("jw.cx."));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) {
      const es = (esJobWorking as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobWorking as Record<string, string>)[k]);
      expect((enJobWorking as Record<string, string>)[k], k).not.toMatch(/—/);
      expect(es, k).not.toMatch(/—/);
    }
  });
});

describe("Q4-60 server: migration 20261209212000 (PGlite proof q460CancelTrackingBackout.pglite.mjs)", () => {
  const MIG = resolve(__dirname, "../../../supabase/migrations");
  const defs = effectiveDefs(MIG);
  const body = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
  const file = (fn: string) => defs.get(fn)?.file ?? "";

  it("reads a real inventory", () => {
    expect(defs.size).toBeGreaterThan(500);
  });

  it("JOB-416: a new Helpr starts with no on-the-way or day-of stamp", () => {
    expect(file("enforce_jobs_arrival_integrity")).toBe("20261209212000_q4_60_cancel_tracking_backout_rows.sql");
    const b = body("enforce_jobs_arrival_integrity");
    const block = b.slice(b.indexOf("IF NEW.helper_id IS DISTINCT FROM OLD.helper_id"), b.indexOf("END IF;"));
    expect(block).toContain("NEW.helper_on_the_way_at := NULL;");
    expect(block).toContain("NEW.helper_dayof_confirmed_at := NULL;");
  });

  it("JOB-418: tracking writes need a live job and no block; a cancel or a departing Helpr clears the position", () => {
    const sql = blankSqlComments(readFileSync(resolve(MIG, "20261209212000_q4_60_cancel_tracking_backout_rows.sql"), "utf8")).replace(/\s+/g, " ");
    // Review round: revision_requested is a working status, and the tracker's 'done' lands after the release
    // completed the job (statusUpdate.ts), so both stay writable. A ping on a completed job still fails the check.
    const live = "AND ( j.status::text IN ('accepted', 'in_progress', 'revision_requested') OR (j.status::text = 'completed' AND job_tracking.status = 'done') ) AND NOT public.are_users_blocked(j.customer_id, (SELECT auth.uid()))";
    const ins = sql.slice(sql.indexOf('CREATE POLICY "Helpers can insert tracking"'), sql.indexOf('DROP POLICY IF EXISTS "Helpers can update their tracking"'));
    expect(ins).toContain(`WITH CHECK ( (SELECT auth.uid()) = helper_id AND EXISTS ( SELECT 1 FROM public.jobs j WHERE j.id = job_tracking.job_id AND j.helper_id = (SELECT auth.uid()) ${live}`);
    const upd = sql.slice(sql.indexOf('CREATE POLICY "Helpers can update their tracking"'), sql.indexOf("END IF; END; $do$;"));
    expect(upd).toContain("USING ( (SELECT auth.uid()) = helper_id AND EXISTS ( SELECT 1 FROM public.jobs j WHERE j.id = job_tracking.job_id AND j.helper_id = (SELECT auth.uid()) AND j.status::text IN ('accepted', 'in_progress', 'revision_requested', 'completed') AND NOT public.are_users_blocked(j.customer_id, (SELECT auth.uid()))");
    expect(upd).toContain(`WITH CHECK ( (SELECT auth.uid()) = helper_id AND EXISTS ( SELECT 1 FROM public.jobs j WHERE j.id = job_tracking.job_id AND j.helper_id = (SELECT auth.uid()) ${live}`);
    const clear = body("clear_tracking_position_on_job_exit");
// Restated by 20261221203100 (JOB-260): any end of the active job, and an arrival, clear the position too.
    expect(clear).toContain("IF NEW.status::text IN ('cancelled', 'completed', 'disputed', 'revision_requested') AND OLD.status IS DISTINCT FROM NEW.status THEN UPDATE public.job_tracking SET latitude = NULL, longitude = NULL, eta_minutes = NULL WHERE job_id = NEW.id");
    expect(clear).toContain("NEW.helper_arrived_at IS NOT NULL AND OLD.helper_arrived_at IS NULL");
    expect(clear).toContain("AND helper_id = OLD.helper_id");
    expect(sql).toContain("CREATE TRIGGER trg_clear_tracking_position_on_job_exit AFTER UPDATE OF status, helper_id ON public.jobs");
    expect(file("enforce_job_tracking_arrival_gate")).toBe("20261209212000_q4_60_cancel_tracking_backout_rows.sql");
    expect(body("enforce_job_tracking_arrival_gate")).toContain("AND NEW.latitude IS NULL AND NEW.longitude IS NULL AND NEW.eta_minutes IS NULL THEN RETURN NEW;");
  });

  it("JOB-418 review: a one-time backfill clears positions rows already hold (cancelled jobs, departed Helprs)", () => {
    const sql = blankSqlComments(readFileSync(resolve(MIG, "20261209212000_q4_60_cancel_tracking_backout_rows.sql"), "utf8")).replace(/\s+/g, " ");
    const trigger = sql.indexOf("CREATE TRIGGER trg_clear_tracking_position_on_job_exit");
    const backfill = sql.indexOf("UPDATE public.job_tracking t SET latitude = NULL, longitude = NULL, eta_minutes = NULL FROM public.jobs j WHERE j.id = t.job_id");
    expect(trigger).toBeGreaterThan(0);
    expect(backfill).toBeGreaterThan(trigger);
    const block = sql.slice(sql.lastIndexOf("IF to_regclass('public.job_tracking') IS NOT NULL THEN", backfill), sql.indexOf("$do$;", backfill));
    expect(block).toContain("AND (t.latitude IS NOT NULL OR t.longitude IS NOT NULL OR t.eta_minutes IS NOT NULL)");
    expect(block).toContain("j.status::text = 'cancelled' OR (j.is_group_job IS NOT TRUE AND j.status::text <> 'completed' AND t.helper_id IS DISTINCT FROM j.helper_id)");
  });

  it("JOB-423: each repeat still INSERTs (push, SMS) and the bell keeps one row per back-out", () => {
    expect(file("sweep_backout_notice_reminders")).toBe("20261221203010_backout_notices_visits_and_crews.sql");
    const b = body("sweep_backout_notice_reminders");
    const ins = b.indexOf("INSERT INTO public.notifications (user_id, title, message, type, link)");
    const del = b.indexOf("DELETE FROM public.notifications o WHERE o.user_id = r.user_id AND o.id <> v_new");
    expect(ins).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(ins);
    expect(b).toContain("AND o.title IS NOT DISTINCT FROM v_text.title AND o.message IN (v_text.message, v_text.message || ' Tap Got it on the job to stop these reminders.')");
    // MNO-09 (20261228084053): the repeat says how to stop it, so the older row is matched with and without that sentence.
    expect(b).toContain("VALUES (r.user_id, v_text.title, v_text.message || ' Tap Got it on the job to stop these reminders.', 'warning', v_link)");
  });
});
