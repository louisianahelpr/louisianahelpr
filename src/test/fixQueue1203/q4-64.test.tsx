/**
 * Fix queue 1203 Q4-64 (Declutter: free items and donations). One test per finding, named with its id.
 * DEC-394, DEC-393, DEC-387, DEC-385 and DEC-384 were fixed and tested earlier (src/test/fixQueue1203/q4-33.test.tsx).
 *
 * Behaviour on real Postgres: src/test/pglite/declutterFreeAskBookableDays.pglite.mjs (3x replay, 2 mutants fail).
 *
 * @mutate src/components/declutter/FreeAskSheet.tsx |     : usual.data && bookable.isSuccess ? usual.data.filter((w) => !okDays \|\| okDays.includes(w.weekday)) : null; |     : usual.data ?? null;
 * @mutate supabase/migrations/20261211230000_q5_31_free_ask_times_and_haul_away_words.sql |           = ANY (public.declutter_free_ask_weekdays(p_item_id))) IS NOT TRUE THEN |           = ANY (ARRAY[0,1,2,3,4,5,6]::smallint[])) IS NOT TRUE THEN
 * @mutate supabase/migrations/20261211001000_q4_64_payout_notices_say_you_money.sql | THEN 'Set up payouts in You › Money to get your $%s. We send it as soon as you do.' | THEN 'Set up payouts in Settings to get your $%s. We send it as soon as you do.'
 * @mutate supabase/migrations/20261211001000_q4_64_payout_notices_say_you_money.sql | THEN '/profile?tab=earnings' ELSE '/declutter?tab=selling' END | THEN '/declutter?tab=selling' ELSE '/declutter?tab=selling' END
 *
 * @mutate supabase/migrations/20261212013600_ftud_m6_nudge_ignores_floor_at_price_rounds_stay_up.sql |         PERFORM public.declutter_notify_rollup(r.seller_id, 'info', 'Your listing came down', |         PERFORM public.declutter_notify(r.seller_id, 'info', 'Your listing came down',
 * @mutate supabase/migrations/20261211002000_q4_64_sweeps_send_one_summary_notice.sql |        AND n.read = false | AND true
 * DEC-347 behaviour on real Postgres: src/test/pglite/q464SweepsOneSummaryNotice.pglite.mjs (3 due in one run -> 1 row, as committed 2026-12-10).
 * DEC-286 behaviour on real Postgres: src/test/pglite/q464PayoutNoticesSayYouMoney.pglite.mjs (3x replay; SKIP mode red).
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

  it("DEC-286: payout notices and sale lines send a seller with no payout account to You › Money, never Settings", () => {
    const handover = blankSqlComments(newestFunction("declutter_complete_handover").body);
    const flat = handover.replace(/\s+/g, " ");
    expect(handover).not.toMatch(/payouts in Settings/);
    // Seller "Handover done", code and admin, and the manager's "You earned a share".
    expect(flat).toContain("THEN 'Set up payouts in You › Money to get your $%s. We send it as soon as you do.'");
    expect(flat).toContain("ELSE 'Set up payouts in You › Money to get your $%s. We send it once the sale is final");
    expect(flat).toContain("'Next: set up payouts in You › Money to get it. We send it as soon as you do and the sale is final.'");
    // The manager with no payout account is linked to You › Money, where the setup is.
    expect(flat).toContain(
      "CASE WHEN NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = v_ms.manager_id AND pr.stripe_account_id IS NOT NULL) THEN '/profile?tab=earnings' ELSE '/declutter?tab=selling' END, o.seller_id);");
    // The 3-day wait reminder names You › Money too (DEC-290), and no client sale line names Settings.
    expect(blankSqlComments(newestFunction("payout_payee_wait_seen").body)).not.toMatch(/Earnings tab/);
    for (const f of ["enDeclPayout", "esDeclPayout", "enDeclSell", "esDeclSell"]) {
      const dict = read(`src/lib/i18n/${f}.ts`);
      expect(dict, f).not.toMatch(/payouts in Settings|pagos en Ajustes/);
    }
    expect(read("src/lib/i18n/enDeclPayout.ts")).toContain('"dpo.onceSetup": "{gets} once you set up payouts."');
  });

  it("DEC-347: the listing-rounds, price-nudge and auto-free sweeps roll a run's notices into one summary per seller", () => {
    const flat = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");
    const rounds = flat("declutter_listing_rounds_sweep");
    // FTUD-133 (20261212013600): a renewal sends nothing, so "Back up for another 30 days" is gone.
    for (const title of ["'Your listing renews soon'", "'Your listing came down'"]) {
      expect(rounds, title).toMatch(new RegExp(`declutter_notify_rollup\\([a-z_.]+, 'info', (CASE WHEN v_left > 0 THEN )?${title}`));
    }
    expect(rounds).not.toMatch(/PERFORM public\.declutter_notify\(/);
    expect(rounds).not.toContain("Back up for another 30 days");
    const nudge = flat("declutter_price_nudge_sweep");
    expect(nudge).not.toMatch(/PERFORM public\.declutter_notify\(/);
    // A single nudge keeps its own manage=<id>&drop=1 link; the summary is matched by the nudge title.
    expect(nudge).toContain("'/declutter?tab=selling&manage=' || r.id::text || '&drop=1', 'Listings that haven''t sold',");
    expect(nudge).toContain("r.seller_id, '%hasn''t sold yet. Drop the price?');");
    const free = flat("declutter_auto_free_due");
    expect(free).toContain("PERFORM public.declutter_notify_rollup(it.seller_id, 'info', 'Your item is now free',");
    expect(free).toContain("'Your items are now free',");
    // The roll-up: this member's unread notice of this kind from the last 10 minutes becomes (or counts up) the summary.
    const roll = flat("declutter_notify_rollup");
    expect(roll).toContain("WHERE n.user_id = p_user AND n.read = false AND n.created_at > now() - interval '10 minutes'");
    expect(roll).toContain("THEN COALESCE(substring(v_prior_message FROM '^([0-9]+) ')::integer, 1) ELSE 1 END + 1;");
    expect(roll).toContain("SET title = p_many_title, message = format(p_many_message, v_n), link = '/declutter?tab=selling', created_at = now()");
    expect(roll).toContain("PERFORM public.declutter_notify(p_user, p_type, p_title, p_message, p_link, p_other);");
  });
});
