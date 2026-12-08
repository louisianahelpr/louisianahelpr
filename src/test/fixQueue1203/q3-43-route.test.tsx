/**
 * Fix queue 12-03 Q3-43, FTU-1264 (High): while a delivery goes back to the seller, "Your route", its map and Open in
 * Maps sent the Helpr to the buyer's door. helpr_my_route (20261207235500) now gives a 'return' stop at the seller's
 * address while returning and no stop while waiting; the SQL is proven in src/test/pglite/helprRouteReturnStop.pglite.mjs.
 * This pins the newest definition and what the screen does with a return stop.
 *
 * @mutate src/components/declutter/DeliveryRoute.tsx | stop.kind === "return" ? t("ddv.route.returnHead") : t("ddw.map.dropOff") | t("ddw.map.dropOff")
 * @mutate src/components/declutter/StopActions.tsx |   if (stop.kind === "return") return <HelprCantFinish taskId={stop.task_id} userId={userId} />; |   if (false) return null;
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RouteStop } from "@/lib/helprTasks/api";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const state = { route: null as unknown };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.5, lng: -91.15 }) }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
vi.mock("@/lib/declutter/api", () => ({ photoPublicUrl: (p: string) => `https://unit-test.invalid/${p}`, photoCardUrl: (p: string) => `https://unit-test.invalid/${p}`, CARD_PHOTO_PX: 480 }));
vi.mock("@/lib/helprTasks/api", () => ({
  fetchMyDeliveryStrikes: async () => 0,
  fetchMyRoute: async () => state.route,
  fetchRouteSuggestions: async () => ({ suggestions: [], reason: "none_near" }),
  // The task view never answers here: the return stop must not fall back to the drop-off photo while it loads.
  fetchTaskView: () => new Promise(() => {}),
  markPickedUp: vi.fn(), markDelivered: vi.fn(), reportPickupNoShow: vi.fn(), reportCantFinish: vi.fn(),
  uploadTaskPhoto: vi.fn(),
}));

import { DeliveryRoute } from "@/components/declutter/DeliveryRoute";

const MIG = "supabase/migrations/";
/** The newest helpr_my_route body (any dollar-quote tag), comments blanked. */
function newestMyRoute(): { file: string; body: string } {
  const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
  for (let i = files.length - 1; i >= 0; i--) {
    const src = blankSqlComments(readFileSync(MIG + files[i], "utf8"));
    const start = src.lastIndexOf("CREATE OR REPLACE FUNCTION public.helpr_my_route(");
    if (start < 0) continue;
    const tag = /AS\s+(\$[A-Za-z_]*\$)/.exec(src.slice(start))![1];
    const open = src.indexOf(tag, start);
    return { file: files[i], body: src.slice(open, src.indexOf(tag, open + tag.length)) };
  }
  throw new Error("no helpr_my_route");
}

const stop = (over: Partial<RouteStop>): RouteStop => ({
  seq: 1, task_id: "t1", kind: "pickup", status: "accepted", title: "Oak dresser", size: "small", area: "Mid City",
  address: "1 Seller St, Baton Rouge", lat: 30.45, lng: -91.15, place: "seller", items: [], slot_start: null,
  slot_end: null, arrive_at: "2026-12-08T19:00:00Z", late: false, leg_miles: 2.4, address_shows_at: null, ...over,
});

describe("FTU-1264: a delivery going back to the seller", () => {
  it("FTU-1264: the newest helpr_my_route gives a 'return' stop at the pickup while returning, none while waiting", () => {
    const { file, body } = newestMyRoute();
    expect(file >= "20261207235500").toBe(true);
    expect(body).toMatch(/t\.status = 'picked_up' AND t\.stuck_stage IS NOT NULL AND t\.stuck_stage <> 'retrying'/);
    expect(body).toMatch(/IF t\.stuck_stage = 'returning' THEN[\s\S]*?'kind', 'return',\s*'lat', t\.pickup_lat, 'lng', t\.pickup_lng/);
    expect(body).toMatch(/'address', CASE WHEN p->>'kind' IN \('pickup', 'return'\) THEN t\.pickup_address/);
    // Inventory floor: the whole function was read, not a fragment.
    expect(body.length).toBeGreaterThan(2000);
  });

  it("FTU-1264: the return stop reads Take back at the seller's door, the map link goes to the seller, and no drop-off photo shows", async () => {
    state.route = {
      miles: 3, drive_minutes: 12, finish_at: null,
      stops: [stop({ kind: "return", status: "picked_up", task_id: "t7", title: "Blue lamp", address: "12 Seller St, Baton Rouge" })],
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><DeliveryRoute userId="u1" where={null} /></QueryClientProvider>);
    const list = await screen.findByRole("list", { name: "Stops in order" });
    const card = within(list).getAllByRole("listitem").filter((li) => li.parentElement === list)[0];
    expect(card).toHaveTextContent("Take back");
    expect(card).toHaveTextContent("Back to the seller's door");
    expect(card).toHaveTextContent("12 Seller St, Baton Rouge");
    expect(card).not.toHaveTextContent("Drop off");
    expect(card).not.toHaveTextContent("Leave it at the buyer's door");
    expect(within(card).queryByRole("button", { name: /Left at the door/ })).toBeNull();
    const link = screen.getByRole("link", { name: /Open in Maps/ });
    expect(link.getAttribute("href")).toContain(encodeURIComponent("12 Seller St, Baton Rouge"));
  });
});
