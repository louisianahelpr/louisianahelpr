/**
 * Fix queue 12-03, packet Q1-11 (Jobs: refunds, disputes, tips and the Helpr Guarantee).
 * One test per finding, each named by its id. Behaviour on a real database (each migration applied 3x, NEW_MIGRATION=skip RED):
 *   JOB-365  src/test/pglite/reviewNoticePairsTheReciprocal.pglite.mjs (a 2-member crew: the poster reviews A after B
 *            reviewed the poster; A gets the held wording with no rating)
 *   JOB-285  src/test/pglite/secondFixRequestResetsTheRound.pglite.mjs (the second "Something's not right" resets the round)
 *   JOB-363  src/test/pglite/autoTipSkipsManualTip.pglite.mjs (a paid manual tip removes the job from auto_tip_candidates)
 * Here: the EFFECTIVE (newest) definitions say the same, the two edge functions read the same rule, and the screens are
 * mounted (JOB-286 with payout_pending and no payout account; FTU-0384 as the side that did not file).
 *
 * @mutate supabase/migrations/20261203200338_review_notice_pairs_the_reciprocal.sql |       AND reviewer_id = NEW.reviewee_id -- JOB-365 |       -- JOB-365
 * @mutate supabase/migrations/20261203200339_second_fix_request_resets_the_round.sql |   IF NEW.status = 'revision_requested'\n     AND (OLD.status IS DISTINCT FROM 'revision_requested'\n          OR NEW.revision_requested_at IS DISTINCT FROM OLD.revision_requested_at) THEN\n    NEW.revision_deadline | IF NEW.status = 'revision_requested'\n     AND (OLD.status IS DISTINCT FROM 'revision_requested') THEN\n    NEW.revision_deadline
 * @mutate supabase/migrations/20261203200340_auto_tip_skips_manual_tip.sql |         AND mt.source <> 'auto' AND mt.payment_status = 'paid'\n    )\n  UNION ALL |         AND false\n    )\n  UNION ALL
 * @mutate supabase/functions/auto-tip-charge/index.ts |         if ((manualTips ?? []).length > 0) { |         if (false) {
 * @mutate supabase/functions/create-payment/index.ts |       if ((autoTips ?? []).length > 0) { |       if (false) {
 * @mutate src/lib/autoTipForJob.ts |   if (rows.some((r) => r.payment_status === "paid" \|\| (r.source === "auto" && r.payment_status === "pending"))) return "tipped"; |   if (false) return "tipped";
 * @mutate src/components/reviewPanel/ReviewForm.tsx |  && posterTip?.state === "ask") { | ) {
 * @mutate src/components/CompletionPrompts.tsx |   const offerTip = !isHelper && !alreadyTipped && tipState?.state === "ask"; |   const offerTip = !isHelper && !alreadyTipped;
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx |   const waitsOnBank = approved && job.payment_status === "payout_pending" && !!profile && !payoutAccountReady(profile); |   const waitsOnBank = false;
 * @mutate src/components/jobDone/JobDoneSummary.tsx |               : waitsOnBank && !job.is_group_job\n |               : false\n
 * @mutate src/components/DisputeTimelineDialog.tsx |                 {t("jw.dispute.addSideSupport")} |                 Add your side and photos from the job card.
 * @mutate src/components/DisputeTimelineDialog.tsx | <Link to={supportLink} onClick={onClose} | <Link to="/support?topic=message" onClick={onClose}
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const ROOT = resolve(__dirname, "../../..");
const mocks = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  waitsOnBankArgs: [] as Array<string | null | undefined>,
  dispute: null as Record<string, unknown> | null,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "neq"]) c[m] = () => c;
    c.maybeSingle = async () => {
      if (table === "disputes") return { data: mocks.dispute, error: null };
      if (table === "jobs") {
        return {
          data: {
            title: "Mow a front lawn", helper_id: "h", customer_id: "p", budget: 40, status: "completed", payment_status: "payout_pending",
            is_group_job: false, helpers_needed: 1, urgent_fee: null, helper_fee_flat_cents: 70, helper_fee_percent: 5, platform_fee_amount: null,
            disputed_at: null, dispute_status: null, payout_scheduled_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
            proof_before_urls: [], proof_after_urls: [],
          },
          error: null,
        };
      }
      return { data: null, error: null };
    };
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return c;
  };
  return {
    supabase: {
      from: (t: string) => chain(t),
      rpc: async () => ({ data: null, error: null }),
      functions: { invoke: vi.fn() },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }), upload: vi.fn() }) },
    },
  };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "h" }, profile: mocks.profile }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0 }));
vi.mock("@/hooks/useJobRescheduled", () => ({ useJobRescheduled: () => false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: vi.fn(), loading: false }) }));
vi.mock("@/lib/payoutSetupQueries", () => ({ fetchPayoutStatus: async () => ({ payouts_enabled: false, connected: false }), payoutStatusQueryOptions: {} }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: vi.fn(), gatedProps: () => ({}) }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useHelprTakesTips", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useHelprPayoutWaitsOnBank: (helperId: string | null | undefined) => {
    mocks.waitsOnBankArgs.push(helperId);
    return helperId ? { firstName: "Eli" } : null;
  },
}));

import { HelprMoneyNotes } from "@/pages/jobs/jobPage/JobPageParts";
import type { JobPageRow } from "@/pages/jobs/jobPage/useJobPage";
import { JobDoneSummary } from "@/components/jobDone/JobDoneSummary";
import { DisputeTimelineDialog } from "@/components/DisputeTimelineDialog";
import { autoTipDollars, posterTipState } from "@/lib/autoTipForJob";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { disputeSupportSubject } from "@/lib/supportSubject";

const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const wrap = (ui: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
};

afterEach(() => {
  cleanup();
  mocks.profile = null;
  mocks.waitsOnBankArgs.length = 0;
  mocks.dispute = null;
});

describe("fix queue 12-03 Q1-11", () => {
  it("JOB-365 the 'new review' notice counts a review as revealed only when the PAIR is complete (a crew has many reviews of the poster)", () => {
    const def = DEFS.get("notify_user_on_review");
    expect(def?.file).toBe("20261203200338_review_notice_pairs_the_reciprocal.sql");
    const body = flat("notify_user_on_review");
    expect(body).toMatch(/SELECT EXISTS \( SELECT 1 FROM public\.reviews WHERE job_id = NEW\.job_id AND reviewee_id = NEW\.reviewer_id AND reviewer_id = NEW\.reviewee_id AND id <> NEW\.id \) INTO v_revealed/);
    // The held wording names no rating.
    expect(body).toMatch(/v_title := 'You have a new review'/);
    const mig = readFileSync(resolve(ROOT, "supabase/migrations/20261203200338_review_notice_pairs_the_reciprocal.sql"), "utf8");
    expect(mig).toMatch(/REVOKE ALL ON FUNCTION public\.notify_user_on_review\(\) FROM PUBLIC, anon, authenticated;/);
  });

  it("JOB-285 a second fix request (same status, a new revision_requested_at) resets the round and is counted", () => {
    const round = /IF NEW\.status = 'revision_requested' AND \(OLD\.status IS DISTINCT FROM 'revision_requested' OR NEW\.revision_requested_at IS DISTINCT FROM OLD\.revision_requested_at\) THEN/;
    for (const fn of ["set_revision_deadline", "track_revision_scope_creep"]) {
      expect(DEFS.get(fn)?.file, fn).toBe("20261203200339_second_fix_request_resets_the_round.sql");
      expect(flat(fn), fn).toMatch(round);
    }
    expect(flat("set_revision_deadline")).toMatch(/NEW\.revision_deadline := now\(\) \+ interval '72 hours'; NEW\.revision_completed_at := NULL; NEW\.revision_acceptance_deadline := NULL;/);
    expect(flat("track_revision_scope_creep")).toMatch(/NEW\.revision_count := COALESCE\(OLD\.revision_count, 0\) \+ 1;/);
    // The client's second "Something's not right" stamps a new revision_requested_at, which is what makes it a round.
    expect(src("src/pages/posts/CompletionChoiceSheet.tsx")).toMatch(/status: "revision_requested",\s*revision_note: description\.trim\(\),\s*revision_requested_at: now,/);
  });

  it("JOB-363 a paid manual tip ends the automatic tip (SQL both arms, the edge's pre-charge read), an auto tip ends the manual one, and the tip surfaces read both", () => {
    // SQL: both arms of auto_tip_candidates leave out a (job, member) the poster already tipped by hand.
    const cands = flat("auto_tip_candidates");
    expect(DEFS.get("auto_tip_candidates")?.file).toBe("20261203200340_auto_tip_skips_manual_tip.sql");
    expect(cands).toMatch(/mt\.helper_id = j\.helper_id AND mt\.tipper_id = j\.customer_id AND mt\.source <> 'auto' AND mt\.payment_status = 'paid'/);
    expect(cands).toMatch(/mt\.helper_id = g\.helper_id AND mt\.tipper_id = j\.customer_id AND mt\.source <> 'auto' AND mt\.payment_status = 'paid'/);
    // Edge: the same predicate is read after the claim and before the charge; found = a terminal row, no notice, no charge.
    const edge = src("supabase/functions/auto-tip-charge/index.ts");
    const manual = edge.search(/\.from\("tips"\)\s*\.select\("id"\)\s*\.eq\("job_id", jobId\)\s*\.eq\("helper_id", c\.helper_id\)\s*\.eq\("tipper_id", c\.customer_id\)\s*\.neq\("source", "auto"\)\s*\.eq\("payment_status", "paid"\)/);
    const claim = edge.search(/\.from\(\s*"tips"\s*\)\s*\.insert\(\{\s*job_id:\s*jobId\b[\s\S]*?payment_status: "pending"/);
    const charge = edge.search(/\.paymentIntents\.create\s*\(/);
    expect(manual).toBeGreaterThan(claim);
    expect(charge).toBeGreaterThan(manual);
    expect(edge.slice(manual, manual + 1400)).toMatch(/if \(\(manualTips \?\? \[\]\)\.length > 0\) \{[\s\S]*?await giveUp\("manual_tip_sent: [^"]*", false\);[\s\S]*?continue;/);
    expect(edge.slice(manual, manual + 1400)).toMatch(/if \(manualTipErr\) \{\s*await releaseClaimForRetry\(/);
    // create-payment tip: an automatic tip paid or being charged answers { paid: true } before any page opens.
    const pay = src("supabase/functions/create-payment/index.ts");
    const tip = pay.slice(pay.indexOf('if (action === "tip") {'));
    const autoRead = tip.search(/\.eq\("source", "auto"\)\s*\.in\("payment_status", \["paid", "pending"\]\)/);
    expect(autoRead).toBeGreaterThan(-1);
    expect(autoRead).toBeLessThan(tip.search(/stripe\.checkout\.sessions\.create|checkout\.sessions\.create/));
    expect(tip.slice(autoRead, autoRead + 900)).toMatch(/if \(\(autoTips \?\? \[\]\)\.length > 0\) \{\s*return new Response\(JSON\.stringify\(\{ paid: true \}\)/);

    // The client rule (posterTipState) and the amount (resolve_auto_tip's mirror).
    const p = { auto_tip_mode: "percent", auto_tip_value: 15, auto_tip_cap: 20, auto_tip_enabled_at: "2026-11-01T00:00:00Z" };
    expect(autoTipDollars(p, 40)).toBe(6);
    expect(autoTipDollars(p, 400)).toBe(20); // capped
    expect(autoTipDollars({ ...p, auto_tip_mode: "fixed", auto_tip_value: 5 }, 40)).toBe(5);
    expect(autoTipDollars({ ...p, auto_tip_mode: "off" }, 40)).toBe(0);
    const job = { budget: 40, completed_at: "2026-12-03T10:00:00Z" };
    const now = Date.parse("2026-12-03T10:05:00Z");
    expect(posterTipState([], p, job, now)).toBe("auto");
    expect(posterTipState([{ source: "manual", payment_status: "paid" }], p, job, now)).toBe("tipped");
    expect(posterTipState([{ source: "auto", payment_status: "pending" }], p, job, now)).toBe("tipped");
    expect(posterTipState([{ source: "auto", payment_status: "paid" }], null, job, now)).toBe("tipped");
    expect(posterTipState([{ source: "auto", payment_status: "failed" }], p, job, now)).toBe("ask"); // the auto tip ended uncharged
    expect(posterTipState([], { ...p, auto_tip_mode: "off" }, job, now)).toBe("ask");
    expect(posterTipState([], { ...p, auto_tip_enabled_at: "2026-12-04T00:00:00Z" }, job, now)).toBe("ask"); // turned on after the job
    expect(posterTipState([], p, job, Date.parse("2026-12-18T10:00:00Z"))).toBe("ask"); // past the 14-day window
    expect(posterTipState([], p, { budget: 40, completed_at: null }, now)).toBe("auto"); // approved this moment

    // The two tip surfaces ask only on 'ask', and CompletionPrompts says the automatic tip in one line.
    const prompts = src("src/components/CompletionPrompts.tsx");
    expect(prompts).toMatch(/const offerTip = !isHelper && !alreadyTipped && tipState\?\.state === "ask";/);
    expect(prompts).toMatch(/tipState\?\.state === "auto"[\s\S]{0,400}t\("jw\.autoTip\.amount"/);
    expect(prompts).toMatch(/<Dialog open=\{step === "tip" && tipDecided && offerTip && takesTips !== false\}/);
    expect(src("src/components/reviewPanel/ReviewForm.tsx")).toMatch(/if \(offerTipAfterReview\(rating\) && canTip && takesTips !== false && posterTip\?\.state === "ask"\) \{/); // Q4-03 (FTU-0422): 4 or 5 stars
    expect(enJobWorking["jw.autoTip.amount"]).toBe("Your automatic tip of {amount} goes to {name} within the hour.");
    expect(esJobWorking["jw.autoTip.amount"]).toMatch(/\{amount\}.*\{name\}/);
  });

  it("JOB-286 payout_pending with no payout account: the Helpr is told to add their bank, with Set up payouts, and the poster never reads a pay day", async () => {
    const row = {
      id: "j", title: "Mow a front lawn", description: null, category: "lawn_care", budget: 40, date_needed: null, start_time: null,
      is_flexible_schedule: false, location: null, customer_id: "p", helper_id: "h", status: "completed", payment_status: "payout_pending",
      payout_scheduled_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), urgent_fee: null, helpers_needed: 1, is_group_job: false,
      photos: [], helper_fee_flat_cents: 70, helper_fee_percent: 5, poster_fee_flat_cents: null,
    } as unknown as JobPageRow;
    // No Connect account.
    mocks.profile = { stripe_account_id: null, stripe_payouts_enabled: false };
    wrap(<HelprMoneyNotes job={row} hired />);
    const paid = document.querySelector("[data-helpr-paid]")?.textContent ?? "";
    expect(paid).toMatch(/^Approved\. Add your bank to get your \$\d+\. It goes out on the next payout after that\.$/);
    expect(paid).not.toMatch(/goes out (Sun|Mon|Tue|Wed|Thu|Fri|Sat)/);
    expect(screen.getByRole("button", { name: /Set up payouts/ })).toBeTruthy();
    cleanup();
    // Control: a ready payout account keeps the pay day and no button.
    mocks.profile = { stripe_account_id: "acct_1", stripe_payouts_enabled: true };
    wrap(<HelprMoneyNotes job={row} hired />);
    expect(document.querySelector("[data-helpr-paid]")?.textContent ?? "").toMatch(/^Approved\. Your pay goes out (Sun|Mon|Tue|Wed|Thu|Fri|Sat), /);
    expect(screen.queryByRole("button", { name: /Set up payouts/ })).toBeNull();
    cleanup();

    // The poster's Job done sheet on payout_pending: the waits-on-bank read runs, and no scheduled day is named.
    mocks.profile = null;
    wrap(<JobDoneSummary jobId="j" side="poster" otherName="Eli S." viewerId="p" />);
    expect(await screen.findByText("Eli's pay goes out once they add their bank.")).toBeTruthy();
    expect(mocks.waitsOnBankArgs).toContain("h");
    expect(document.body.textContent).not.toMatch(/scheduled to go out/);
    expect(esJobWorking["jw.payout.addBank"]).toMatch(/\{amount\}/);
  });

  it("FTU-0384 the side that did not file is told how to add their side (Helpr support), and the support link opens a report about this case", async () => {
    mocks.dispute = {
      id: "d1", job_id: "j", opener_id: "h", reason: "Didn't pay for the extra hour", evidence_urls: [], status: "open",
      created_at: "2026-12-02T10:00:00Z", decided_at: null, decided_by: null, decision_text: null, payout_split: null,
      execution_status: null, execution_helper_cents: null, execution_refund_cents: null, execution_error: null,
    };
    wrap(<DisputeTimelineDialog jobId="j" jobTitle="Mow a front lawn" userId="p" open onClose={vi.fn()} onUpdated={vi.fn()} />);
    expect(await screen.findByText(/^To add your side or photos, tap Helpr support below\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/from the job card/);
    const link = screen.getByRole("link", { name: /Helpr support/ });
    expect(link.getAttribute("href")).toBe(`/support?topic=report&subject=${encodeURIComponent(disputeSupportSubject({ id: "j", title: "Mow a front lawn" }))}`);
    expect(link.getAttribute("href")).toMatch(/^\/support\?topic=report&subject=Dispute%20on%20/);
    expect(esJobWorking["jw.dispute.addSideSupport"]).toMatch(/soporte de Helpr/);
  });
});
