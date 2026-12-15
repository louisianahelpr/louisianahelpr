/**
 * Fix queue 12-03, packet Q5-41 (Declutter: Helpr add-ons, manager mode and moving sale).
 * DEC-551  the Add a Helpr job text says "Tuesday, Oct 20", never "2026-10-20"
 * DEC-554  a Helpr's drafts are capped (100 per job, 30 an hour) and the seller can remove them all at once
 *          (SQL proof: src/test/pglite/q541ListingCapShareSales.pglite.mjs, 4 checks)
 * DEC-557  each manager share row names the item, the day and the sale's size (SQL proof: same file, 5 checks)
 * DEC-562  End access and Take back ask first
 * DEC-565  the manager overview loads with skeletons and shows deadlines in Louisiana time
 */
// @mutate src/lib/declutter/setupHelpr.ts | Pickup is on ${dayWords}${ | Pickup is on ${dateNeeded}${
// @mutate src/components/declutter/ManagerPanel.tsx | onClick={() => setEnding(true)} data-manager-end="" | onClick={() => end.mutate()} data-manager-end=""
// @mutate src/components/declutter/ManagerPanel.tsx | <Skeleton className="h-4 w-3/5" /> | <p className="h-4 w-3/5" />
// @mutate src/lib/declutter/managerMode.ts | minute: "2-digit", timeZone: "America/Chicago" }) | minute: "2-digit" })
// @mutate src/components/declutter/ManagerShares.tsx | const top = [what, shareDay(s)].filter(Boolean).join(" · "); | const top = "";
// @mutate src/components/declutter/ListedForYouCard.tsx | onConfirm={() => declineAll.mutate(rows.map((r) => r.item_id))} | onConfirm={() => undefined}
// @mutate supabase/migrations/20261211230500_q5_41_helpr_listing_cap_and_share_sales.sql | AND i.status IN ('draft', 'pending_seller_approval')) >= 100 | AND i.status IN ('draft', 'pending_seller_approval')) >= 1000
// @mutate supabase/migrations/20261211230500_q5_41_helpr_listing_cap_and_share_sales.sql | AND (s.seller_id = v_uid OR s.manager_id = v_uid) | AND true
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";

const st = vi.hoisted(() => ({ grants: [] as unknown[], shares: [] as unknown[], sales: [] as unknown[], ended: [] as string[] }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "none" }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: st.grants }),
  useOrderManagerShares: () => ({ data: st.shares }),
  useShareSales: () => ({ data: st.sales }),
  endManaging: async (id: string) => { st.ended.push(id); return "ended"; },
}));
import ManagerPanel from "@/components/declutter/ManagerPanel";
import { MyShares } from "@/components/declutter/ManagerShares";
import { buildSetupJobPrefill, plainPickupDay } from "@/lib/declutter/setupHelpr";
import { respondByWords, type ManagerGrant } from "@/lib/declutter/managerMode";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enListForSeller } from "@/lib/i18n/enListForSeller";
import { esListForSeller } from "@/lib/i18n/esListForSeller";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../../", p), "utf8"));
function grant(over: Partial<ManagerGrant>): ManagerGrant {
  return {
    id: "g1", role: "seller", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana",
    status: "active", share_type: "percent", share_pct: 20, share_cents: null,
    can_list: true, can_prices: false, can_offers: false, can_messages: true, can_pickups: false,
    created_at: "", responded_at: null, ended_at: null, ...over,
  };
}
const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>;
beforeEach(() => { st.grants = []; st.shares = []; st.sales = []; st.ended = []; });

describe("Q5-41", () => {
  it("DEC-551: the job text names the pickup day in words, in both jobs", () => {
    expect(plainPickupDay("2026-12-05")).toBe("Saturday, Dec 5");
    const info = { items: ["Desk"], pickup_at: "2026-10-20T20:00:00Z" };
    const setup = buildSetupJobPrefill(info, "setup", "2026-10-01");
    const move = buildSetupJobPrefill(info, "move", "2026-10-01");
    expect(setup.description).toContain("I pick it up on Tuesday, Oct 20, so");
    // DEC-520: the booked time follows the day.
    expect(move.description).toContain("Pickup is on Tuesday, Oct 20 at 3:00 PM.");
    expect(setup.description + move.description).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(setup.dateNeeded).toBe("2026-10-20"); // the date field keeps the machine day
  });

  it("DEC-562: End access and Take back ask first, with the consequence, and act only on the confirm", async () => {
    st.grants = [grant({})];
    const { unmount } = render(wrap(<ManagerPanel />));
    fireEvent.click(screen.getByRole("button", { name: "End access" }));
    expect(st.ended).toEqual([]);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("End Dana's access?")).toBeTruthy();
    expect(within(sheet).getByText(/can't list, answer offers or message buyers for you after this/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "End access" }));
    await waitFor(() => expect(st.ended).toEqual(["g1"]));
    unmount();
    st.ended = [];
    st.grants = [grant({ status: "offered" })];
    render(wrap(<ManagerPanel />));
    fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    expect(st.ended).toEqual([]);
    const s2 = await screen.findByRole("dialog");
    expect(within(s2).getByText("Take back your offer to Dana?")).toBeTruthy();
    fireEvent.click(within(s2).getByRole("button", { name: "Take back" }));
    await waitFor(() => expect(st.ended).toEqual(["g1"]));
  });

  it("DEC-557: a share row names the item, the day and the size of the sale", () => {
    st.shares = [{ order_id: "o1", seller_id: "k1", manager_id: "d1", share_type: "percent", share_pct: 20, share_cents: null,
      paid_cents: 800, payout_status: "succeeded", locked_at: "2026-12-05T18:00:00Z" }];
    st.sales = [{ order_id: "o1", items_cents: 4000, item_count: 3, first_title: "Oak dresser" }];
    render(wrap(<MyShares g={grant({ role: "manager" })} />));
    const row = document.querySelector("[data-manager-share='o1']") as HTMLElement;
    expect(row.textContent).toContain("Oak dresser and 2 more");
    expect(row.textContent).toContain("Dec 5");
    expect(row.textContent).toContain("$8");
    expect(row.textContent).toMatch(/of \$40(\.00)? sale/);
  });

  it("DEC-557: a share row still shows its payout line while the sale details are not here", () => {
    st.shares = [{ order_id: "o1", seller_id: "k1", manager_id: "d1", share_type: "percent", share_pct: 20, share_cents: null,
      paid_cents: null, payout_status: null, locked_at: null }];
    render(wrap(<MyShares g={grant({ role: "manager" })} />));
    expect(screen.getByText(/Sold · your share is paid once the sale is final/)).toBeTruthy();
  });

  it("DEC-565: the overview loads as skeleton rows and the offer deadline is in Louisiana time", () => {
    const s = src("src/components/declutter/ManagerPanel.tsx");
    expect(s).toContain('<Skeleton className="h-4 w-3/5" />');
    expect(s).not.toMatch(/>\{t\("dsl\.mgr\.loading"\)\}</);
    expect(s).toContain("respondByWords(");
    // 4 a.m. UTC on Dec 6 is 10 p.m. Saturday in Louisiana, whatever the device's zone.
    expect(respondByWords("2026-12-06T04:00:00Z", "en")).toMatch(/^Sat,? 10:00 PM$/);
  });

  it("DEC-554: Remove all is on the seller's card, behind a confirm, in English and Spanish", () => {
    const s = src("src/components/declutter/ListedForYouCard.tsx");
    expect(s).toContain("data-listed-decline-all");
    expect(s).toContain('testId="listed-decline-all" onConfirm={() => declineAll.mutate(rows.map((r) => r.item_id))}');
    for (const k of ["lfs.ap.declineAll", "lfs.ap.declineAllQ", "lfs.ap.declineAllBody", "lfs.ap.declineAllConfirm", "lfs.ap.removedAll"]) {
      expect(enListForSeller).toHaveProperty([k]);
      expect(esListForSeller).toHaveProperty([k]);
    }
  });

  it("DEC-554: the SQL caps a job at 100 waiting and a Helpr at 30 an hour", () => {
    const dir = resolve(__dirname, "../../../supabase/migrations");
    const f = readdirSync(dir).filter((n) => n.endsWith("_q5_41_helpr_listing_cap_and_share_sales.sql"));
    expect(f).toHaveLength(1);
    const sql = blankSqlComments(readFileSync(resolve(dir, f[0]), "utf8"));
    expect(sql).toMatch(/AND i\.status IN \('draft', 'pending_seller_approval'\)\) >= 100 THEN\s+RAISE EXCEPTION 'too_many_listings'/);
    expect(sql).toMatch(/interval '1 hour'\) >= 30 THEN\s+RAISE EXCEPTION 'listing_rate_limited'/);
  });

  it("DEC-557: the SQL answers only the seller or the manager on the share", () => {
    const dir = resolve(__dirname, "../../../supabase/migrations");
    const f = readdirSync(dir).find((n) => n.endsWith("_q5_41_helpr_listing_cap_and_share_sales.sql"))!;
    const sql = blankSqlComments(readFileSync(resolve(dir, f), "utf8"));
    expect(sql).toContain("(s.seller_id = v_uid OR s.manager_id = v_uid)");
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_manager_share_sales\(uuid\[\]\) FROM PUBLIC, anon/);
  });

  it("DEC-562 / DEC-557: the new Declutter strings exist in Spanish too", () => {
    for (const k of ["dsl.mgr.endTitle", "dsl.mgr.endBody", "dsl.mgr.takeBackTitle", "dsl.mgr.takeBackBody", "dsl.mgr.shareItemMore", "dsl.mgr.shareOfSale"]) {
      expect(enDeclSell).toHaveProperty([k]);
      expect(esDeclSell).toHaveProperty([k]);
    }
  });
});
