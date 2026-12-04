/**
 * Fix queue 1203, Q5-100 (Shops: the shop answers; Home "Needs you").
 *  - SHO-240: an order past its answer time is closing, so Home's Needs you (and the badge that counts it) leaves it out.
 *  - FTU-1753: while Mark it done is locked by the 30-minute floor, Needs you does not list it.
 */
import { describe, expect, it } from "vitest";
import { deriveNeedsYouTodos, type NeedsYouInputs } from "@/pages/home/homeDashboard/needsYouTodos";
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

  it("FTU-1753 Mark it done inside the 30-minute floor is not listed; after the floor it is", () => {
    const job = (arrivedAgoMs: number) => ({
      id: "j1", title: "Haul off an old couch", status: "in_progress", payment_status: "escrow", helper_id: "me",
      customer_id: "p", date_needed: "2099-01-02", start_time: null, created_at: "2098-12-01T00:00:00Z",
      updated_at: "2099-01-01T00:00:00Z", helper_confirmed_at: "2098-12-30T00:00:00Z",
      helper_on_the_way_at: iso(NOW - arrivedAgoMs - 600_000), helper_arrived_at: iso(NOW - arrivedAgoMs),
      poster_confirmed_arrival_at: iso(NOW - arrivedAgoMs), poster_confirmed_working_at: null,
      helper_completed_at: null, poster_completed_at: null, revision_requested_at: null, is_group_job: false,
    }) as unknown as Job;
    const app = (j: Job) => ({ id: "a1", job_id: j.id, helper_id: "me", status: "accepted", job: j, posterName: "Ana" }) as unknown as AppliedApp;
    const locked = deriveNeedsYouTodos(base({ appliedApps: [app(job(2 * 60_000))] }), NOW);
    expect(locked.filter((t) => t.section === "jobs")).toEqual([]);
    const open = deriveNeedsYouTodos(base({ appliedApps: [app(job(31 * 60_000))] }), NOW);
    expect(open.filter((t) => t.section === "jobs").map((t) => t.id)).toEqual(["a-a1"]);
  });
});
