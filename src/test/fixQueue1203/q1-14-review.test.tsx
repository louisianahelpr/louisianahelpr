/**
 * Fix queue 1203, packet Q1-14, the reviewer's second pass (client half and the migration's shape). The first pass is
 * q1-14.test.tsx and q1-14.edge.test.ts.
 *
 * JOB-366: create-payment answers { paid: true, recent: true } to a tip for the same Helpr within 10 minutes. The tip
 *          sheet now asks "You tipped X a few minutes ago. Send another tip?" instead of saying "Your tip went
 *          through.", and its button resends with confirmAnother: true.
 * JOB-564: an admin who is the job's poster, Helpr or on its crew can't force its status (new migration
 *          20261205172905, behaviour proved in src/test/pglite/adminPartyCannotForceOwnJobStatus.pglite.mjs), and
 *          Admin > Jobs (Remove Job, Manual Override, Refund Poster) and Admin > Disputes (Decide, Quick: Release,
 *          Quick: Refund, Helpr at fault) show her the reason instead of the buttons.
 * FTU-0141 / FTU-1678: the sell half is in src/test/guestSellDraftSurvivesSignup.test.tsx.
 *
 * @mutate src/components/TipDialog.tsx |       if (data?.recent === true && !confirmAnother) { setRecentAsk(true); return; } |
 * @mutate src/components/TipDialog.tsx | ...(confirmAnother ? { confirmAnother: true } : {}) }, | },
 * @mutate src/components/CompletionPrompts.tsx |       if (data?.recent === true && !confirmAnother) { setTipRecentAsk(true); return; } |
 * @mutate src/components/admin/useViewerIsJobParty.ts |         if (me && (me === customerId \|\| me === helperId)) party = true; |         if (false) party = true;
 * @mutate src/components/admin/useViewerIsJobParty.ts |           party = (rows ?? []).length > 0; |           party = false;
 * @mutate src/components/admin/adminJobs/JobDetailDialog.tsx |   const viewerIsParty = useViewerIsJobParty(detailJob) === true; |   const viewerIsParty = false;
 * @mutate src/components/admin/adminDisputes/DisputeCard.tsx |   const viewerIsParty = useViewerIsJobParty(job) === true; |   const viewerIsParty = false;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  invoke: vi.fn(),
  toast: vi.fn(),
  me: "admin-1" as string | null,
  crew: [] as Array<{ helper_id: string }>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const chain = (rows: () => unknown[]) => {
    const q: Record<string, unknown> = {};
    q.select = () => q;
    q.eq = () => q;
    q.in = () => q;
    q.order = () => q;
    q.limit = async () => ({ data: rows(), error: null });
    q.maybeSingle = async () => ({ data: null, error: null });
    q.single = async () => ({ data: null, error: { message: "none" } });
    return q;
  };
  return {
    supabase: {
      functions: { invoke: (...a: unknown[]) => h.invoke(...a) },
      auth: { getSession: async () => ({ data: { session: h.me ? { user: { id: h.me } } : null } }) },
      from: (table: string) => chain(() => (table === "group_job_helpers" ? h.crew : [])),
      rpc: async () => ({ data: null, error: null }),
    },
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => h.toast(...a), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useJobAccessNote", () => ({ useJobAccessNote: () => null }));
vi.mock("@/components/admin/adminJobs/EndSeriesSection", () => ({ EndSeriesSection: () => null }));

import { TipDialog } from "@/components/TipDialog";
import { JobDetailDialog } from "@/components/admin/adminJobs/JobDetailDialog";
import { enJobPoster } from "@/lib/i18n/enJobPoster";
import { esJobPoster } from "@/lib/i18n/esJobPoster";
import type { Job } from "@/components/admin/adminJobs/types";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const render = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  h.invoke.mockReset();
  h.toast.mockReset();
  h.me = "admin-1";
  h.crew = [];
});
afterEach(cleanup);

describe("JOB-366: a tip within 10 minutes of the last one asks, it never says it went through", () => {
  it("JOB-366: recent:true shows the ask and no success toast; tapping it resends with confirmAnother: true", async () => {
    h.invoke.mockResolvedValueOnce({ data: { paid: true, recent: true }, error: null });
    h.invoke.mockReturnValueOnce(new Promise(() => {}));
    const onClose = vi.fn();
    render(<TipDialog jobId="job-1" helperName="Marie Thibodeaux" open onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "$5" }));
    fireEvent.click(screen.getByRole("button", { name: /^Pay \$/ }));
    const ask = await screen.findByTestId("tip-recent-ask");
    expect(ask.getAttribute("role")).toBe("status");
    expect(ask.textContent).toBe("You tipped Marie a few minutes ago. Send another tip?");
    expect(h.toast).not.toHaveBeenCalledWith("Your tip went through.");
    expect(onClose).not.toHaveBeenCalled();
    const first = h.invoke.mock.calls[0][1] as { body: Record<string, unknown> };
    expect(first.body.confirmAnother).toBeUndefined();

    fireEvent.click(screen.getByRole("button", { name: "Send another tip" }));
    await waitFor(() => expect(h.invoke).toHaveBeenCalledTimes(2));
    const second = h.invoke.mock.calls[1][1] as { body: Record<string, unknown> };
    expect(second.body).toMatchObject({ action: "tip", jobId: "job-1", amount: 5, confirmAnother: true });
  });

  it("JOB-366: control: a page paid elsewhere (paid:true without recent) still says the tip went through", async () => {
    h.invoke.mockResolvedValueOnce({ data: { paid: true }, error: null });
    const onClose = vi.fn();
    render(<TipDialog jobId="job-1" helperName="Marie" open onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "$5" }));
    fireEvent.click(screen.getByRole("button", { name: /^Pay \$/ }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith("Your tip went through."));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByTestId("tip-recent-ask")).toBeNull();
  });

  it("JOB-366, JOB-564: the job-done prompt handles recent:true the same way (source), and the words are in English and Spanish", () => {
    const prompts = read("src/components/CompletionPrompts.tsx");
    expect(prompts).toContain("if (data?.recent === true && !confirmAnother) { setTipRecentAsk(true); return; }");
    expect(prompts).toContain("...(confirmAnother ? { confirmAnother: true } : {})");
    for (const k of ["jp.tipRecentAsk", "jp.tipRecentAskNoName", "jp.tipSendAnother", "jp.adminParty"] as const) {
      expect(enJobPoster[k]).toBeTruthy();
      expect(esJobPoster[k]).toBeTruthy();
      expect(enJobPoster[k]).not.toMatch(/—/);
      expect(esJobPoster[k]).not.toMatch(/—/);
    }
  });
});

const job = (over: Partial<Job>): Job => ({
  id: "job-9", title: "Fence repair", status: "disputed", payment_status: "escrow", customer_id: "poster-1", helper_id: "helper-1",
  budget: 120, category: "handyman", created_at: "2026-12-01T12:00:00Z", photos: [],
  ...over,
} as unknown as Job);

function openDialog(j: Job) {
  return render(
    <JobDetailDialog
      detailJob={j} deleteOpen={false} jobFlags={new Map()} resolvedFlags={new Set()} posterName="Poster" helperName="Helpr"
      onClose={() => {}} onReopenFlag={() => {}} onMarkFlagResolved={() => {}} onOpenDelete={() => {}} onOpenOverride={() => {}} onOpenRefund={() => {}}
    />,
  );
}

describe("JOB-564: Admin > Jobs hides Remove Job, Manual Override and Refund Poster from an admin on the job", () => {
  for (const [who, over, crew] of [
    ["the job's Helpr", { helper_id: "admin-1" }, []],
    ["the job's poster", { customer_id: "admin-1" }, []],
    ["on the crew", { helper_id: null }, [{ helper_id: "admin-1" }]],
  ] as const) {
    it(`JOB-564: an admin who is ${who} gets the reason, not the buttons`, async () => {
      h.crew = [...crew];
      openDialog(job(over));
      const line = await screen.findByTestId("admin-job-party");
      expect(line.textContent).toBe("You're part of this job, so another admin has to do this.");
      expect(screen.queryByRole("button", { name: /Remove Job/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Manual Override/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Refund Poster/ })).toBeNull();
    });
  }

  it("JOB-564: control: an admin who is not on the job keeps all three", async () => {
    // In progress, not disputed: Q1-01 (JOB-562 review 2) hides Remove Job on a disputed job (decide it in Disputes).
    openDialog(job({ status: "in_progress" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Refund Poster/ })).toBeTruthy());
    // The party read has settled (no line comes), and the buttons are still there.
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("admin-job-party")).toBeNull();
    expect(screen.getByRole("button", { name: /Remove Job/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Manual Override/ })).toBeTruthy();
  });

  it("JOB-564: Admin > Disputes swaps the decision row for the same line (source)", () => {
    const card = read("src/components/admin/adminDisputes/DisputeCard.tsx");
    expect(card).toContain("const viewerIsParty = useViewerIsJobParty(job) === true;");
    expect(card).toMatch(/!unsettled && viewerIsParty && \(\s*<p role="status"[^>]*>\{t\("jp\.adminParty"\)\}<\/p>/);
    // The whole decision row sits behind !viewerIsParty: Decide, both quick actions and Helpr at fault.
    const row = card.indexOf("!unsettled && !viewerIsParty && (");
    const rowEnd = card.indexOf("{filter === \"open\" && isActivePanel && crewJob && (", row);
    expect(row).toBeGreaterThan(0);
    for (const label of ["Decide Outcome", "Quick: Release to Helpr", "Quick: Refund Poster", "Helpr at fault"]) {
      const at = card.indexOf(label, row);
      expect(at > row && at < rowEnd).toBe(true);
    }
  });
});

describe("JOB-564: the status trigger refuses an admin on the job (migration shape; behaviour in the PGlite proof)", () => {
  const sql = blankSqlComments(read("supabase/migrations/20261221202011_withdrawn_dispute_returns_to_its_fix.sql"));
  it("JOB-564: restates enforce_job_status_transition with the party branch before the admin bypass", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.enforce_job_status_transition()");
    const branch = sql.indexOf("OR EXISTS (SELECT 1 FROM public.group_job_helpers g WHERE g.job_id = OLD.id AND g.helper_id = auth.uid())");
    const bypass = sql.indexOf("    RETURN NEW;\n  END IF;\n\n  IF NOT EXISTS (");
    expect(branch).toBeGreaterThan(0);
    expect(bypass).toBeGreaterThan(branch);
    expect(sql).toContain("RAISE EXCEPTION 'You''re part of this job, so another admin has to do this. Nothing was changed.'");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.enforce_job_status_transition() FROM PUBLIC, anon, authenticated;");
    // No move out of 'disputed' is on the party's member list (only rpc_withdraw_dispute's flag lets the opener out).
    const list = sql.slice(sql.indexOf("NOT IN ("), sql.indexOf(") THEN", sql.indexOf("NOT IN (")));
    expect(list).not.toMatch(/\('disputed',/);
    expect((list.match(/\('[a-z_]+', '[a-z_]+'\)/g) ?? []).length).toBeGreaterThan(15);
  });
});
