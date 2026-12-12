/**
 * Manager mode phase 3 (owner 11-01): the seller's grant setup (member picker, parts, % or flat $, split preview),
 * the "Managed by" card (Change parts, End access), the manager's offer card (Accept / Decline), the Managing
 * switcher, and "Set up payouts to get your share".
 *
 * @mutate src/lib/declutter/managerMode.ts |   const manager = Math.min(raw, items); |   const manager = raw;
 * @mutate src/lib/declutter/managerMode.ts | Math.floor((items * Math.max(0, Math.min(100, share.value))) / 100) | Math.round((items * Math.max(0, Math.min(100, share.value))) / 100)
 * @mutate src/components/declutter/ManagerPanel.tsx |   const shareValue = type === "percent" ? Math.round(num) : Math.round(num * 100); |   const shareValue = Math.round(num);
 * @mutate src/components/declutter/ManagerPanel.tsx | disabled={!picked \|\| !anyPart \|\| !valueOk \|\| send.isPending} | disabled={!picked \|\| !valueOk \|\| send.isPending}
 * @mutate src/components/declutter/ManagerPanel.tsx | onClick={() => answer.mutate(true)}>{t("dsl.mgr.accept")} | onClick={() => answer.mutate(false)}>{t("dsl.mgr.accept")}
 * @mutate src/components/declutter/ManagerPanel.tsx |   if (payoutPrompt.kind !== "setup") return null;\n  if (block === "paused") return <PayoutSetupPausedNotice />; |   if (block === "paused") return <PayoutSetupPausedNotice />;
 * @mutate src/components/declutter/ManagerPanel.tsx |       {setup && !mineAsSeller && <GrantSetup startOpen={startOpen} onDone={onDone} />} |       {setup && <GrantSetup />}
 * @mutate src/components/declutter/DeclutterHomeView.tsx |       <ManagerPanelGate only="status" />\n |
 * @mutate src/lib/declutter/managerMode.ts |   if (s.paid_cents != null) return s.paid_cents;\n |
 * @mutate src/lib/declutter/managerMode.ts | (s.share_cents ?? 0) * Math.max(1, itemCount) | (s.share_cents ?? 0)
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | <ManagerSaleShareGate orderId={order.orderId} itemsCents={items} itemCount={order.lines.length} /> | null
 * @mutate src/components/declutter/ManagerPanel.tsx |         <MyShares g={g} />\n | <p />
 * @mutate src/components/declutter/ManagerPanelGate.tsx |   if (!on) return null;\n  return <Suspense | return <Suspense
 * @mutate src/components/declutter/ManagerActForSeller.tsx |   const offers = o.parts.offers ? | const offers = true ?
 * @mutate src/components/declutter/ManagerActForSeller.tsx | { offer_id: offer.id, action }) | { offer_id: offer.id, action: "accept" })
 * @mutate src/components/declutter/ManagerActForSeller.tsx | "submit_for_approval", { item_id: item.id } | "update_draft", { item_id: item.id }
 * @mutate src/components/declutter/ManagerPanel.tsx |           <ManagerActForSeller g={g} o={o} refresh={() => void ov.refetch()} />\n |
 * Walk 3 DS3-7 (12-01): "Ask someone" is an outlined sm button, never bolder than the empty card's "Sell an item".
 * @mutate src/components/declutter/ManagerPanel.tsx | <Button variant="outline" size="sm" className="rounded-full" data-manager-ask="" | <Button className="rounded-full" data-manager-ask=""
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ManagerGrant } from "@/lib/declutter/managerMode";

const st = vi.hoisted(() => ({
  grants: [] as unknown[],
  hits: [] as { user_id: string; full_name: string; avatar_url: string | null }[],
  offered: [] as unknown[],
  answered: [] as unknown[],
  parts: [] as unknown[],
  ended: [] as unknown[],
  prompt: "none" as "none" | "setup",
  shares: [] as unknown[],
  overview: null as unknown,
  managed: [] as unknown[],
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "shops" }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: st.prompt }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: st.grants }),
  useOrderManagerShares: () => ({ data: st.shares }),
  useShareSales: () => ({ data: [] }),
  searchMembers: async (q: string) => (q.trim().length >= 2 ? st.hits : []),
  offerToManage: async (...a: unknown[]) => { st.offered.push(a); return "g9"; },
  answerManageOffer: async (id: string, accept: boolean) => { st.answered.push([id, accept]); return accept ? "active" : "declined"; },
  setManagerParts: async (...a: unknown[]) => { st.parts.push(a); },
  endManaging: async (id: string) => { st.ended.push(id); return "ended"; },
  manageForSeller: async (...a: unknown[]) => { st.managed.push(a); return "ok"; },
  fetchManagedOverview: async () => st.overview ?? ({
    grant_id: "g1", seller_first_name: "Kaci", parts: {},
    items: [{ id: "i1", title: "Oak dresser", status: "live", price_cents: 4000, updated_at: "", photo_path: null }],
    offers: [], questions: [{ id: "q1", item_id: "i1", question: "Still there?", answer: null, answered_at: null, created_at: "" }], orders: [],
  }),
}));
import ManagerPanel from "./ManagerPanel";
import ManagerSaleShare from "./ManagerSaleShare";
import { splitOf, splitWords } from "@/lib/declutter/managerMode";

function grant(over: Partial<ManagerGrant>): ManagerGrant {
  return {
    id: "g1", role: "seller", seller_id: "k1", manager_id: "d1", seller_first_name: "Kaci", manager_first_name: "Dana",
    status: "active", share_type: "percent", share_pct: 20, share_cents: null,
    can_list: true, can_prices: false, can_offers: false, can_messages: true, can_pickups: false,
    created_at: "", responded_at: null, ended_at: null, ...over,
  };
}

function mount(only?: "status" | "setup") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><ManagerPanel only={only} /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  st.grants = [];
  st.hits = [{ user_id: "d1", full_name: "Dana Rivers", avatar_url: null }];
  st.offered = []; st.answered = []; st.parts = []; st.ended = [];
  st.prompt = "none";
  st.shares = [];
  st.overview = null; st.managed = [];
});

// FTU-0843: "Ask someone" is now the friend choice inside the one Get help selling sheet.
async function openFriend() {
  fireEvent.click(screen.getByRole("button", { name: "Get help selling" }));
  fireEvent.click(screen.getByTestId("get-help-friend"));
  await screen.findByText("Their share"); // the form is a lazy chunk
}

describe("the split preview matches the server's lock (20261101230509)", () => {
  it("percent rounds down; flat is capped at the item money", () => {
    expect(splitOf(4000, { type: "percent", value: 20 })).toEqual({ manager: 800, seller: 3200 });
    expect(splitOf(999, { type: "percent", value: 15 })).toEqual({ manager: 149, seller: 850 });
    expect(splitOf(300, { type: "flat", value: 500 })).toEqual({ manager: 300, seller: 0 });
    expect(splitWords(4000, 800, "Dana")).toBe("$40 sale · $8 to Dana · $32 to you");
  });
});

describe("the seller's grant setup", () => {
  it("search picks a member; parts, a flat $ share in cents, the preview; Send offer on the right", async () => {
    mount();
    await openFriend();
    expect(screen.getByText("Next: pick who helps you")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by name" }), { target: { value: "Da" } });
    fireEvent.click(await screen.findByRole("button", { name: "Dana R." }));
    expect(screen.getByText("$40 sale · $8 to Dana · $32 to you")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "$ per item" }));
    fireEvent.change(screen.getByLabelText("Dollars per item"), { target: { value: "5" } });
    expect(screen.getByText("$40 sale · $5 to Dana · $35 to you")).toBeTruthy();
    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons.indexOf("Send offer")).toBeGreaterThan(buttons.indexOf("Cancel"));
    fireEvent.click(screen.getByRole("button", { name: "Send offer" }));
    // DEC-524 (fix queue 12-03): one more look, with the photo, before the offer goes.
    expect(st.offered).toEqual([]);
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Send offer" }));
    await waitFor(() => expect(st.offered).toEqual([["d1", "flat", 500, { list: true, prices: false, offers: false, messages: true, pickups: false }]]));
  });

  it("no part on: Send offer stays off", async () => {
    mount();
    await openFriend();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by name" }), { target: { value: "Da" } });
    fireEvent.click(await screen.findByRole("button", { name: "Dana R." }));
    const boxes = screen.getAllByRole("checkbox");
    // FTU-1179 (fix queue 12-03): only the three parts with a manager screen are offered.
    expect(boxes.length).toBe(3);
    for (const b of boxes) if (b.getAttribute("aria-checked") === "true") fireEvent.click(b);
    expect((screen.getByRole("button", { name: "Send offer" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the seller's Managed by card", () => {
  it("shows the share and parts; Change parts saves; End access ends", async () => {
    st.grants = [grant({})];
    mount();
    expect(screen.getByText("Managed by Dana")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Get help selling" })).toBeNull();
    expect(screen.getByText(/20% of each sale · Send your drafts to you for an OK, Questions and messages/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Change what .+ handles$/ } /* FTU-1221: dsl.mgr.changeParts names the manager */));
    fireEvent.click(screen.getByLabelText("Offers"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(st.parts).toEqual([["g1", { list: true, prices: false, offers: true, messages: true, pickups: false }]]));
    fireEvent.click(screen.getByRole("button", { name: "End access" }));
    // DEC-562: one tap only asks.
    expect(st.ended).toEqual([]);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "End access" }));
    await waitFor(() => expect(st.ended).toEqual(["g1"]));
  });

  it("an offer out: waiting on Dana, Take back", () => {
    st.grants = [grant({ status: "offered" })];
    mount();
    expect(screen.getByText("Waiting on Dana to accept")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take back" })).toBeTruthy();
  });
});

describe("the manager's side", () => {
  it("the offer card: Accept accepts, Decline declines", async () => {
    st.grants = [grant({ role: "manager", status: "offered" })];
    mount();
    expect(screen.getByText("Kaci asked you to help sell")).toBeTruthy();
    expect(screen.getByText("Next: accept or decline")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(st.answered).toEqual([["g1", true]]));
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() => expect(st.answered).toEqual([["g1", true], ["g1", false]]));
  });

  it("Managing: switch to Kaci's to see her listings and the next step; payouts prompt only while not set up", async () => {
    st.grants = [grant({ role: "manager", status: "active" })];
    st.prompt = "setup";
    const { unmount } = mount();
    expect(screen.getByText("Next: set up payouts to get your share")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set up payouts" }).getAttribute("href")).toBe("/profile?tab=payment");
    fireEvent.click(screen.getByRole("tab", { name: "Kaci's" }));
    expect(await screen.findByText("Oak dresser")).toBeTruthy();
    expect(screen.getByText("Next: answer 1 question for Kaci")).toBeTruthy();
    unmount();
    st.prompt = "none";
    mount();
    expect(screen.queryByText("Next: set up payouts to get your share")).toBeNull();
  });

  it("Managing: the manager acts for the seller, only in the parts she turned on (declutter_manage)", async () => {
    st.grants = [grant({ role: "manager", status: "active" })];
    const overview = (parts: object) => ({
      grant_id: "g1", seller_first_name: "Kaci", parts,
      items: [{ id: "i1", title: "Oak dresser", status: "live", price_cents: 4000, updated_at: "", photo_path: null },
        { id: "i2", title: "Blue lamp", status: "draft", price_cents: 1500, updated_at: "", photo_path: null }],
      offers: [{ id: "f1", item_id: "i1", amount_cents: 3000, awaiting: "seller", respond_by: "2026-11-03T18:00:00Z", buyer_first_name: "Ben" },
        { id: "f2", item_id: "i1", amount_cents: 3500, awaiting: "buyer", respond_by: "2026-11-03T18:00:00Z", buyer_first_name: "Amy" }],
      questions: [{ id: "q1", item_id: "i1", question: "Still there?", answer: null, answered_at: null, created_at: "" }],
      orders: [],
    });
    st.overview = overview({ list: false, prices: false, offers: false, messages: false, pickups: false });
    const { unmount } = mount();
    fireEvent.click(screen.getByRole("tab", { name: "Kaci's" }));
    expect(await screen.findByText("Oak dresser")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send answer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Send to Kaci for OK" })).toBeNull();
    unmount();

    st.overview = overview({ list: true, prices: false, offers: true, messages: true, pickups: false });
    mount();
    fireEvent.click(screen.getByRole("tab", { name: "Kaci's" }));
    expect(await screen.findByText("Ben offered $30 for Oak dresser")).toBeTruthy();
    expect(screen.queryByText(/Amy offered/)).toBeNull();
    // FTU-1181: each answer is asked first in a sheet; nothing is sent until the sheet's own button.
    fireEvent.click(within(document.querySelector("[data-act-offer='f1']") as HTMLElement).getByRole("button", { name: "Say no" }));
    expect(st.managed).toEqual([]);
    fireEvent.click(within(await waitFor(() => { const el = document.querySelector("[data-confirm-sheet='manager-decline-offer']"); if (!el) throw new Error("no sheet"); return el as HTMLElement; })).getByRole("button", { name: "Say no" }));
    await waitFor(() => expect(st.managed).toEqual([["k1", "respond_offer", { offer_id: "f1", action: "decline" }]]));
    fireEvent.click(within(document.querySelector("[data-act-offer='f1']") as HTMLElement).getByRole("button", { name: "Accept" }));
    fireEvent.click(within(await waitFor(() => { const el = document.querySelector("[data-confirm-sheet='manager-accept-offer']"); if (!el) throw new Error("no sheet"); return el as HTMLElement; })).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(st.managed[1]).toEqual(["k1", "respond_offer", { offer_id: "f1", action: "accept" }]));
    fireEvent.change(screen.getByLabelText(/Still there\?/), { target: { value: "  Yes, until Sunday  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(st.managed[2]).toEqual(["k1", "answer_question", { question_id: "q1", answer: "Yes, until Sunday" }]));
    fireEvent.click(screen.getByRole("button", { name: "Send to Kaci for OK" }));
    await waitFor(() => expect(st.managed[3]).toEqual(["k1", "submit_for_approval", { item_id: "i2" }]));
  });

  it("Selling mounts it lazily, only while the declutter_manager switch is on", () => {
    const gate = readFileSync(resolve(__dirname, "ManagerPanelGate.tsx"), "utf8");
    expect(gate).toContain('const ManagerPanel = lazy(() => import("./ManagerPanel"));');
    expect(gate).toContain('const on = useFeature("declutter_manager");\n  if (!on) return null;');
    const home = readFileSync(resolve(__dirname, "DeclutterHomeView.tsx"), "utf8");
    expect(home).toContain('<ManagerPanelGate only="status" />');
    expect(home).toContain('<ManagerPanelGate only="setup" />');
  });
});

// Audit 11-10 F399: "Let a friend sell for you" sat at the top of Selling, above the to-dos. The live half (offers,
// Managing, Managed by) stays at the top; the ask moves under the to-dos and lists (the settings rows' slot).
// @mutate src/components/declutter/ManagerPanel.tsx |   const setup = only !== "status"; |   const setup = true;
// @mutate src/components/declutter/ManagerPanel.tsx |   const status = only !== "setup"; |   const status = true;
describe("F399: the panel's two places on Selling", () => {
  it("the top (status) half has no setup ask, and with nothing live it draws nothing", () => {
    const { container } = mount("status");
    expect(screen.queryByRole("button", { name: "Get help selling" })).toBeNull();
    expect(container.querySelector("[data-manager-panel]")).toBeNull();
  });
  it("the top half keeps what is live: an offer to answer and the seller's Managed by", () => {
    st.grants = [grant({}), grant({ id: "g2", role: "manager", status: "offered", seller_id: "k2" })];
    mount("status");
    expect(screen.getByText("Managed by Dana")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
  });
  it("the lower (setup) half is only the ask, and nothing once someone manages", () => {
    st.grants = [grant({ id: "g2", role: "manager", status: "offered", seller_id: "k2" })];
    mount("setup");
    const ask = screen.getByRole("button", { name: "Get help selling" });
    // Walk 3 DS3-7: outlined and 44px (sm), not the 56px filled default that outweighed "Sell an item" above it.
    expect(ask.className).toContain("h-11");
    expect(ask.className).not.toContain("h-14");
    expect(ask.className).toContain("border");
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });
  it("the setup half draws nothing for a seller who is already managed", () => {
    st.grants = [grant({})];
    const { container } = mount("setup");
    expect(container.querySelector("[data-manager-panel]")).toBeNull();
  });
  // FTU-0844 (fix queue 1203 Q4-47): the ask moved to SellingDash's promos slot, drawn in the Tools group after the
  // lists and only once the seller has a listing.
  it("on Selling, the ask comes after the to-dos: inside the promos slot SellingDash draws last", () => {
    const home = readFileSync(resolve(__dirname, "DeclutterHomeView.tsx"), "utf8");
    const slot = home.indexOf("promos={<>");
    expect(slot).toBeGreaterThan(-1);
    expect(home.indexOf('<ManagerPanelGate only="setup" />')).toBeGreaterThan(slot);
    expect(home.indexOf('<ManagerPanelGate only="status" />')).toBeLessThan(home.indexOf("<SellingDash"));
  });
});

describe("shares on the order and payout screens", () => {
  const share = (over: object) => ({ order_id: "o1", seller_id: "k1", manager_id: "d1", share_type: "percent", share_pct: 20, share_cents: null, paid_cents: null, payout_status: null, ...over });
  function mountShare(itemsCents: number, itemCount: number) {
    const qc = new QueryClient();
    return render(<QueryClientProvider client={qc}><ManagerSaleShare orderId="o1" itemsCents={itemsCents} itemCount={itemCount} /></QueryClientProvider>);
  }

  it("the seller's sold order: \"$40 sale · $8 to Dana · $32 to you\" from the locked terms", () => {
    st.grants = [grant({ status: "ended" })];
    st.shares = [share({})];
    mountShare(4000, 1);
    expect(screen.getByText("$40 sale · $8 to Dana · $32 to you")).toBeTruthy();
  });

  it("a flat share counts each item; the paid-out share wins once it exists", () => {
    st.grants = [grant({})];
    st.shares = [share({ share_type: "flat", share_pct: null, share_cents: 500 })];
    const { unmount } = mountShare(4000, 2);
    expect(screen.getByText("$40 sale · $10 to Dana · $30 to you")).toBeTruthy();
    unmount();
    st.shares = [share({ paid_cents: 600, payout_status: "succeeded" })];
    mountShare(4000, 1);
    expect(screen.getByText("$40 sale · $6 to Dana · $34 to you")).toBeTruthy();
  });

  it("no share on the sale: nothing shows", () => {
    const { container } = mountShare(4000, 1);
    expect(container.querySelector("[data-manager-sale-share]")).toBeNull();
  });

  it("the manager's shares: sent, or paid once the sale is final", () => {
    st.grants = [grant({ role: "manager", status: "active" })];
    st.shares = [share({ paid_cents: 800, payout_status: "succeeded" }), share({ order_id: "o2" }), share({ order_id: "o3", seller_id: "x9" })];
    mount();
    const rows = document.querySelectorAll("[data-manager-share]");
    expect(rows.length).toBe(2);
    expect(screen.getByText(/^\$8(\.00)? · sent$/)).toBeTruthy();
    expect(screen.getByText("Sold · your share is paid once the sale is final")).toBeTruthy();
  });

  it("the seller's order card mounts the split line lazily, only while the switch is on", () => {
    const gate = readFileSync(resolve(__dirname, "ManagerSaleShareGate.tsx"), "utf8");
    expect(gate).toContain('const ManagerSaleShare = lazy(() => import("./ManagerSaleShare"));');
    expect(gate).toContain('const on = useFeature("declutter_manager");\n  if (!on) return null;');
    const views = readFileSync(resolve(__dirname, "DeclutterHandoverViews.tsx"), "utf8");
    expect(views).toContain("<ManagerSaleShareGate orderId={order.orderId} itemsCents={items} itemCount={order.lines.length} />");
  });
});
