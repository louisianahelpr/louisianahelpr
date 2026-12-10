/**
 * Fix queue 1203 Q4-64 (Declutter: free items and donations). One test per finding, named with its id.
 * DEC-394, DEC-393, DEC-387, DEC-385 and DEC-384 were fixed and tested earlier (src/test/fixQueue1203/q4-33.test.tsx).
 *
 * Behaviour on real Postgres: src/test/pglite/declutterFreeAskBookableDays.pglite.mjs (3x replay, 2 mutants fail).
 *
 * @mutate src/components/declutter/FreeAskSheet.tsx |     : usual.data && bookable.isSuccess ? usual.data.filter((w) => !okDays \|\| okDays.includes(w.weekday)) : null; |     : usual.data ?? null;
 * @mutate supabase/migrations/20261209211500_declutter_free_ask_days_and_payout_words.sql |           = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN |           = ANY (ARRAY[0,1,2,3,4,5,6]::smallint[])) IS NOT TRUE THEN
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  // The giver has no places, usual times every day 9 AM to 5 PM, and (DEC-386) books porch pickups on Saturday only.
  okDays: [6] as number[] | null,
}));

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u2" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchItemPickupPlaces: async () => [] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchItemPickupWindows: async () => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "09:00", ends: "17:00" })),
  fetchFreeAskWeekdays: async () => h.okDays,
}));
vi.mock("@/lib/declutter/api", () => ({
  requestFreeAt: async () => "r1",
  noteFreeNoTimes: async () => undefined,
  fetchWatching: async () => new Set<string>(),
  setWatch: async () => "ok",
}));

import FreeAskSheet from "@/components/declutter/FreeAskSheet";
import type { DeclutterItem } from "@/lib/declutter/api";
import { newestFunction } from "../helpers/parityReaders";
import { blankSqlComments } from "../helpers/blankNonCode";

const ITEM = { id: "it1", title: "Box fan", area_label: "Mid-City" } as unknown as DeclutterItem;
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function wrap(children: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{children}</MemoryRouter></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.useRealTimers(); h.okDays = [6]; });

const dayChips = () => [...document.querySelectorAll('[role="group"]')][0]?.querySelectorAll("button") ?? [];

describe("Q4-64: free items", () => {
  it("DEC-386: a giver with no places and Saturday porch days is only asked for Saturday times", async () => {
    // Wednesday 12/9/2026, 9 AM Central: the next week has a Saturday (12/12) and six other days with usual times.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T15:00:00Z"));
    wrap(<FreeAskSheet item={ITEM} giverFirstName="Ann" open onClose={() => {}} />);
    await waitFor(() => expect(dayChips().length).toBeGreaterThan(0));
    const labels = [...dayChips()].map((b) => b.textContent ?? "");
    expect(labels).toEqual(["Sat, Dec 12"]);
  });

  it("DEC-386 (control): an older server (no day list) keeps every day of the giver's usual times", async () => {
    h.okDays = null;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T15:00:00Z"));
    wrap(<FreeAskSheet item={ITEM} giverFirstName="Ann" open onClose={() => {}} />);
    await waitFor(() => expect(dayChips().length).toBeGreaterThan(1));
    expect(dayChips().length).toBeGreaterThanOrEqual(7);
  });

  it("DEC-386: with no bookable day, the sheet says there are no times (never a time the pick would drop)", async () => {
    h.okDays = [];
    wrap(<FreeAskSheet item={ITEM} giverFirstName="Ann" open onClose={() => {}} />);
    await waitFor(() => expect(document.querySelector("[data-free-ask-no-times]")).not.toBeNull());
    expect(screen.queryByRole("button", { name: /^Ask for / })).toBeNull();
  });

  it("DEC-386: the newest declutter_request_free_at refuses a day outside declutter_free_ask_weekdays, which follows the pick's rule", () => {
    const ask = blankSqlComments(newestFunction("declutter_request_free_at").body);
    expect(ask.replace(/\s+/g, " ")).toContain(
      "IF (extract(dow FROM p_pickup_at AT TIME ZONE 'America/Chicago')::smallint = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN RAISE EXCEPTION 'pickup_time_unavailable'");
    const days = blankSqlComments(newestFunction("declutter_free_ask_weekdays").body).replace(/\s+/g, " ");
    // The pick's CASE (declutter_pick_free_request): porch on a porch day (or any day with places), else pickup at home.
    expect(days).toContain("AND (v_has_places OR COALESCE(public.declutter_is_porch_day(v_item.seller_id, g.d::smallint), false)))");
    expect(days).toContain("OR v_item.handovers IS NULL OR 'pickup_home' = ANY (v_item.handovers)");
    const pick = blankSqlComments(newestFunction("declutter_pick_free_request").body).replace(/\s+/g, " ");
    expect(pick).toContain("AND (v_has_places OR COALESCE(public.declutter_is_porch_day(v_uid, extract(dow FROM v_local)::smallint), false))");
    expect(read("src/lib/declutter/handover.ts")).toContain('supabase.rpc("declutter_free_ask_weekdays", { p_item_id: itemId })');
  });
});
