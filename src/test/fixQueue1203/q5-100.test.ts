/**
 * Fix queue 1203, Q5-100 (Shops: the shop answers; Home "Needs you").
 *  - SHO-240: an order past its answer time is closing, so Home's Needs you (and the badge that counts it) leaves it out.
 *  - FTU-1753: while Mark it done is locked by the 30-minute floor, Needs you does not list it; Coming up says
 *    "Mark it done from <time>" instead. Any other reason the job needs the Helpr (a card payment problem, a back-out
 *    notice) keeps it under Needs you. The hook's clock: src/test/fixQueue1203/q5-100-clock.test.tsx.
 */
// @mutate src/pages/home/homeDashboard/needsYouTodos.ts | if ((job as { backout_notice?: unknown }).backout_notice \|\| cardPaymentProblem(job)) return null; | if (cardPaymentProblem(job)) return null;
// @mutate src/pages/home/homeDashboard/needsYouTodos.ts |   return DONE_STEP_LINES.has(helperStatusLine(a).id) ? end : null; |   return end;
import { describe, expect, it } from "vitest";
import { deriveNeedsYouTodos, doneLockedComingUp, nextTodoChangeAt, type NeedsYouInputs } from "@/pages/home/homeDashboard/needsYouTodos";
import type { Job, AppliedApp } from "@/components/job-card/activityConstants";
import type { ShopOrder } from "@/lib/shops/orders";

const NOW = Date.parse("2099-01-02T15:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const base = (over: Partial<NeedsYouInputs> = {}): NeedsYouInputs => ({
  postedJobs: [], pendingApplicantCounts: {}, appliedApps: [], shopOrders: [], backout: new Map(), ...over,
});
const order = (id: string, acceptBy: string): ShopOrder =>
  ({ id, status: "held", accept_by: acceptBy, total_cents: 2400, shop_order_lines: [{ title: "Pecan pralines" }] }) as unknown as ShopOrder;

describe("Q5-100", () => {
  it("SHO-240 a held order past its accept_by is not a Needs you to-do; one still open is", () => {
    const todos = deriveNeedsYouTodos(base({
      shopOrders: [order("late", iso(NOW - 60_000)), order("open", iso(NOW + 3_600_000))],
    }), NOW);
    expect(todos.map((t) => t.id)).toEqual(["s-open"]);
  });

  const job = (arrivedAgoMs: number, over: Record<string, unknown> = {}) => ({
    id: "j1", title: "Haul off an old couch", status: "in_progress", payment_status: "escrow", helper_id: "me",
    customer_id: "p", date_needed: "2099-01-02", start_time: null, created_at: "2098-12-01T00:00:00Z",
    updated_at: "2099-01-01T00:00:00Z", helper_confirmed_at: "2098-12-30T00:00:00Z",
    helper_on_the_way_at: iso(NOW - arrivedAgoMs - 600_000), helper_arrived_at: iso(NOW - arrivedAgoMs),
    poster_confirmed_arrival_at: iso(NOW - arrivedAgoMs), poster_confirmed_working_at: null,
    helper_completed_at: null, poster_completed_at: null, revision_requested_at: null, is_group_job: false,
    // The before photo is in, so the Helpr's one step left is Mark it done (helperStatusLine "working").
    proof_before_urls: ["before.jpg"], proof_after_urls: [], ...over,
  }) as unknown as Job;
  const app = (j: Job) => ({ id: "a1", job_id: j.id, helper_id: "me", status: "accepted", job: j, posterName: "Ana" }) as unknown as AppliedApp;

  it("FTU-1753 Mark it done inside the 30-minute floor is not listed; after the floor it is", () => {
    const locked = deriveNeedsYouTodos(base({ appliedApps: [app(job(2 * 60_000))] }), NOW);
    expect(locked.filter((t) => t.section === "jobs")).toEqual([]);
    const open = deriveNeedsYouTodos(base({ appliedApps: [app(job(31 * 60_000))] }), NOW);
    expect(open.filter((t) => t.section === "jobs").map((t) => t.id)).toEqual(["a-a1"]);
  });

  it("FTU-1753 a card payment problem on a working job inside the floor is still a Needs you to-do", () => {
    const todos = deriveNeedsYouTodos(base({ appliedApps: [app(job(2 * 60_000, { payment_status: "chargeback" }))] }), NOW);
    expect(todos.filter((t) => t.section === "jobs").map((t) => t.id)).toEqual(["a-a1"]);
    expect(doneLockedComingUp([app(job(2 * 60_000, { payment_status: "chargeback" }))], NOW)).toEqual([]);
  });

  it("FTU-1753 an open back-out notice on a working job inside the floor is still a Needs you to-do", () => {
    const backout = new Map([["j1", { job_id: "j1", backout_kind: "poster_cancelled" }]]) as unknown as NeedsYouInputs["backout"];
    const todos = deriveNeedsYouTodos(base({ appliedApps: [app(job(2 * 60_000))], backout }), NOW);
    expect(todos.filter((t) => t.section === "jobs").map((t) => t.id)).toEqual(["a-a1"]);
    expect(nextTodoChangeAt({ appliedApps: [app(job(2 * 60_000))], shopOrders: [], backout }, NOW)).toBeNull();
  });

  it("FTU-1753 an owed before photo inside the floor is still a Needs you to-do (the floor does not hold it)", () => {
    const todos = deriveNeedsYouTodos(base({ appliedApps: [app(job(2 * 60_000, { proof_before_urls: [] }))] }), NOW);
    expect(todos.filter((t) => t.section === "jobs").map((t) => t.id)).toEqual(["a-a1"]);
  });

  it("FTU-1753 Coming up says when Mark it done opens, and only while the floor holds it", () => {
    const rows = doneLockedComingUp([app(job(2 * 60_000))], NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "a-a1", section: "jobs", role: "working", at: NOW + 28 * 60_000, to: "/jobs/j1", time: null });
    const time = new Date(NOW + 28 * 60_000).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    expect(rows[0].title).toBe(`Mark it done from ${time} · Haul off an old couch`);
    expect(doneLockedComingUp([app(job(31 * 60_000))], NOW)).toEqual([]);
  });

  it("FTU-1753 / SHO-240 the list's next clock change is the soonest floor end or answer time", () => {
    expect(nextTodoChangeAt({ appliedApps: [app(job(2 * 60_000))], shopOrders: [order("o", iso(NOW + 3_600_000))], backout: new Map() }, NOW)).toBe(NOW + 28 * 60_000);
    expect(nextTodoChangeAt({ appliedApps: [app(job(31 * 60_000))], shopOrders: [order("o", iso(NOW + 600_000)), order("late", iso(NOW - 1))], backout: new Map() }, NOW)).toBe(NOW + 600_000);
    expect(nextTodoChangeAt({ appliedApps: [app(job(31 * 60_000))], shopOrders: [], backout: new Map() }, NOW)).toBeNull();
  });
});
