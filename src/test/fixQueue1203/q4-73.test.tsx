/**
 * Fix queue 12-03 Q4-73 · Jobs: refunds, disputes and the Helpr Guarantee.
 *
 * JOB-463  a withdrawn dispute leaves jobs.disputed_at stamped; only an OPEN dispute hides Report a problem / Dispute.
 * FTU-0532 the mid-job cancel dialog says why to cancel here (not "costs the same as going quiet") and has a description.
 * JOB-470  the Helpr's disputed card has its own Ask support to decide (rpc_escalate_dispute), as its line says.
 * JOB-459  a dispute with no opener (guarantee escalation, fix-deadline sweep) never says "Your Helpr opened this", and
 *          the timeline labels it and shows the Guarantee request's photos.
 * JOB-467  the decider is "our team" across the dispute and refund flow.
 * JOB-469 / FTU-0527  the dialog is titled after the chip that opened it; notices and refund errors say "dispute".
 * JOB-476  filing says what money can come back; a whole-price refund reads "Refunded" with the card-cost line.
 * JOB-471  an open dispute reads "Dispute open" with the settle-by line; "Our team decides" on the tracker.
 *
 * @mutate src/pages/jobs/appliedJobCard/ActiveJobSection.tsx |     !job.has_active_dispute &&\n    job.status !== "disputed" | !job.disputed_at &&\n    job.status !== "disputed"
 * @mutate src/components/jobs/DisputeLink.tsx |   if (job.has_active_dispute) return false; |   if (job.disputed_at) return false;
 * @mutate src/pages/jobs/appliedJobCard/DisputedSection.tsx |         escalate.chip,\n | \n
 * @mutate src/pages/posts/postedJobCard/posterDisputeControls.ts |   const platformFiled = !job.disputed_by; |   const platformFiled = false;
 * @mutate src/components/DisputeTimelineDialog.tsx |           if (claim) claimPhotos = claim.photo_paths ?? []; |           if (claim) claimPhotos = null;
 * @mutate src/components/disputeTimeline/DisputeDecisionCard.tsx | const TRACK = ["Filed", "Our team decides", "Decided"] as const; | const TRACK = ["Filed", "Reviewing", "Decided"] as const;
 * @mutate src/components/disputeTimeline/DisputeDecisionCard.tsx |   return setupFeeKept\n    ? wordInLang | \n  return false\n    ? wordInLang
 * @mutate src/components/DisputeTimelineDialog.tsx |                 setupFeeKept={setupFeeKept} |                 setupFeeKept={false}
 * @mutate src/components/DisputeDialog.tsx | wordInLang("jw.dispute.openDispute", "Open dispute") | "Send to Helpr support"
 * @mutate src/components/DisputeTimelineDialog.tsx | {t("jw.dispute.settleBy", { time: settleByTime(settleBy) })} | You both have until {settleByTime(settleBy)} to settle it. After that, our team decides.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import ts from "typescript";

const ROOT = resolve(__dirname, "../../..");
const mocks = vi.hoisted(() => ({
  dispute: null as Record<string, unknown> | null,
  job: {} as Record<string, unknown>,
  claim: null as Record<string, unknown> | null,
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "neq", "gte", "lte", "is", "not", "filter", "update", "insert", "upsert", "delete"]) c[m] = () => c;
    const one = async () => {
      if (table === "disputes") return { data: mocks.dispute, error: null };
      if (table === "jobs") return { data: { customer_id: "p", helper_id: "h", payment_status: "escrow", ...mocks.job }, error: null };
      if (table === "job_guarantee_claims") return { data: mocks.claim, error: null };
      return { data: null, error: null };
    };
    c.maybeSingle = one;
    c.single = one;
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return c;
  };
  return {
    supabase: {
      from: (t: string) => chain(t),
      rpc: async (fn: string, args: Record<string, unknown>) => {
        mocks.rpcCalls.push({ fn, args });
        return { data: null, error: null };
      },
      channel: () => ({ on() { return this; }, subscribe: () => ({}) }),
      removeChannel: vi.fn(),
      auth: { getUser: async () => ({ data: { user: { id: "h" } }, error: null }) },
      functions: { invoke: vi.fn() },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), createSignedUrls: async () => ({ data: [], error: null }), upload: async () => ({ error: null }) }) },
    },
  };
});
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/notifications", () => ({ createNotification: vi.fn(), notifyJobParty: vi.fn() }));
vi.mock("@/pages/jobs/appliedJobCard/HelperTrackerPanel", () => ({ HelperTrackerPanel: () => null }));
vi.mock("@/pages/jobs/appliedJobCard/steps/HelperPhotoAsk", () => ({ HelperPhotoAsk: () => null }));
vi.mock("@/components/job-card/DeadlineCountdown", () => ({ default: () => null }));
vi.mock("@/components/PhotoProof", () => ({
  PhotoProofGroup: () => null,
  PhotoProofDialog: () => null,
  PhotoProofCaptureChip: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));

import { ActiveJobSection } from "@/pages/jobs/appliedJobCard/ActiveJobSection";
import { DisputedSection } from "@/pages/jobs/appliedJobCard/DisputedSection";
import { helperDisputeCopy } from "@/pages/jobs/appliedJobCard/helperDisputeCopy";
import { posterDisputeControls } from "@/pages/posts/postedJobCard/posterDisputeControls";
import { shouldShowDisputeLink } from "@/components/jobs/DisputeLink";
import { cardShowsReportProblem } from "@/pages/jobs/jobPage/ReportJobControl";
import { DisputeDialog } from "@/components/DisputeDialog";
import { DisputeTimelineDialog } from "@/components/DisputeTimelineDialog";
import { DisputeDecisionCard, DisputeTrack, type DecisionDispute, REFUNDED_NOTE, REFUNDED_NOTE_SETUP_FEE, outcomeHeadline } from "@/components/disputeTimeline/DisputeDecisionCard";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { REFUND_RPC_ERROR_COPY } from "@/lib/refundRequests/errorCopy";
import { NOTIFICATION_TEMPLATES, type TemplateFacts } from "../../../supabase/functions/_shared/notification-templates";
import { noticeInSpanish } from "../../../supabase/functions/_shared/noticeEs";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { RELIABILITY_LADDER_SENTENCE } from "@/lib/reliabilityLadder";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";

const NOW = Date.now();
const UID = "11111111-2222-3333-4444-555555555555";
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const wrap = (ui: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
};

function makeJob(over: Record<string, unknown>): Job {
  return {
    id: "job-1", title: "Mow the lawn", description: "Front and back", location: "Lafayette, LA", customer_id: "p", helper_id: "h",
    budget: 100, category: "yard_work", date_needed: jobLocalDateISO(-1), start_time: "09:00", latitude: null, longitude: null,
    proof_before_urls: [], proof_after_urls: [], helper_confirmed_at: ago(48), helper_dayof_confirmed_at: ago(30), poster_confirmed_at: ago(47),
    poster_confirmed_working_at: null, helper_on_the_way_at: null, helper_arrived_at: null, helper_completed_at: null, poster_completed_at: null,
    revision_requested_at: null, revision_deadline: null, revision_completed_at: null, revision_acceptance_deadline: null, revision_note: null,
    disputed_at: null, disputed_by: null, has_active_dispute: false, dispute_status: null, status: "in_progress",
    ...over,
  } as unknown as Job;
}
const makeApp = (job: Job) => ({ id: "app-1", job_id: job.id, helper_id: "h", status: "accepted", created_at: ago(72), job } as unknown as AppliedApp);

function renderActive(job: Job, trackingStatus: string) {
  return wrap(
    <ActiveJobSection
      app={makeApp(job)} job={job} status={job.status} userId="h"
      initialTracking={{ id: "t-1", status: trackingStatus, latitude: null, longitude: null, eta_minutes: null, updated_at: ago(1) }}
      completingJobId={null} onComplete={vi.fn()} onResolveRevision={vi.fn()} onOpenDispute={vi.fn()} navigate={vi.fn()}
    />,
  );
}

function renderDisputed(job: Job) {
  return wrap(
    <DisputedSection
      app={makeApp(job)} job={job} userId="h" navigate={vi.fn()} onViewDispute={vi.fn()} onRefresh={vi.fn()}
      disputeResponse="" setDisputeResponse={vi.fn()} respondingJobId={null} setRespondingJobId={vi.fn()}
      submittingResponse={false} setSubmittingResponse={vi.fn()}
    />,
  );
}

/** User-visible strings (string literals, template text, JSX text) through the TS AST, so comments never count. */
function visibleStrings(file: string): string[] {
  const src = ts.createSourceFile(file, readFileSync(resolve(ROOT, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) out.push(n.text.replace(/\s+/g, " ").trim());
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      if (/\s/.test(n.text.trim())) out.push(n.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return out.filter(Boolean);
}

/** Every action on the card's row, including the ones jsdom's zero width folds into More. */
function rowActions(): string {
  const more = screen.queryByRole("button", { name: /^(More|Más)/ });
  if (more) fireEvent.click(more);
  return document.body.textContent ?? "";
}

beforeAll(() => {
  Element.prototype.scrollTo = Element.prototype.scrollTo ?? (() => {});
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
});

afterEach(() => {
  cleanup();
  __resetLangForTests();
  mocks.dispute = null;
  mocks.job = {};
  mocks.claim = null;
  mocks.rpcCalls.length = 0;
});

describe("fix queue 12-03 Q4-73", () => {
  it("JOB-463 a withdrawn dispute (disputed_at kept, no open dispute) on an in_progress job shows Report a problem again", () => {
    const onWay = { helper_on_the_way_at: ago(3), helper_arrived_at: ago(2), poster_confirmed_working_at: ago(1) };
    renderActive(makeJob({ ...onWay, disputed_at: ago(5), has_active_dispute: false }), "working");
    expect(rowActions()).toContain("Report a problem");
    cleanup();
    renderActive(makeJob({ ...onWay, disputed_at: ago(5), has_active_dispute: true }), "working");
    expect(rowActions()).not.toContain("Report a problem");
    // The job page's note mirrors the card.
    expect(cardShowsReportProblem({ status: "in_progress", helper_on_the_way_at: "t", disputed_at: "t", has_active_dispute: false })).toBe(true);
    // The poster's Dispute: past the fix window, a withdrawn dispute does not hide it; an open one does.
    const poster = { status: "revision_requested", poster_completed_at: null, helper_completed_at: null, revision_requested_at: ago(80), revision_deadline: ago(1), disputed_at: ago(5) };
    expect(shouldShowDisputeLink({ ...poster, has_active_dispute: false }, "customer")).toBe(true);
    expect(shouldShowDisputeLink({ ...poster, has_active_dispute: true }, "customer")).toBe(false);
  });

  it("FTU-0532 the mid-job cancel dialog says to cancel here instead of not showing up, with a description and the reason box", async () => {
    renderActive(makeJob({}), "accepted");
    rowActions();
    fireEvent.click(screen.getByText("Cancel job"));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Cancelling now counts as a reliability strike: a second is a final warning");
    expect(dialog.textContent).toContain("Please cancel here instead of not showing up. The person who posted it hears right away and can find someone else.");
    expect(dialog.textContent).toContain('We tell the person who posted "Mow the lawn" right away.');
    expect(dialog.textContent).not.toMatch(/going quiet|costs exactly the same/);
    expect(screen.getByLabelText(/What happened\?/)).toBeTruthy();

    // Review: the callout is one i18n key, and a Spanish reader gets it all in Spanish, ladder too.
    expect(enJobWorking["jw.cx.reliabilityLadder"]).toBe(RELIABILITY_LADDER_SENTENCE);
    cleanup();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    renderActive(makeJob({}), "accepted");
    rowActions();
    fireEvent.click(screen.getByText(esJobWorking["jw.cancelJob"]));
    const es = screen.getByRole("alertdialog").textContent ?? "";
    expect(es).toContain(esJobWorking["jw.cx.midJobCallout"].replace("{ladder}", esJobWorking["jw.cx.reliabilityLadder"]));
    expect(es).not.toMatch(/Cancelling now|reliability strike|final warning|Please cancel here/);
  });

  it("JOB-470 the Helpr's disputed card offers Ask support to decide while the dispute is open, and it calls rpc_escalate_dispute", async () => {
    renderDisputed(makeJob({ status: "disputed", dispute_status: "open", disputed_by: "h", has_active_dispute: true, disputed_at: ago(2) }));
    expect(rowActions()).toContain("Ask support to decide");
    fireEvent.click(screen.getByText("Ask support to decide"));
    expect(await screen.findByText("Ask Helpr support to decide?")).toBeTruthy();
    const confirm = screen.getAllByRole("button", { name: "Ask support to decide" }).slice(-1)[0]!;
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.rpcCalls).toEqual([{ fn: "rpc_escalate_dispute", args: { _job_id: "job-1" } }]));
    cleanup();
    renderDisputed(makeJob({ status: "disputed", dispute_status: "escalated", disputed_by: "h", has_active_dispute: true }));
    expect(rowActions()).not.toContain("Ask support to decide");
    // The line that names it is now true.
    expect(helperDisputeCopy({ disputed_by: "h", dispute_status: "open" }, "h").consequenceText).toContain("tap Ask support to decide");
    expect(esJobWorking["jw.dispute.askSupport"]).toBeTruthy();
  });

  it("JOB-459 a dispute with no opener never says 'Your Helpr opened this', and the timeline shows the Guarantee request's photos", async () => {
    const poster = posterDisputeControls({ disputed_by: null, dispute_status: "open", dispute_deadline: ago(-24) }, "p");
    expect(poster.consequenceText).toBe(enJobWorking["jw.dispute.posterPlatformOpened"]);
    expect(poster.policyText).toBe(enJobWorking["jw.dispute.posterPlatformOpened"]);
    expect(`${poster.consequenceText} ${poster.policyText}`).not.toMatch(/Your Helpr opened this/);
    expect(posterDisputeControls({ disputed_by: "h", dispute_status: "open" }, "p").consequenceText).toMatch(/^Your Helpr opened this/);
    const helpr = helperDisputeCopy({ disputed_by: null, dispute_status: "open" }, "h");
    expect(helpr.headline).toBe("Our team opened this one.");
    expect(helpr.consequenceText).toBe(enJobWorking["jw.dispute.platformOpenedNext"]);

    mocks.dispute = { id: "d1", job_id: "job-1", opener_id: null, reason: "Helpr Guarantee: the fence is still loose", evidence_urls: [], status: "open", created_at: ago(2), decided_at: null };
    mocks.claim = { id: "c1", job_id: "job-1", status: "disputed", note: "Still loose", photo_paths: [`${UID}/disputes/${UID}/a.jpg`, `${UID}/disputes/${UID}/b.jpg`] };
    mocks.job = { dispute_status: "open", dispute_deadline: ago(-24) };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByText(/opened by our team from the Helpr Guarantee request/)).toBeTruthy();
    expect(screen.getByText(/Photos on file · 2/)).toBeTruthy();
  });

  it("JOB-467 the dispute and refund flow names the decider 'our team', never 'an admin' or 'Helpr decides'", async () => {
    const surfaces = [
      "src/components/DisputeDialog.tsx",
      "src/pages/posts/postedJobCard/posterDisputeControls.ts",
      "src/pages/posts/postedJobCard/steps/DisputedStep.tsx",
      "src/pages/jobs/appliedJobCard/helperDisputeCopy.ts",
      "src/components/disputeTimeline/DisputeDecisionCard.tsx",
      "src/components/DisputeTimelineDialog.tsx",
      "src/components/guarantee/HelprGuaranteePanel.tsx",
      "src/lib/i18n/enJobs.ts",
      "src/components/refund/RefundRequestPanel.tsx",
      "src/components/refund/RefundRequestDialog.tsx",
      "src/lib/refundRequests/errorCopy.ts",
      "supabase/functions/_shared/refundRequestHold.ts",
    ];
    let scanned = 0;
    const bad: string[] = [];
    for (const f of surfaces) {
      for (const s of visibleStrings(f)) {
        scanned++;
        if (/\ban admin\b|Helpr decides|let Helpr decide|Helpr support (decides|is deciding|is reviewing|will look)|escalate to an admin|Send to an admin|— Helpr\b/i.test(s)) bad.push(`${f}: "${s.slice(0, 100)}"`);
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
    expect(scanned).toBeGreaterThan(150);
    const dialog = readFileSync(resolve(ROOT, "src/components/DisputeDialog.tsx"), "utf8");
    expect(dialog).toContain("Our team reads this to decide.");
    // JOB-490: the Guarantee panel's words moved to enJobs gu.* (with Spanish).
    expect(readFileSync(resolve(ROOT, "src/lib/i18n/enJobs.ts"), "utf8")).toContain('"gu.p.sendTeam": "Send to our team"');

    // Review: the decider line on the decision card is in Spanish for a Spanish reader.
    const decided: DecisionDispute = { status: "decided", decided_by: "a", execution_status: "executed", execution_helper_cents: 0, execution_refund_cents: 7612 };
    const card = (d: DecisionDispute) =>
      render(<DisputeDecisionCard dispute={d} side="poster" headline="Decided" executed closeReason={null} decisionText="Not done" setupFeeKept={false} />);
    card(decided);
    expect(screen.getByText("From our team")).toBeTruthy();
    cleanup();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    card(decided);
    expect(screen.getByText(esJobWorking["jw.dispute.decidedByTeam"])).toBeTruthy();
    expect(screen.queryByText(/From our team/)).toBeNull();
    cleanup();
    card({ ...decided, decided_by: null });
    expect(screen.getByText(esJobWorking["jw.dispute.decidedAfterDeadline"])).toBeTruthy();
    expect(screen.queryByText(/From our team/)).toBeNull();
  });

  it("JOB-469 FTU-0527 the dialog is titled after its chip, and notices and refund errors call it a dispute", () => {
    wrap(<DisputeDialog jobId="job-1" side="helper" open onClose={vi.fn()} onDisputed={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Report a problem" })).toBeTruthy();
    expect(screen.queryByText("Something's not right")).toBeNull();
    // FTU-0527: the Helpr's "Report a problem" says it becomes a dispute, and the button no longer claims support takes it now.
    expect(screen.getByText(/^This opens a dispute on the job\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open dispute" })).toBeTruthy();
    expect(screen.queryByText("Send to Helpr support")).toBeNull();
    cleanup();
    wrap(<DisputeDialog jobId="job-1" side="poster" open onClose={vi.fn()} onDisputed={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Dispute this job" })).toBeTruthy();
    expect(screen.getByText("Our team looks at what happened and decides who gets the money. Tell us what went wrong.")).toBeTruthy();

    // The job and its dispute are separate rows, so each literal is graded against its own table.
    const job = { id: "j", status: "in_progress", title: "Move a couch", customer_id: "c", helper_id: "s", dispute_status: "open", dispute_helper_response: "I did it", payment_status: "released" };
    const dispute = { status: "withdrawn", opener_id: "s" };
    const base = {
      job, senderRole: "helper", senderId: "s", dispute, senderFirstName: "Dana", posterFirstName: "Dana", now: new Date(),
    } as unknown as TemplateFacts;
    const withdrawn = NOTIFICATION_TEMPLATES.dispute_withdrawn.build(base)!;
    const answered = NOTIFICATION_TEMPLATES.dispute_response.build(base)!;
    const resolved = NOTIFICATION_TEMPLATES.dispute_resolved.build({ ...base, senderRole: "poster", job: { ...base.job, customer_id: "s", helper_id: "h" } } as TemplateFacts)!;
    expect([withdrawn.title, answered.title, resolved.title]).toEqual(["Dispute withdrawn", "Dana added their side of the dispute", "Dispute resolved"]);
    for (const n of [withdrawn, answered, resolved]) {
      expect(`${n.title} ${n.message}`).not.toMatch(/\bissue\b/i);
      expect(noticeInSpanish(n.title)).not.toBe(n.title);
      expect(noticeInSpanish(n.message)).not.toBe(n.message);
    }
    const errors = JSON.stringify(REFUND_RPC_ERROR_COPY);
    expect(errors).not.toContain("Something's not right");
    expect(REFUND_RPC_ERROR_COPY.rpc_open_refund_request.refund_request_crew_job).toContain("use Dispute on the job card");
  });

  it("JOB-476 filing says what can come back, and a whole-price refund reads Refunded with the card-cost line", () => {
    wrap(<DisputeDialog jobId="job-1" side="poster" open onClose={vi.fn()} onDisputed={vi.fn()} />);
    expect(screen.getByText("Our team can refund some or all of the job price. The card cost, and a first job's one-time setup fee, aren't refunded.")).toBeTruthy();
    cleanup();
    expect(outcomeHeadline("poster", { poster: 1, helper: 0 }, true)).toBe("Refunded");
    const dispute = { status: "decided", decided_by: "a", execution_status: "executed", execution_helper_cents: 0, execution_refund_cents: 7612 };
    const card = (setupFeeKept: boolean | null) =>
      render(<DisputeDecisionCard dispute={dispute} side="poster" headline={outcomeHeadline("poster", { poster: 1 })} executed closeReason={null} decisionText="Not done" setupFeeKept={setupFeeKept} />);
    card(false);
    expect(screen.getByText("Refunded")).toBeTruthy();
    expect(screen.getByText(REFUNDED_NOTE)).toBeTruthy();
    expect(screen.queryByText("Full refund")).toBeNull();
    cleanup();
    // A first job kept its one-time setup fee too (execute-dispute-split's setupFeeKeptCents): never "everything except the card cost".
    card(true);
    expect(screen.getByText(REFUNDED_NOTE_SETUP_FEE)).toBeTruthy();
    expect(screen.queryByText(REFUNDED_NOTE)).toBeNull();
    cleanup();
    // Not known: no line, rather than a guess.
    card(null);
    expect(screen.getByText("Refunded")).toBeTruthy();
    expect(screen.queryByText(REFUNDED_NOTE)).toBeNull();
    expect(screen.queryByText(REFUNDED_NOTE_SETUP_FEE)).toBeNull();
  });

  it("JOB-476 the timeline reads the job's onboarding_fee_amount: a first job's refund names the kept setup fee", async () => {
    const decided = {
      id: "d1", job_id: "job-1", opener_id: "p", reason: "Not finished", evidence_urls: [], status: "decided", created_at: ago(80),
      decided_at: ago(2), decided_by: "a", decision_text: "Not done", payout_split: { poster: 1, helper: 0 },
      execution_status: "executed", execution_helper_cents: 0, execution_refund_cents: 9600,
    };
    mocks.dispute = decided;
    mocks.job = { dispute_status: "resolved", onboarding_fee_amount: 2 };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByText(REFUNDED_NOTE_SETUP_FEE)).toBeTruthy();
    expect(screen.queryByText(REFUNDED_NOTE)).toBeNull();
    cleanup();
    mocks.dispute = decided;
    mocks.job = { dispute_status: "resolved", onboarding_fee_amount: null };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByText(REFUNDED_NOTE)).toBeTruthy();
    expect(screen.queryByText(REFUNDED_NOTE_SETUP_FEE)).toBeNull();
  });

  it("JOB-471 an open dispute reads Dispute open with the settle-by line, an escalated one Our team is deciding, and the tracker says Our team decides", async () => {
    render(<DisputeTrack step={1} />);
    expect(screen.getByText("Our team decides")).toBeTruthy();
    expect(screen.queryByText("Reviewing")).toBeNull();
    cleanup();

    mocks.dispute = { id: "d1", job_id: "job-1", opener_id: "p", reason: "Not finished", evidence_urls: [], status: "open", created_at: ago(2), decided_at: null };
    mocks.job = { dispute_status: "open", dispute_deadline: ago(-24) };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByText(/You both have until .+ to settle it\. After that, our team decides\./)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Dispute open" })).toBeTruthy();
    expect(screen.queryByText("Under review")).toBeNull();
    cleanup();

    mocks.job = { dispute_status: "escalated", dispute_deadline: ago(-24) };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: "Our team is deciding" })).toBeTruthy();
    expect(screen.queryByText(/You both have until/)).toBeNull();

    const step = readFileSync(resolve(ROOT, "src/pages/posts/postedJobCard/steps/DisputedStep.tsx"), "utf8");
    expect(step).toMatch(/\? t\("jw\.dispute\.posterWithTeam"\)[\s\S]{0,120}: t\("jw\.dispute\.openTitle"\)\}/);
    expect(enJobWorking["jw.dispute.posterWithTeam"]).toBe("With our team to decide");
    expect(enJobWorking["jw.dispute.openTitle"]).toBe("Dispute open");
    expect(step).not.toContain("Dispute under review");
  });

  it("JOB-471 the new dispute words are in English and Spanish, and a Spanish reader gets them with a Spanish clock", async () => {
    const keys = [
      "jw.dispute.titleHelpr", "jw.dispute.titlePoster", "jw.dispute.posterLede", "jw.dispute.helprOpensDispute", "jw.dispute.openDispute",
      "jw.dispute.posterRefundBullet", "jw.dispute.refunded", "jw.dispute.refundedNote", "jw.dispute.refundedNoteSetupFee",
      "jw.dispute.openTitle", "jw.dispute.decidingTitle", "jw.dispute.settleBy", "jw.dispute.trackDecides", "jw.dispute.posterWithTeam",
      "jw.dispute.openedFromGuarantee", "jw.cx.midJobDescription", "jw.cx.midJobCallout", "jw.cx.reliabilityLadder",
      "jw.dispute.decidedByTeam", "jw.dispute.decidedAfterDeadline", "jw.dispute.helprLede",
    ] as const;
    for (const k of keys) {
      expect(enJobWorking[k], k).toBeTruthy();
      expect(esJobWorking[k], k).toBeTruthy();
      expect(esJobWorking[k], k).not.toBe(enJobWorking[k]);
    }
    expect(enJobWorking["jw.dispute.refundedNote"]).toBe(REFUNDED_NOTE);
    expect(enJobWorking["jw.dispute.refundedNoteSetupFee"]).toBe(REFUNDED_NOTE_SETUP_FEE);

    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const deadline = new Date(NOW + 24 * 3_600_000).toISOString();
    mocks.dispute = { id: "d1", job_id: "job-1", opener_id: "p", reason: "Not finished", evidence_urls: [], status: "open", created_at: ago(2), decided_at: null };
    mocks.job = { dispute_status: "open", dispute_deadline: deadline };
    wrap(<DisputeTimelineDialog jobId="job-1" jobTitle="Fix the fence" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByRole("heading", { name: esJobWorking["jw.dispute.openTitle"] })).toBeTruthy();
    const esClock = new Date(deadline).toLocaleString("es-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
    expect(screen.getByText(esJobWorking["jw.dispute.settleBy"].replace("{time}", esClock))).toBeTruthy();
    expect(screen.getByText(esJobWorking["jw.dispute.trackDecides"])).toBeTruthy();
    cleanup();
    wrap(<DisputeDialog jobId="job-1" side="helper" open onClose={vi.fn()} onDisputed={vi.fn()} />);
    expect(screen.getByRole("heading", { name: esJobWorking["jw.dispute.titleHelpr"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: esJobWorking["jw.dispute.openDispute"] })).toBeTruthy();

    // FTU-0527 review: the Helpr's lede is one key, so the paragraph is all Spanish (exact match: no English tail).
    expect(screen.getByText(esJobWorking["jw.dispute.helprLede"])).toBeTruthy();
  });
});
