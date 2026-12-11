/**
 * Fix queue 12-03, packet Q5-31 (Declutter: free items and donations).
 * DEC-396 DEC-405 DEC-412 FTU-1332 (the Ask sheet), DEC-399 DEC-395 DEC-410 DEC-486 DEC-566 FTU-1214 FTU-1004 (the migration;
 * its SQL behaviour is proven in src/test/pglite/q531FreeAskTimes.pglite.mjs).
 *
 * @mutate src/components/declutter/FreeAskSheet.tsx | pickupDays(windows, now + MIN_LEAD_MS, now + 7 * 86_400_000) | pickupDays(windows, now, now + 7 * 86_400_000)
 * @mutate src/components/declutter/FreeAskSheet.tsx | dayWord(d.slots[0].iso) === "tomorrow" ? t("fask.tomorrow") : d.label | d.label
 * @mutate src/components/declutter/FreeAskSheet.tsx |     queryFn: () => fetchItemPickupWindows(item.id),\n    enabled: open, |     queryFn: () => fetchItemPickupWindows(item.id),\n    enabled: open && places.isSuccess && !hasPlaces,
 * @mutate src/lib/declutter/freePickupTime.ts | weekday: "short", month: "short", day: "numeric" | weekday: "short", month: "numeric", day: "numeric"
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const S = vi.hoisted(() => ({ asked: [] as string[], windowReads: 0, dayReads: 0, placeReads: 0, openGate: null as null | (() => void) }));

vi.mock("sonner", () => ({ toast: Object.assign(() => undefined, { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<object>()),
  fetchItemPickupPlaces: async () => {
    S.placeReads++;
    await new Promise<void>((res) => { S.openGate = res; });
    return [];
  },
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchItemPickupWindows: async () => {
    S.windowReads++;
    return [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "00:00", ends: "23:30" }));
  },
  fetchFreeAskWeekdays: async () => { S.dayReads++; return null; },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchWatching: async () => new Set<string>(),
  noteFreeNoTimes: async () => undefined,
  requestFreeAt: async (_id: string, iso: string) => { S.asked.push(iso); return "r9"; },
}));

import FreeAskSheet from "@/components/declutter/FreeAskSheet";
import { pickupTimeLabel } from "@/lib/declutter/freePickupTime";
import { enFreeAsk } from "@/lib/i18n/enFreeAsk";
import { esFreeAsk } from "@/lib/i18n/esFreeAsk";
import type { DeclutterItem } from "@/lib/declutter/api";

const ITEM = { id: "i1", seller_id: "s1", title: "Oak desk", status: "live", current_price_cents: 0, price_cents: 0, category: "furniture", condition_stars: 4, porch_ok: true, area_label: "New Iberia" } as unknown as DeclutterItem;
const NOW = new Date("2026-12-10T18:00:00Z"); // noon Central
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><FreeAskSheet item={ITEM} giverFirstName="Ann" open onClose={() => undefined} /></MemoryRouter></QueryClientProvider>);
}
const mig = () => readFileSync("supabase/migrations/20261211230000_q5_31_free_ask_times_and_haul_away_words.sql", "utf8");
/** One function's text from the new migration. */
function fnText(name: string): string {
  const s = mig();
  const i = s.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(i, name).toBeGreaterThan(-1);
  return s.slice(i, s.indexOf("REVOKE ALL ON FUNCTION", i));
}

beforeEach(() => {
  Object.assign(S, { asked: [], windowReads: 0, dayReads: 0, placeReads: 0, openGate: null });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => { vi.useRealTimers(); });

describe("Q5-31 Ask sheet", () => {
  it("DEC-412: the usual times and weekdays are read together with the places, not after them", async () => {
    show();
    await waitFor(() => expect(S.placeReads).toBe(1));
    await waitFor(() => { expect(S.windowReads).toBe(1); expect(S.dayReads).toBe(1); });
    S.openGate?.();
  });

  it("DEC-396 FTU-1332: no time under 2 hours away is offered; the next day's chip says Tomorrow", async () => {
    show();
    await waitFor(() => expect(S.openGate).not.toBeNull());
    S.openGate?.();
    const days = await screen.findByRole("group", { name: "Pickup day" });
    const chips = within(days).getAllByRole("button").map((b) => b.textContent);
    expect(chips[0]).toBe("Today");
    expect(chips[1]).toBe("Tomorrow");
    expect(chips[2]).toMatch(/^[A-Z][a-z]{2}, Dec \d+$/);
    const times = screen.getByRole("group", { name: /^Pickup time on / });
    const labels = within(times).getAllByRole("button").map((b) => b.textContent);
    // Noon Central: nothing before 2 PM (and the slot must start after now + 2 hours): the first time is 3 PM, never 12:30 to 2 PM.
    expect(labels[0]).toBe("3 PM");
    fireEvent.click(within(times).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: /^Ask for it · Today 3 PM$/ }));
    await waitFor(() => expect(S.asked.length).toBe(1));
    expect(new Date(S.asked[0]).getTime() - NOW.getTime()).toBeGreaterThanOrEqual(2 * 3_600_000);
  });

  it("FTU-1332: the place reads as a sentence, not a dangling dot; Spanish matches", async () => {
    show();
    await waitFor(() => expect(S.openGate).not.toBeNull());
    S.openGate?.();
    expect(await screen.findByText("From Ann's pickup times. Pickup is in New Iberia.")).toBeInTheDocument();
    expect(enFreeAsk["fask.tomorrow"]).toBe("Tomorrow");
    expect(esFreeAsk["fask.tomorrow"]).toBe("Mañana");
    expect(esFreeAsk["fask.fromName"]).not.toContain("·");
  });

  it("DEC-405: one pickup-time style: Today / Tomorrow / 'Sat, Dec 12, 10 AM', on the sheet and the item page", () => {
    const sat = new Date("2026-12-12T16:00:00Z").toISOString();
    expect(pickupTimeLabel(sat, (x) => `Today ${x}`, (x) => `Tomorrow ${x}`)).toBe("Sat, Dec 12, 10 AM");
    expect(pickupTimeLabel(new Date("2026-12-11T16:00:00Z").toISOString(), (x) => `Today ${x}`, (x) => `Tomorrow ${x}`)).toBe("Tomorrow 10 AM");
  });
});

describe("Q5-31 migration words", () => {
  it("DEC-396: declutter_request_free_at refuses a time under 2 hours out with a hint that says why", () => {
    const t = fnText("declutter_request_free_at");
    expect(t).toContain("IF p_pickup_at < now() + interval '2 hours' THEN");
    expect(t).toContain("Pick a time at least 2 hours from now, so the giver has time to pick.");
  });
  it("DEC-399: moving the time of an open ask tells the giver", () => {
    const t = fnText("declutter_request_free_at");
    expect(t).toContain("'Pickup time changed'");
    expect(t).toContain("moved their pickup for");
    expect(t).toContain("v_old IS DISTINCT FROM p_pickup_at");
  });
  it("DEC-395 DEC-410 DEC-405: the pick sets the order's pickup window, links the others to the free items, one time style", () => {
    const t = fnText("declutter_pick_free_request");
    expect(t).toContain("pickup_slot_start = v_req.pickup_at");
    expect(t).toContain("public.declutter_checkout_pickup_end(v_order, v_uid, v_handover, v_req.pickup_at)");
    expect(t).toContain("'/declutter?tab=free'");
    expect(t).toContain("went to someone else. Thanks for asking. Here are other free things near you.");
    expect(t).toContain("'Dy, Mon FMDD, FMHH12:MI AM'");
    expect(t).not.toContain("'Dy Mon FMDD at FMHH12:MI AM'");
  });
  it("DEC-486: a listing that is still up 'renews', it does not 'go back up'", () => {
    const t = fnText("declutter_listing_rounds_sweep").replace(/--[^\n]*/g, "");
    expect(t).toContain("THEN 'Your listing renews soon' ELSE");
    expect(t).toContain("it renews for another 30 days on its own (%s more %s after this). A lower price can help it sell.");
    expect(t).not.toMatch(/goes back up/);
    expect(fnText("declutter_notice_type")).toContain("'Your listing renews soon'");
  });
  it("DEC-566 FTU-1214 FTU-1004: haul-away and donation notices say the Selling tab, never 'My listings'", () => {
    for (const name of ["declutter_haul_away_job_refunded", "declutter_haul_away_sweep", "declutter_donation_job_completed"]) {
      const t = fnText(name).replace(/--[^\n]*/g, "");
      expect(t, name).not.toContain("My listings");
      expect(t, name).toContain("the Selling tab");
    }
  });
});
