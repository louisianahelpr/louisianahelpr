/**
 * Fix queue 12-03, packet Q4-127 (Declutter: Helpr add-ons, manager mode and moving sale).
 *
 * DEC-278: the manager's share list printed "undefined" for held or hand-paid shares; every status has words now, and a
 *   failed payout that used its 12 tries says it stopped.
 * DEC-531: a manager can step down (Stop managing + a confirm sheet).
 * DEC-532: shares still owed to a manager whose grant ended show on a "Your shares from <seller>" card.
 * DEC-536: the seller's Managed by line follows the parts she turned on (confirmed, fixed earlier as FTU-1181).
 * DEC-525: approving a Helpr-written listing sets its handovers (NEW migration; PGlite proof
 *   src/test/pglite/q4127ApproveSetsHandovers.pglite.mjs, red with NEW_MIGRATION=skip).
 *
 * @mutate src/components/declutter/ManagerShares.tsx |   held_for_review: () => t("dsl.mgr.pay.held"), |   held_for_review: () => "",
 * @mutate src/components/declutter/ManagerShares.tsx | if (status === "failed" && (attempts ?? 0) >= PAYOUT_MAX_TRIES) | if (false)
 * @mutate src/components/declutter/ManagerPanel.tsx | data-manager-stop="" onClick={() => setStopping(true)} | data-manager-stop="" onClick={() => undefined}
 * @mutate src/components/declutter/ManagerShares.tsx | \|\| stillManaging.has(s.seller_id) | 
 * @mutate supabase/migrations/20261211200200_q4_127_helpr_listings_get_handovers_on_approval.sql |         PERFORM public.declutter_set_handovers(v_id, v_ways); |         NULL;
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ManagerGrant, OrderManagerShare } from "@/lib/declutter/managerMode";

const st = vi.hoisted(() => ({ grants: [] as unknown[], shares: [] as unknown[], ended: [] as string[] }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "none" }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: st.grants }),
  useOrderManagerShares: () => ({ data: st.shares }),
  useShareSales: () => ({ data: [] }),
  endManaging: async (id: string) => { st.ended.push(id); return "ended"; },
}));
import ManagerPanel, { managedByWords } from "@/components/declutter/ManagerPanel";
import { payoutWord } from "@/components/declutter/ManagerShares";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

function grant(over: Partial<ManagerGrant>): ManagerGrant {
  return {
    id: "g1", role: "manager", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana",
    status: "active", share_type: "percent", share_pct: 20, share_cents: null,
    can_list: true, can_prices: false, can_offers: false, can_messages: true, can_pickups: false,
    created_at: "", responded_at: null, ended_at: null, ...over,
  };
}
const share = (over: Partial<OrderManagerShare>): OrderManagerShare => ({
  order_id: "o1", seller_id: "k1", manager_id: "d1", share_type: "percent", share_pct: 20, share_cents: null,
  paid_cents: 500, payout_status: "succeeded", ...over,
});
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><ManagerPanel only="status" /></QueryClientProvider></MemoryRouter>);
}
beforeEach(() => { st.grants = []; st.shares = []; st.ended = []; });

describe("DEC-278 every payout status has words", () => {
  const all = ["pending", "succeeded", "failed", "nothing_due", "held_for_review", "settled_by_hand"] as const;
  it("DEC-278: no status reads undefined, and held / hand-paid say so", () => {
    for (const s of all) expect(payoutWord(s)).toMatch(/\w/);
    expect(payoutWord("held_for_review")).toBe("on hold");
    expect(payoutWord("settled_by_hand")).toBe("paid by Louisiana Helpr");
    expect(payoutWord("pending")).toBe("not sent yet");
  });
  it("DEC-278: a failed payout says it stopped after 12 tries, and keeps 'we'll try again' before that", () => {
    expect(payoutWord("failed", 3)).toBe("didn't go through; we'll try again");
    expect(payoutWord("failed", 12)).toMatch(/stopped trying/);
  });
  it("DEC-278: the share list prints each held and hand-paid row with its words", () => {
    st.grants = [grant({})];
    st.shares = [share({ order_id: "a", payout_status: "held_for_review" }), share({ order_id: "b", payout_status: "settled_by_hand" })];
    mount();
    fireEvent.click(screen.getByRole("tab", { name: "My share" }));
    const rows = document.querySelectorAll("[data-manager-share]");
    expect([...rows].map((r) => r.textContent)).toEqual(["$5 · on hold", "$5 · paid by Louisiana Helpr"]);
    expect(document.body.textContent).not.toContain("undefined");
  });
  it("DEC-278: Spanish words exist for every new key", () => {
    for (const k of ["dsl.mgr.pay.held", "dsl.mgr.pay.byHand", "dsl.mgr.pay.stopped", "dsl.mgr.stop", "dsl.mgr.stopTitle", "dsl.mgr.stopBody", "dsl.mgr.stopped", "dsl.mgr.owedTitle"] as const) {
      expect(enDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).toBeTruthy();
    }
  });
  it("DEC-278: the fetch can read the attempts column", () => {
    const src = readFileSync(resolve(__dirname, "../../lib/declutter/managerMode.ts"), "utf8");
    expect(src.length).toBeGreaterThan(10000);
    expect(src).toMatch(/order_id, amount_cents, status, attempts/);
    const mig = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261211200200_q4_127_helpr_listings_get_handovers_on_approval.sql"), "utf8");
    expect(mig).toMatch(/GRANT SELECT \(attempts\) ON TABLE public\.declutter_manager_payouts TO authenticated/);
  });
});

describe("DEC-531 a manager can stop managing", () => {
  it("DEC-531: Stop managing asks first, then ends the grant", async () => {
    st.grants = [grant({})];
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Stop managing" }));
    expect(st.ended).toEqual([]);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Stop managing Kaci's Declutter?")).toBeTruthy();
    expect(within(sheet).getByText("Shares on sales already paid still come to you.")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Stop managing" }));
    await waitFor(() => expect(st.ended).toEqual(["g1"]));
  });
});

describe("DEC-532 shares still owed show after the grant ends", () => {
  it("DEC-532: an ended grant with a not-yet-sent share gets a 'Your shares from Kaci' card; sent ones do not", () => {
    st.grants = [grant({ status: "ended" })];
    st.shares = [
      share({ order_id: "p", payout_status: "pending", locked_at: "2026-12-05T18:00:00Z" }),
      share({ order_id: "f", payout_status: "failed", payout_attempts: 2 }),
      share({ order_id: "s", payout_status: "succeeded" }),
    ];
    mount();
    const card = document.querySelector("[data-manager-owed]") as HTMLElement;
    expect(card).toBeTruthy();
    expect(within(card).getByText("Your shares from Kaci")).toBeTruthy();
    const rows = [...card.querySelectorAll("[data-manager-share]")].map((r) => r.textContent);
    expect(rows).toEqual(["Dec 5 · $5 · not sent yet", "$5 · didn't go through; we'll try again"]);
  });
  it("DEC-532: nothing owed (or a still-active grant) draws no card", () => {
    st.grants = [grant({ status: "ended" })];
    st.shares = [share({ payout_status: "succeeded" })];
    const { container, unmount } = mount();
    expect(container.querySelector("[data-manager-owed]")).toBeNull();
    unmount();
    st.grants = [grant({ status: "active" })];
    st.shares = [share({ payout_status: "pending" })];
    mount();
    expect(document.querySelector("[data-manager-owed]")).toBeNull();
  });
});

describe("DEC-536 the Managed by line follows the parts", () => {
  it("DEC-536: Offers + Messages say offers and answers go out without asking; Listing only does not", () => {
    const both = managedByWords({ manager_first_name: "Dana", can_offers: true, can_messages: true });
    expect(both).toContain("Dana can accept or decline offers for you.");
    expect(both).toContain("Dana can answer buyers' questions for you.");
    const only = managedByWords({ manager_first_name: "Dana", can_offers: false, can_messages: false });
    expect(only).not.toMatch(/offers|questions/);
  });
});

describe("DEC-525 a Helpr-written listing gets its handovers on approval", () => {
  it("DEC-525: the migration sets handovers from the saved defaults (else porch) before publishing", () => {
    const sql = readFileSync(resolve(__dirname, "../../../supabase/migrations/20261211200200_q4_127_helpr_listings_get_handovers_on_approval.sql"), "utf8");
    const set = sql.indexOf("PERFORM public.declutter_set_handovers(v_id, v_ways)");
    expect(set).toBeGreaterThan(0);
    expect(set).toBeLessThan(sql.indexOf("v_status := public.declutter_publish_item(v_id)"));
    expect(sql).toContain("declutter_seller_defaults");
    expect(sql).toContain("ARRAY['porch']");
  });
});
