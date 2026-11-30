/**
 * Audit 11-30 #35 (Medium, sell-in-375-1.png): the seller's last listing had no private row, so
 * declutter_seller_item_private answered item_not_found (PT404, migration 20261103044329) and fetchLastSetup threw:
 * Sell showed "Check your connection" and never opened. No private row now means "no saved pickup", and the rest of the
 * setup still comes over; any other error still throws (it is a real failure, shown with a retry).
 *
 * @mutate src/lib/declutter/lastSetup.ts |     if (/(^\|[^a-z_])item_not_found($\|[^a-z_])/.test(String((err as { message?: unknown } \| null)?.message ?? ""))) return null; |     void err;
 * @mutate src/lib/declutter/lastSetup.ts |   const priv = await lastPrivateRow(row.id); |   const priv = await fetchMyItemPrivate(row.id);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ privError: null as Error | null }));
const row = { id: "i1", area_label: "Mid-City", handovers: ["porch", "meetup"], drop_pct: null, price_cents: 2500 };
vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, neq: () => chain, order: () => chain, limit: () => chain, maybeSingle: async () => ({ data: row, error: null }) };
  return { supabase: { from: () => chain } };
});
vi.mock("@/lib/declutter/api", () => ({
  fetchMyItemPrivate: async () => {
    if (state.privError) throw state.privError;
    return { pickup_address: "1 Main St", pickup_lat: 30.2, pickup_lng: -92 };
  },
}));
import { fetchLastSetup } from "./lastSetup";

describe("audit 11-30 #35: a last listing with no private row still starts the Sell form", () => {
  beforeEach(() => { state.privError = null; });

  it("item_not_found from the private read: the setup comes over with no pickup", async () => {
    state.privError = new Error("item_not_found");
    const s = await fetchLastSetup("u1");
    expect(s).toEqual({ itemId: "i1", ways: ["porch", "meetup"], areaLabel: "Mid-City", pickup: null, dropPct: null });
  });

  it("a private row: its pickup comes over too", async () => {
    expect((await fetchLastSetup("u1"))?.pickup).toEqual({ address: "1 Main St", lat: 30.2, lng: -92 });
  });

  it("any other failure still throws", async () => {
    state.privError = new Error("Failed to fetch");
    await expect(fetchLastSetup("u1")).rejects.toThrow("Failed to fetch");
    state.privError = new Error("not_item_not_found_x");
    await expect(fetchLastSetup("u1")).rejects.toThrow();
  });
});
