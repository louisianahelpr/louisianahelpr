/**
 * Fix queue 12-03, Q4-49, DEC-534: a haul-away job and an "Add a Helpr" setup job link back to the Declutter listings
 * or purchase they came from, on the job page, the posted card and PaymentSuccess; "Book again" never copies a
 * haul-away job as a plain moving job.
 *
 * Server: migration 20261210180100_declutter_job_origin.sql, behaviour proof
 * src/test/pglite/declutterJobOriginQ449.pglite.mjs (ALL PASS applied 3x; 9 FAIL with NEW_MIGRATION=skip). This file
 * pins the newest definition's privacy rules and renders the client pieces against a stubbed RPC.
 *
 * @mutate supabase/migrations/20261210180100_declutter_job_origin.sql | WHERE j.id = p_job_id AND v_uid IS NOT NULL; | WHERE j.id = p_job_id;
 * @mutate supabase/migrations/20261210180100_declutter_job_origin.sql |   IF NOT v_is_poster AND v_helper IS DISTINCT FROM v_uid THEN |   IF false THEN
 * @mutate supabase/migrations/20261210180100_declutter_job_origin.sql |     'order_id', CASE WHEN v_is_poster AND v_buyer IS NOT DISTINCT FROM v_uid THEN v_order END, |     'order_id', v_order,
 * @mutate src/components/declutter/DeclutterJobOrigin.tsx |       {it.id && o.kind === "haul_away" ? <Link | {false ? <Link
 * @mutate src/pages/posts/postedJobCard/steps/CompletedStep.tsx |         haulAway ? null :\n |
 * @mutate src/pages/posts/postedJobCard/PostedJobDetails.tsx |       {origin}\n |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { openMore } from "../helpers/openMore";
import type { Job } from "@/components/job-card/activityConstants";
import type { PosterStepCtx } from "@/pages/posts/postedJobCard/steps/posterStepContract";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), from: vi.fn(() => { throw new Error("no table reads in this test"); }) },
}));
const declutterOn = { on: true };
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" && declutterOn.on, useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: false, failed: false, tryAgain: () => {} }) }));
vi.mock("@/hooks/useHelprTakesTips", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useHelprTakesTips")>()),
  useHelprTakesTips: () => null,
}));

import { DeclutterJobOrigin } from "@/components/declutter/DeclutterJobOrigin";
import { PostedJobDetails } from "@/pages/posts/postedJobCard/PostedJobDetails";
import { CompletedStep } from "@/pages/posts/postedJobCard/steps/CompletedStep";
import { useDeclutterOrderIdForJob } from "@/lib/declutter/jobOrigin";

const ROOT = join(__dirname, "../../..");
const MIG = join(ROOT, "supabase/migrations");
const HJOB = "21000000-0000-4000-8000-000000000021";
const SJOB = "22000000-0000-4000-8000-000000000022";
const ORDER = "31000000-0000-4000-8000-000000000031";
const ITEM = "11000000-0000-4000-8000-000000000011";

/** The newest CREATE FUNCTION public.<name> body across every migration, comments blanked. */
function newestFn(name: string): string {
  let hit: string | null = null;
  const re = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
  for (const f of readdirSync(MIG).filter((x) => x.endsWith(".sql")).sort()) {
    const sql = blankSqlComments(readFileSync(join(MIG, f), "utf8"));
    const m = [...sql.matchAll(re)].slice(-1)[0];
    if (!m) continue;
    const rest = sql.slice(m.index);
    const tag = /\bAS\s+(\$\w*\$)/i.exec(rest)!;
    const end = rest.indexOf(tag[1], tag.index + tag[0].length);
    hit = rest.slice(0, rest.indexOf(";", end) + 1);
    const grants = sql.slice(m.index).match(/GRANT EXECUTE ON FUNCTION public\.declutter_job_origin\(uuid\) TO [^;]+;/);
    if (grants) hit += `\n${grants[0]}`;
  }
  if (!hit) throw new Error(`no migration creates ${name}`);
  return hit;
}

const wrap = (ui: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

function answer(byJob: Record<string, unknown>) {
  rpc.mockImplementation((name: string, args: { p_job_id?: string }) => {
    if (name !== "declutter_job_origin") return Promise.resolve({ data: null, error: { message: "unexpected rpc" } });
    return Promise.resolve({ data: byJob[args.p_job_id ?? ""] ?? null, error: null });
  });
}

beforeEach(() => { rpc.mockReset(); declutterOn.on = true; });

describe("DEC-534 the server tells only the job's two sides where it came from", () => {
  it("DEC-534 declutter_job_origin answers the poster and hired Helpr only; the order id to the buyer, item ids to the poster", () => {
    const body = newestFn("declutter_job_origin");
    expect(body).toMatch(/SECURITY DEFINER/);
    expect(body).toContain("WHERE j.id = p_job_id AND v_uid IS NOT NULL;");
    expect(body).toContain("IF NOT v_is_poster AND v_helper IS DISTINCT FROM v_uid THEN");
    expect(body).toContain("'order_id', CASE WHEN v_is_poster AND v_buyer IS NOT DISTINCT FROM v_uid THEN v_order END,");
    expect(body.match(/'id', CASE WHEN v_is_poster THEN i\.id END/g)?.length).toBe(2);
    expect(body).toContain("TO authenticated, service_role;");
    expect(body).not.toMatch(/TO[^;]*\banon\b/);
  });
});

describe("DEC-534 the job page and posted card say which Declutter things the job is for", () => {
  it("DEC-534 a haul-away job names its listings, each a link for the seller who posted it", async () => {
    answer({ [HJOB]: { kind: "haul_away", order_id: null, items: [{ id: ITEM, title: "Oak dresser" }, { id: null, title: "Box fan" }] } });
    const { container } = wrap(<DeclutterJobOrigin jobId={HJOB} />);
    await waitFor(() => expect(container.querySelector("[data-declutter-job-origin='haul_away']")).not.toBeNull());
    expect(container.textContent).toBe("Hauling away: Oak dresser, Box fan");
    expect(screen.getByRole("link", { name: "Oak dresser" }).getAttribute("href")).toBe(`/declutter/item/${ITEM}`);
    expect(screen.queryByRole("link", { name: "Box fan" })).toBeNull();
  });

  it("DEC-534 the buyer's setup job links the purchase; the Helpr's names it with no order link", async () => {
    answer({
      [SJOB]: { kind: "setup", order_id: ORDER, items: [{ id: ITEM, title: "Glass desk" }] },
      [HJOB]: { kind: "setup", order_id: null, items: [{ id: null, title: "Glass desk" }] },
    });
    const buyer = wrap(<DeclutterJobOrigin jobId={SJOB} />);
    await waitFor(() => expect(buyer.container.querySelector("[data-declutter-job-order]")).not.toBeNull());
    expect(buyer.container.textContent).toBe("From your Declutter purchase: Glass desk. See the order");
    expect(buyer.container.querySelector("[data-declutter-job-order]")!.getAttribute("href")).toBe(`/declutter?tab=buying&order=${ORDER}`);
    buyer.unmount();
    const helpr = wrap(<DeclutterJobOrigin jobId={HJOB} />);
    await waitFor(() => expect(helpr.container.querySelector("[data-declutter-job-origin='setup']")).not.toBeNull());
    expect(helpr.container.textContent).toBe("For a Declutter purchase: Glass desk");
    expect(helpr.container.querySelector("a")).toBeNull();
  });

  it("DEC-534 a job with no Declutter link, or one not shown to this viewer, draws nothing and asks nothing", async () => {
    answer({});
    const none = wrap(<DeclutterJobOrigin jobId={SJOB} />);
    await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    expect(none.container.innerHTML).toBe("");
    none.unmount();
    rpc.mockClear();
    const hidden = wrap(<DeclutterJobOrigin jobId={SJOB} show={false} />);
    expect(hidden.container.innerHTML).toBe("");
    expect(rpc).not.toHaveBeenCalled();
    hidden.unmount();
    declutterOn.on = false;
    const off = wrap(<DeclutterJobOrigin jobId={SJOB} />);
    expect(off.container.innerHTML).toBe("");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("DEC-534 the posted card's details carry the line, even on a job with no description or photos", async () => {
    answer({ [HJOB]: { kind: "haul_away", order_id: null, items: [{ id: ITEM, title: "Oak dresser" }] } });
    const bare = wrap(<PostedJobDetails jobId={HJOB} description={null} notes={null} photos={[]} />);
    await waitFor(() => expect(bare.container.querySelector("[data-declutter-job-origin]")).not.toBeNull());
    expect(bare.container.textContent).toBe("Hauling away: Oak dresser");
    bare.unmount();
    const full = wrap(<PostedJobDetails jobId={HJOB} description="Two pieces by the curb" notes={null} photos={[]} />);
    await waitFor(() => expect(full.container.querySelector("[data-declutter-job-origin]")).not.toBeNull());
    expect(full.container.textContent).toBe("Hauling away: Oak dresserTwo pieces by the curb");
  });

  it("DEC-534 the job page shows the line to the poster and the hired Helpr; PaymentSuccess opens the purchase", () => {
    const page = blankComments(readFileSync(join(ROOT, "src/pages/jobs/jobPage/JobPage.tsx"), "utf8"));
    expect(page).toContain("<DeclutterJobOrigin jobId={job.id} show={isPoster || isHired} />");
    const paid = blankComments(readFileSync(join(ROOT, "src/pages/post-job/PaymentSuccess.tsx"), "utf8"));
    expect(paid).toContain("const declutterOrderId = useDeclutterOrderIdForJob(resolvedJobId, isHeld);");
    expect(paid).toContain("navigate(declutterOrderId ? declutterOrderPath(declutterOrderId) : \"/declutter?tab=buying\")");
    expect(paid).toContain("{(!resolvedJobId || declutterOrderId) && (");
  });

  it("DEC-534 PaymentSuccess reads the buyer's order once the job reads paid; a Helpr-side answer has no order", async () => {
    answer({ [SJOB]: { kind: "setup", order_id: ORDER, items: [] }, [HJOB]: { kind: "setup", order_id: null, items: [] } });
    const waiting = renderHook(() => useDeclutterOrderIdForJob(SJOB, false));
    expect(waiting.result.current).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    const paid = renderHook(() => useDeclutterOrderIdForJob(SJOB, true));
    await waitFor(() => expect(paid.result.current).toBe(ORDER));
    const helpr = renderHook(() => useDeclutterOrderIdForJob(HJOB, true));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_job_origin", { p_job_id: HJOB }));
    expect(helpr.result.current).toBeNull();
  });

  it("DEC-534 the new words are in English and Spanish", () => {
    for (const k of ["jw.page.originHaul", "jw.page.originPurchase", "jw.page.originForPurchase", "jw.page.originSeeOrder", "jw.page.seeDeclutterOrder"] as const) {
      expect(enJobWorking[k]).toBeTruthy();
      expect((esJobWorking as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe("DEC-534 Book again never copies a haul-away job as a plain moving job", () => {
  const POSTER = "00000000-0000-4000-8000-000000000002";
  const HELPR = "00000000-0000-4000-8000-000000000003";
  const ctxFor = (jobId: string): PosterStepCtx => {
    const job = {
      id: jobId, title: "Haul away", customer_id: POSTER, helper_id: HELPR, is_group_job: false, helpers_needed: 1,
      status: "completed", payment_status: "released", proof_before_urls: [], proof_after_urls: [], date_needed: "2024-10-01",
    } as unknown as Job;
    return {
      job, userId: POSTER, helperNames: { [HELPR]: "Hallie" }, completedJobMeta: { [jobId]: { tipped: true, reviewed: true } },
      completingJobId: null, confirmingArrivalJobId: null, confirmingWorkingJobId: null, instantReleaseOn: false, navigate: vi.fn(),
      onBoost: vi.fn(), onEdit: vi.fn(), crewBooked: false, onCancel: vi.fn(), onComplete: vi.fn(), onNoShow: vi.fn(),
      onTip: vi.fn(), onReview: vi.fn(), onDispute: vi.fn(), onReport: vi.fn(), onViewDispute: vi.fn(), onConfirmArrival: vi.fn(),
      onConfirmWorking: vi.fn(), onActionComplete: vi.fn(), completionSheetOpen: false, setCompletionSheetOpen: vi.fn(),
      disputeActing: false, resolveConfirmOpen: false, setResolveConfirmOpen: vi.fn(), escalateConfirmOpen: false,
      setEscalateConfirmOpen: vi.fn(), escalateDispute: vi.fn(), resolveDisputeAndRelease: vi.fn(),
    };
  };

  it("DEC-534 a plain finished job offers 'Book Hallie again'; a haul-away job does not", async () => {
    answer({ [HJOB]: { kind: "haul_away", order_id: null, items: [{ id: ITEM, title: "Oak dresser" }] } });
    const again = () => screen.queryAllByRole("button", { name: /^(Book Hallie again|Post again)\b/ });
    const plain = wrap(<CompletedStep {...ctxFor(SJOB)} />);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_job_origin", { p_job_id: SJOB }));
    await openMore(plain.container);
    expect(again().map((b) => b.textContent)).toEqual(["Book Hallie again"]);
    plain.unmount();
    const haul = wrap(<CompletedStep {...ctxFor(HJOB)} />);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("declutter_job_origin", { p_job_id: HJOB }));
    await new Promise((r) => setTimeout(r, 0));
    await openMore(haul.container);
    expect(again()).toEqual([]);
  });
});
