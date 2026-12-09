/**
 * Fix queue 1203, packet Q3-32 (Jobs: BrowseTasksFeed, DisputeDialog, CancellationDialog and neighbours).
 *
 * @mutate src/components/DisputeDialog.tsx | <DialogHero title={wordInLang("jh.q332.disputeTitle", "Open a dispute")} /> | <DialogHero title="Something's not right" />
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx | "You get an offer to accept in Jobs > Working, and you can message them. Once you accept, you get the street address. | "You get an offer to accept in Jobs > Working. Once you accept, you get the street address and can message them.
 * @mutate src/components/admin/stalledReviewNote.ts | return `Helpr support is looking at ${quoted}. | return `Our team is looking at ${quoted}.
 * @mutate src/components/schedule/ScheduleChangeControl.tsx | "Declined. Helpr support will decide the refund." | "Declined. Our team will decide the refund."
 * @mutate src/components/disputeCloseReason.ts | no_payment: "Closed by Helpr support: | no_payment: "Closed by an admin:
 * @mutate src/components/job-card/NoShowDialog.tsx | or cancel and get your money back. Helpr support is told. | or cancel and get your money back. Our team is told.
 * @mutate src/components/landing/SectionsShowcase.tsx | a real person from Helpr support steps in. | a real person on our team steps in.
 * @mutate src/components/job-card/activityActions/useLifecycleHandlers.ts | `No-show reported. The Helpr is restricted | `No-show reported — the Helpr is restricted
 * @mutate src/hooks/useProfileFallbackLocation.ts |   const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? profileLoc ?? null; |   const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? null;
 * @mutate src/pages/home/DashboardDialogs.tsx |   const browseLoc = resolveBrowseLoc(userLoc, profileLoc); |   const browseLoc = resolveBrowseLoc(userLoc, null);
 * @mutate src/components/job-card/JobHelprsChip.tsx |       {perPerson && count > 1 && ( |       {false && (
 * @mutate src/components/dashboard/JobCard.tsx | spotsOpen={job.crew_spots_open} perPerson={!showBudget} | spotsOpen={job.crew_spots_open}
 * @mutate src/components/refund/RefundAnswerDialog.tsx | or Helpr support decides. | or our team decides.
 * @mutate src/components/job-card/JobHelprsChip.tsx | data-crew-pay-each="" aria-hidden="true" className="font-sans sm:hidden" | data-crew-pay-each="" aria-hidden="true" className="font-sans sr-only sm:hidden"
 * @mutate src/components/job-card/JobHelprsChip.tsx | className="font-sans sr-only sm:not-sr-only" | className="font-sans sr-only [@media(min-width:400px)]:not-sr-only"
 * @mutate supabase/functions/auto-resolve-disputes/index.ts |             title: "Helpr support will decide this dispute", |             title: "Our team will decide this dispute",
 * @mutate src/lib/guarantee/promiseCopy.ts | Helpr support reviews it and decides what's fair. | our team reviews it and decides what's fair.
 * @mutate src/components/profile/accountStanding.ts | rungKeys: ["acct.rungNoShow1", "acct.rungNoShow2Support"] | rungKeys: ["acct.rungNoShow1", "acct.rungNoShow2"]
 * @mutate supabase/migrations/20261209111541_escalate_dispute_notice_helpr_support.sql |       _other,\n      'Helpr support will decide this dispute', |       _other,\n      'Our team will decide this dispute',
 * @mutate src/lib/reliabilityLadder.ts | export const NO_SHOW_LADDER_SENTENCE = `${NO_SHOW_LADDER_RUNGS} Helpr support decides whether to ban it permanently`; | export const NO_SHOW_LADDER_SENTENCE = `${NO_SHOW_LADDER_RUNGS} an admin decides whether to ban it permanently`;
 * @mutate src/lib/lifecycleErrorCopy.ts | job_disputed: "This job has a dispute, so Helpr support decides who is paid." | job_disputed: "This job has a dispute, so an admin decides who is paid."
 * @mutate src/lib/refundRequests/errorCopy.ts | so Helpr support will decide this one. | so our team will decide this one.
 * @mutate supabase/functions/_shared/posterFinish.ts | so Helpr support decides the payment. | so our team decides the payment.
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | escalated in that time, Louisiana Helpr decides it, | escalated in that time, our team decides it,
 * @mutate src/pages/jobs/jobPage/jobFacts.tsx | return series ? `${series} · ${wordInLang("jh.pay.perVisit", "pay is per visit")}` : null; | return series;
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { NO_SHOW_LADDER_SENTENCE } from "@/lib/reliabilityLadder";

let webDesktop = false;
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => webDesktop }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));
// The job sheet is a lazy chunk; stand it in with a probe that records the position it is handed (FTU-0355).
const sheetProps: Array<{ userLat: number | null; userLng: number | null }> = [];
vi.mock("@/pages/home/dashboardLazyParts", () => ({
  JobDetailDialog: (p: { userLat: number | null; userLng: number | null }) => {
    sheetProps.push({ userLat: p.userLat, userLng: p.userLng });
    return <div data-sheet-probe="" />;
  },
  ApplyBody: () => null,
  ApplyConfirmDialog: () => null,
  ApplicationSentDialog: () => null,
  BirthdayPopup: () => null,
  QuickApplyHandler: () => null,
  ReportDialog: () => null,
}));
import { BrowseIntroStrip } from "@/components/dashboard/BrowseIntroStrip";
import { resolveBrowseLoc, useProfileFallbackLocation } from "@/hooks/useProfileFallbackLocation";
import { DashboardDetailSheet } from "@/pages/home/DashboardDialogs";
import { JobHelprsChip } from "@/components/job-card/JobHelprsChip";
import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import { seriesVisitsLine } from "@/pages/jobs/jobPage/jobFacts";
import { BrowseFiltersButton } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { MapToggleButton } from "@/components/dashboard/browseTasksToolbar/MapToggleButton";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { GUARANTEE_PROMISE_BODY } from "@/lib/guarantee/promiseCopy";
import { STANDING_LADDERS } from "@/components/profile/accountStanding";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

const src = (p: string) => readFileSync(p, "utf8");
const code = (p: string) => blankComments(src(p));

beforeEach(() => {
  localStorage.clear();
  webDesktop = false;
});
afterEach(() => cleanup());

describe("Q3-32", () => {
  it("V-099 FTU-0349: Browse says what the page is for and how applying works, until hidden (per account)", () => {
    const { unmount } = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(screen.getByText("Get paid for odd jobs near you, or hire a local hand for yours.")).toBeTruthy();
    expect(screen.getByText(/^Apply free\. If you're picked, you accept the offer, do the job, and get paid 3 days after the job is approved\.$/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/help");
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide this" }));
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    expect(localStorage.getItem("lh.browseIntroHidden.u1")).toBe("1");
    unmount();
    const again = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    again.unmount();
    render(<MemoryRouter><BrowseIntroStrip userId="u2" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).not.toBeNull();
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("{!showFullSkeleton && <BrowseIntroStrip userId={user?.id} />}");
  });

  it("FTU-0350 FTU-1744: 'Application sent' says being picked is an offer to accept, then the day-before confirm", () => {
    const sent = code("src/components/dashboard/ApplicationSentDialog.tsx");
    // Q3-32 review 12-9: Message opens with the offer, BEFORE accepting (docs/JOB-LIFECYCLE.md rows 3 and 79-80);
    // only the street address waits for the accept.
    const picked = "You get an offer to accept in Jobs > Working, and you can message them. Once you accept, you get the street address. Then confirm you'll be there when we ask, the day before.";
    expect(sent).toContain(`wordInLang("jh.q332.pickedDetail", "${picked}")`);
    expect(enJobsHelpr["jh.q332.pickedDetail"]).toBe(picked);
    expect(sent).not.toMatch(/accept, you get the street address and can message/);
    expect(sent).not.toContain("Jobs, Working");
    // FTU-0350: the forewarning is about payouts only; the ID check is explained at accept (acceptPendingCopy).
    expect(sent).not.toMatch(/ID check|check your ID/);
  });

  it("FTU-0389: the formal dispute is 'Open a dispute'; 'Something's not right' stays on the fix path", () => {
    const d = code("src/components/DisputeDialog.tsx");
    expect(d).toContain('<DialogHero title={wordInLang("jh.q332.disputeTitle", "Open a dispute")} />');
    expect(enJobsHelpr["jh.q332.disputeTitle"]).toBe("Open a dispute");
    expect(d).not.toContain("Something's not right");
    expect(d).toContain("Helpr support reads both sides and decides. The payment stays on hold until then.");
  });

  it("FTU-0391: the job dispute, missed-return, refund and decision screens name one decider, Helpr support", () => {
    const files = [
      "src/components/DisputeDialog.tsx",
      "src/components/guarantee/HelprGuaranteePanel.tsx",
      "src/components/jobs/MissedReturnSheet.tsx",
      "src/pages/posts/postedJobCard/posterDisputeControls.ts",
      "src/components/disputeTimeline/DisputeDecisionCard.tsx",
      "src/components/DisputeTimelineDialog.tsx",
      "src/components/jobs/PosterFinishSheet.tsx",
      "src/components/job-card/activityActions/useLifecycleHandlers.ts",
      "src/components/refund/RefundAnswerDialog.tsx",
      "src/components/refund/RefundRequestPanel.tsx",
      // Q3-32 review 12-9: the other places a member read another name for who decides.
      "src/components/admin/stalledReviewNote.ts",
      "src/components/schedule/ScheduleChangeControl.tsx",
      "src/components/disputeCloseReason.ts",
      "src/components/job-card/NoShowDialog.tsx",
      "src/components/landing/SectionsShowcase.tsx",
    ];
    // Floor: the files scanned really are the screens (a moved file would read as empty and pass).
    expect(files.map((f) => code(f).split("\n").length).reduce((a, b) => a + b, 0)).toBeGreaterThan(1500);
    for (const f of files) {
      // disputeCloseReason's *_CLOSE_PREFIX constants match the SQL writers' execution_error text byte for byte and are
      // never shown; only the sentences a member reads (DISPUTE_CLOSE_COPY on) are scanned there.
      const c = f.endsWith("disputeCloseReason.ts") ? code(f).slice(code(f).indexOf("export const DISPUTE_CLOSE_COPY")) : code(f);
      expect(c.length, f).toBeGreaterThan(100);
      expect(c, f).not.toMatch(/[Aa]n admin\b/);
      expect(c, f).not.toMatch(/to Louisiana Helpr|until Louisiana Helpr|by our team|[Oo]ur\s+team|Helpr Support/);
    }
    expect(code("src/components/disputeTimeline/DisputeDecisionCard.tsx")).toContain("<>— Helpr support</>");
    expect(code("src/components/DisputeTimelineDialog.tsx")).toContain('"re-opened by Helpr support for a new decision"');
    expect(code("src/components/jobs/PosterFinishSheet.tsx")).toContain("and Helpr support decides the payment.");
    expect(code("src/components/job-card/activityActions/useLifecycleHandlers.ts")).toContain("while Helpr support reviews it.");
    expect(code("src/components/refund/RefundAnswerDialog.tsx")).toContain("or Helpr support decides.");
    expect(code("src/components/admin/stalledReviewNote.ts")).toContain("return `Helpr support is looking at ${quoted}.");
    expect(code("src/components/schedule/ScheduleChangeControl.tsx")).toContain('"Declined. Helpr support will decide the refund."');
    expect(code("src/components/schedule/ScheduleChangeControl.tsx")).toContain("so Helpr support will decide the refund. They've been told.");
    expect(code("src/components/disputeCloseReason.ts")).toContain('no_payment: "Closed by Helpr support: ');
    expect(code("src/components/disputeCloseReason.ts")).toContain('test_mode: "Closed by Helpr support as a test: ');
    expect(code("src/components/job-card/NoShowDialog.tsx")).toContain("Helpr support is told.");
    expect(code("src/components/landing/SectionsShowcase.tsx")).toContain("a real person from Helpr support steps in.");
    expect(enLanding["landing.step3Body"]).toContain("a real person from Helpr support steps in.");
    expect(esLanding["landing.step3Body"]).not.toMatch(/nuestro equipo/);
    // The no-show toasts carry no em dash (house copy rule).
    const lh = code("src/components/job-card/activityActions/useLifecycleHandlers.ts");
    const noShow = lh.slice(lh.indexOf("No-show reported. This Helpr"), lh.indexOf("op: \"reportNoShow\""));
    expect(noShow.length).toBeGreaterThan(200);
    expect(noShow).not.toContain("—");
    // The revision-deadline dispute notices (newest open_dispute_as) and the dispute-answer edge notice say the same name.
    const dispute = effectiveDefs(resolve("supabase/migrations")).get("open_dispute_as")?.stmt ?? "";
    const sys = dispute.slice(dispute.indexOf("IF _system THEN\n    IF _customer IS NOT NULL"), dispute.indexOf("ELSIF _crew THEN"));
    expect(sys.length).toBeGreaterThan(1000);
    expect(sys).toContain("'The payment stays on hold and Helpr support will decide it. Add your side.'");
    expect(sys.match(/'Helpr support will decide the payment\. Add your side\.'/g)?.length).toBe(2);
    expect(sys).not.toMatch(/our team|—/i);
    expect(noticeInSpanish('The revision requested on "Rake leaves" was not delivered before the deadline, so a dispute was opened automatically. Helpr support will decide the payment. Add your side.'))
      .toBe('La revisión pedida en "Rake leaves" no se entregó antes del plazo, así que se abrió una disputa automáticamente. El equipo de ayuda de Helpr decidirá el pago. Agregue su versión.');
    expect(noticeInSpanish('The revision you requested on "Rake leaves" was not delivered before the deadline, so we opened a dispute for you. The payment stays on hold and Helpr support will decide it. Add your side.'))
      .toMatch(/^La revisión que pidió en "Rake leaves"/);
    expect(noticeInSpanish('Ana answered the issue on "Rake leaves". Next: read it, then mark it resolved or ask Helpr support to step in.'))
      .toMatch(/^Ana respondió sobre el problema en "Rake leaves"/);
    expect(code("src/components/guarantee/HelprGuaranteePanel.tsx")).toContain('"Send to Helpr support"');
    expect(code("src/components/jobs/MissedReturnSheet.tsx")).toContain('"Send to Helpr support"');
    // Q3-32 review: the bell/push a member gets when the dispute passes 72 hours, the Helpr Guarantee promise and the
    // no-show rung on the account page say the same name, not "our team" or "an admin".
    // The edge function's member notice only (its admin reminder rightly says "an admin decides"): the party insert.
    const edgeFn = code("supabase/functions/auto-resolve-disputes/index.ts");
    const party = edgeFn.slice(edgeFn.indexOf("partyIds.map((userId) => ({"), edgeFn.indexOf("if (partyErr)"));
    expect(party.length).toBeGreaterThan(200);
    expect(party).toContain("title:");
    for (const [f, c] of [["auto-resolve-disputes party notice", party], ["promiseCopy.ts", code("src/lib/guarantee/promiseCopy.ts")]] as const) {
      expect(c, f).not.toMatch(/our team (will )?decide|our team reviews|an admin (decides|reviews)/i);
    }
    expect(code("supabase/functions/auto-resolve-disputes/index.ts")).toContain('title: "Helpr support will decide this dispute"');
    expect(code("supabase/functions/auto-resolve-disputes/index.ts")).toContain("wasn't settled within 72 hours, so Helpr support will decide it.");
    expect(GUARANTEE_PROMISE_BODY).toContain("If it still isn't right, Helpr support reviews it and decides what's fair.");
    expect(STANDING_LADDERS.no_show?.rungKeys).toEqual(["acct.rungNoShow1", "acct.rungNoShow2Support"]);
    for (const k of STANDING_LADDERS.no_show!.rungKeys) {
      expect((enAccount as Record<string, string>)[k], k).toBeTruthy();
      expect((enAccount as Record<string, string>)[k], k).not.toMatch(/our team|an admin/i);
      expect((esAccount as Record<string, string>)[k], k).not.toMatch(/nuestro equipo|un administrador/i);
    }
    expect(enAccount["acct.rungNoShow2Support"]).toBe("7-day restriction after a 2nd report from someone else, while Helpr support reviews it");
    // The Spanish bell reads the new title and message whole.
    expect(noticeInSpanish("Helpr support will decide this dispute")).toBe("El equipo de ayuda de Helpr decidirá esta disputa");
    // Q3-32 review 12-9 (second pass): the rest of the member-facing places that named another decider.
    // rpc_escalate_dispute's party notices (newest definition) match the 72-hour notice.
    const esc = effectiveDefs(resolve("supabase/migrations")).get("rpc_escalate_dispute")?.stmt ?? "";
    expect(esc.length).toBeGreaterThan(3000);
    expect(esc.match(/'Helpr support will decide this dispute',/g)?.length).toBe(2);
    expect(esc.match(/'" was escalated\. Helpr support will decide it\. The payment stays on hold until then\.',/g)?.length).toBe(2);
    expect(blankSqlComments(esc)).not.toMatch(/our team|—/i);
    expect(noticeInSpanish('The dispute on "Rake leaves" was escalated. Helpr support will decide it. The payment stays on hold until then.'))
      .toBe('La disputa sobre "Rake leaves" se pasó al equipo de ayuda de Helpr, que la decidirá. El pago sigue retenido hasta entonces.');
    // Copy modules and the Help Center's Jobs answers: no "our team"/"an admin" as the one who decides or reviews.
    const decider = /(our team|an admin|nuestro equipo|un administrador) (will |is |has (already )?)?(decide|review|settl)/i;
    const deciderFiles = [
      "src/lib/reliabilityLadder.ts",
      "src/lib/lifecycleErrorCopy.ts",
      "src/lib/refundRequests/errorCopy.ts",
      "supabase/functions/_shared/posterFinish.ts",
      "src/pages/info/helpCenter/helpCenterContent.ts",
      "src/pages/info/helpCenter/helpCenterContentEs.ts",
    ];
    expect(deciderFiles.map((f) => code(f).split("\n").length).reduce((a, b) => a + b, 0)).toBeGreaterThan(3000);
    for (const f of deciderFiles) {
      // The Community Guidelines' own no-show sentence (legal text, HOLD) keeps "an admin decides"; nothing else may.
      const c = code(f).replace("`${NO_SHOW_LADDER_RUNGS} an admin decides whether to ban it permanently`", "");
      // RELIABILITY_LADDER_SENTENCE / _RUNGS (the cancellation strike ladder, shown on the legal page too) are out of scope.
      const scoped = f.endsWith("reliabilityLadder.ts") ? c.slice(c.indexOf("const NO_SHOW_LADDER_RUNGS")) : c;
      expect(scoped.length, f).toBeGreaterThan(100);
      expect(scoped, f).not.toMatch(decider);
    }
    expect(NO_SHOW_LADDER_SENTENCE).toMatch(/ while Helpr support decides whether to ban it permanently$/);
    expect(code("src/lib/lifecycleErrorCopy.ts")).toContain(
      '"Tell us what happened first. A dispute holds someone\'s payment, and Helpr support decides it from your description."');
    expect(code("src/lib/lifecycleErrorCopy.ts")).toContain('job_disputed: "This job has a dispute, so Helpr support decides who is paid."');
    expect(code("src/lib/refundRequests/errorCopy.ts")).toContain('"The 2 days to answer have passed, so Helpr support will decide this one."');
    expect(code("supabase/functions/_shared/posterFinish.ts")).toContain('"This job has an open case, so Helpr support decides the payment."');
    const help = code("src/pages/info/helpCenter/helpCenterContent.ts");
    // The Help Center names the company "Louisiana Helpr" (FTU-1547, q3-10), and its dispute answer never says "support"
    // (VN-28: done is final, no one is sent to Support), so that answer names Louisiana Helpr as the decider.
    for (const p of ["card and Louisiana Helpr support decides;", "Louisiana Helpr reviews both sides", "escalated in that time, Louisiana Helpr decides it,", "doesn't solve it, Louisiana Helpr support decides and may refund"]) {
      expect(help, p).toContain(p);
    }
    // The Community Guidelines (legal, HOLD) render their own unchanged sentence.
    expect(code("src/pages/info/legal/CommunitySection.tsx")).toContain("{NO_SHOW_LADDER_SENTENCE_GUIDELINES}");
    expect(noticeInSpanish('The dispute on "Rake leaves" wasn\'t settled within 72 hours, so Helpr support will decide it. The payment stays on hold until then.'))
      .toBe('La disputa sobre "Rake leaves" no se resolvió en 72 horas, así que la decidirá el equipo de ayuda de Helpr. El pago sigue retenido hasta entonces.');
  });

  it("FTU-0355: Browse falls back to the account's own location (no device prompt) so cards can show ~miles", async () => {
    const { result } = renderHook(() => useProfileFallbackLocation({ latitude: "30.4515", longitude: "-91.1871", zip_code: null, parish: null }));
    await waitFor(() => expect(result.current).toEqual({ lat: 30.4515, lng: -91.1871 }));
    const guest = renderHook(() => useProfileFallbackLocation(null));
    expect(guest.result.current).toBeNull();
    // One position, resolved once in Dashboard, handed to both the feed cards and the job sheet.
    const dash = code("src/pages/home/Dashboard.tsx");
    expect(dash).toContain("const profileLoc = useProfileFallbackLocation(profile);");
    expect(dash).toContain("profileLoc={profileLoc}\n");
    expect(dash).toContain("userLoc={filters.userLoc} profileLoc={profileLoc} userId={user?.id}");
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("const fallbackLoc = resolveBrowseLoc(filters.userLoc, profileLoc);");
    // The Distance chip's fix still wins over the account's place.
    expect(resolveBrowseLoc({ status: "ready", lat: 29.95, lng: -90.07, source: "device", approximate: false }, { lat: 30.45, lng: -91.19 }))
      .toEqual({ lat: 29.95, lng: -90.07 });
    expect(resolveBrowseLoc({ status: "idle" }, { lat: 30.45, lng: -91.19 })).toEqual({ lat: 30.45, lng: -91.19 });
    expect(resolveBrowseLoc({ status: "idle" }, null)).toBeNull();
  });

  it("FTU-0355: the job sheet gets the same profile-only position the card used, so its Where tile shows the miles too", async () => {
    sheetProps.length = 0;
    const job = { id: "j1", customer_id: "poster-1", title: "Rake leaves" } as unknown as EnrichedJob;
    const noop = vi.fn();
    render(
      <DashboardDetailSheet
        detailJob={job} effectiveFee={10} allJobs={[job]} savedJobIds={new Set()} handleToggleSave={noop as never}
        userLoc={{ status: "idle" }} profileLoc={{ lat: 30.4515, lng: -91.1871 }} userId="viewer-1"
        setConfirmApplyJobId={noop as never} closeDetailJob={noop as never} handleApplyRequest={noop as never}
        handleApplyConfirm={noop as never} setReportJobId={noop as never} openDetailJob={noop as never}
        applyFieldProps={{} as never}
      />,
    );
    await waitFor(() => expect(document.querySelector("[data-sheet-probe]")).not.toBeNull());
    expect(sheetProps.at(-1)).toEqual({ userLat: 30.4515, userLng: -91.1871 });
  });

  it("FTU-0360: repeating and crew jobs say what the pay figure is per", () => {
    expect(seriesVisitsLine({ date_needed: "2037-12-07", recurrence_interval: "weekly", recurrence_days: [1], recurrence_weeks: 4 } as Parameters<typeof seriesVisitsLine>[0]))
      .toMatch(/ · pay is per visit$/);
    expect(seriesVisitsLine({ date_needed: "2037-12-07" } as Parameters<typeof seriesVisitsLine>[0])).toBeNull();
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain('<FactRow label="Visits" data-job-series="">{seriesVisitsLine(job)}</FactRow>');
    expect(code("src/components/dashboard/JobDetailDialog.tsx")).toContain('wordInLang("jh.pay.perVisit", "pay is per visit")');
    expect(code("src/components/dashboard/jobDetailDialog/JobStatTiles.tsx")).toContain('sub: wordInLang("jh.pay.perPerson", "pay is per person"),');
  });

  it("FTU-0360: a crew card on Browse says its figure is per person; a one-person card and the poster's own budget do not", () => {
    const crew = {
      id: "crew-1", title: "Move a couch", description: "", category: "moving_errands", budget: 90, location: "Lafayette, LA",
      parish: "Lafayette", date_needed: "2037-12-07", start_time: null, created_at: new Date().toISOString(),
      expires_at: null, customer_id: "poster-1", is_urgent: false, urgent_fee: 0, is_group_job: true, helpers_needed: 3, is_recurring: false,
    } as unknown as EnrichedJob;
    const card = (job: EnrichedJob, viewer = "viewer-1") => render(
      <MemoryRouter><JobCard job={job} effectiveFee={10} onApply={vi.fn()} onReport={vi.fn()} currentUserId={viewer} userLat={null} userLng={null} /></MemoryRouter>,
    );
    const a = card(crew);
    const note = a.container.querySelector("[data-crew-pay-per-person]");
    expect(note?.textContent).toBe(" · pay is per person");
    // Q3-32 review: below sm (375, 414 and 430 phones) the full words are sr-only, so a short unit must be VISIBLE there:
    // no sr-only and no hidden on its base class, only hidden from sm (640px) up where the full words take over.
    // 12-9: not from 400px, where a crew card that repeats has no room for ~110px more beside the city and time.
    const each = a.container.querySelector("[data-crew-pay-each]");
    expect(each?.textContent).toBe(" · each");
    const eachClasses = (each?.getAttribute("class") ?? "").split(/\s+/);
    expect(eachClasses).not.toContain("sr-only");
    expect(eachClasses).not.toContain("hidden");
    expect(eachClasses).toContain("sm:hidden");
    expect(eachClasses.join(" ")).not.toContain("400px");
    const noteClasses = (note?.getAttribute("class") ?? "").split(/\s+/);
    expect(noteClasses).toContain("sr-only");
    expect(noteClasses).toContain("sm:not-sr-only");
    expect(noteClasses.join(" ")).not.toContain("400px");
    a.unmount();
    // The poster's own card shows the whole budget (JobPrice's showBudget), so no per-person claim there.
    const own = card(crew, "poster-1");
    expect(own.container.querySelector("[data-crew-pay-per-person]")).toBeNull();
    expect(own.container.querySelector("[data-crew-pay-each]")).toBeNull();
    own.unmount();
    const solo = card({ ...crew, is_group_job: false, helpers_needed: 1 } as EnrichedJob);
    expect(solo.container.querySelector("[data-crew-pay-per-person]")).toBeNull();
    expect(solo.container.querySelector("[data-crew-pay-each]")).toBeNull();
    solo.unmount();
    const chip = render(<JobHelprsChip helpersNeeded={3} perPerson />);
    expect(chip.container.textContent).toContain("pay is per person");
  });

  it("V-100: at desktop web width Search, Filters and Map say what they are; phone keeps bare icons", () => {
    const filters = { activeFilterCount: 0, searchQuery: "", filtersOpen: false, searchOpen: false, setFiltersOpen: vi.fn(), setSearchOpen: vi.fn() } as unknown as Parameters<typeof BrowseFiltersButton>[0]["filters"];
    webDesktop = true;
    const desk = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(desk.container.querySelector('[data-toolbar-word="filters"]')?.textContent).toBe("Filters");
    expect(desk.container.querySelector('[data-toolbar-word="map"]')?.textContent).toBe("Map");
    desk.unmount();
    webDesktop = false;
    const phone = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(phone.container.querySelector("[data-toolbar-word]")).toBeNull();
    const actions = code("src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx");
    expect(actions).toContain('wordInLang("jh.toolbar.search", "Search")');
    expect(actions).toContain('<SearchTriggerSlot width={worded ? SEARCH_WORDED_WIDTH : "40px"} />');
  });

  it("V-099 FTU-0349 FTU-0360 V-100: every new string has Spanish, and none reads like AI copy", () => {
    const keys = Object.keys(enJobsHelpr).filter((k) => /^jh\.(browseIntro\.|pay\.per|pay\.each$|toolbar\.)/.test(k));
    expect(keys.length).toBe(12);
    for (const k of keys) {
      const es = (esJobsHelpr as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobsHelpr as Record<string, string>)[k]);
      expect((enJobsHelpr as Record<string, string>)[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
    }
    // Q3-32 review 12-9: the picked step and the dispute form's title and ledes moved into the dictionary too.
    const q332 = Object.keys(enJobsHelpr).filter((k) => k.startsWith("jh.q332."));
    expect(q332.length).toBe(4);
    for (const k of q332) {
      const es = (esJobsHelpr as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobsHelpr as Record<string, string>)[k]);
      expect((enJobsHelpr as Record<string, string>)[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
    }
  });
});
