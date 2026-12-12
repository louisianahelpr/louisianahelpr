/**
 * Fix queue 1203 Q4-56, FTU-0849 ("Many seller screens are English-only for Spanish readers"): the manager cards
 * (ManagerPanel, ManagerActForSeller, the sale's split) and Declutter settings' Meetup times read in Spanish for a
 * Spanish member, and keep their exact English for everyone else. spanishScreensUseDictionary lists the files, so a new
 * English line added to them later fails there too.
 *
 * @mutate src/components/declutter/ManagerPanel.tsx | aria-hidden>{t("dsl.mgr.memberName")}</p> | aria-hidden>Member's name</p>
 * @mutate src/components/declutter/ManagerPanel.tsx | onClick={() => setHelpOpen(true)}>{t("sf.hl.title")}</Button> | onClick={() => setHelpOpen(true)}>Get help selling</Button>
 * @mutate src/components/declutter/ManagerPanel.tsx | {offered ? t("dsl.mgr.askedToHelp", { name }) : t("dsl.mgr.managedBy", { name })} | {offered ? `Asked ${name} to help` : `Managed by ${name}`}
 * @mutate src/components/declutter/ManagerPanel.tsx | {t("dsl.mgr.youGet", { share: shareLine(g), seller: g.seller_first_name })} | You get {shareLine(g)}. {g.seller_first_name} approves each listing before it posts.
 * @mutate src/components/declutter/ManagerActForSeller.tsx | disabled={!text.trim() \|\| send.isPending}>{t("dsl.mgr.sendAnswer")}</Button> | disabled={!text.trim() \|\| send.isPending}>Send answer</Button>
 * @mutate src/components/declutter/ManagerActForSeller.tsx | font-semibold">{t("dsl.mgr.offersHead")}</h3> | font-semibold">Offers</h3>
 * @mutate src/components/declutter/MeetupTimesCard.tsx | aria-label={t("dsl.mt.title")} | aria-label="Police spot meetup times"
 * @mutate src/components/declutter/MeetupTimesCard.tsx | text-muted-foreground">{t("dsl.mt.help")}</p> | text-muted-foreground">When you can meet a buyer at a police safe exchange spot.</p>
 * @mutate src/components/declutter/managerWords.ts |   return t("dsl.mgr.split", { sale: d(itemsCents), manager: d(managerCents), name: managerName, rest: d(itemsCents - managerCents) }); |   return `${d(itemsCents)} sale · ${d(managerCents)} to ${managerName} · ${d(itemsCents - managerCents)} to you`;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const st = vi.hoisted(() => ({
  grants: [] as unknown[],
  shares: [] as unknown[],
}));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k !== "shops" }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => [] })); // the meetup panel reads the seller's own porch places
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "setup" }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: st.grants }),
  useOrderManagerShares: () => ({ data: st.shares }),
  useShareSales: () => ({ data: [] }),
  searchMembers: async () => [],
  fetchManagedOverview: async () => ({
    grant_id: "g2", seller_first_name: "Kaci",
    parts: { list: true, prices: false, offers: true, messages: true, pickups: false },
    items: [
      { id: "i1", title: "Mesa de roble", status: "live", price_cents: 4000, updated_at: "", photo_path: null },
      { id: "i2", title: "Silla", status: "draft", price_cents: 0, updated_at: "", photo_path: null },
    ],
    offers: [{ id: "o1", item_id: "i1", amount_cents: 3000, awaiting: "seller", respond_by: "2026-12-12T18:00:00Z", buyer_first_name: "Luis" }],
    questions: [{ id: "q1", item_id: "i1", question: "¿Todavía está?", answer: null, answered_at: null, created_at: "" }],
    orders: [],
  }),
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyPickupWindows: vi.fn(async () => [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }]),
  setPickupWindows: vi.fn(),
}));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/sellerDefaults")>()),
  fetchSellerDefaults: vi.fn(async () => ({ handovers: ["meetup"] })),
}));

import ManagerPanel from "@/components/declutter/ManagerPanel";
import ManagerSaleShare from "@/components/declutter/ManagerSaleShare";
import { MeetupTimesCard } from "@/components/declutter/MeetupTimesCard";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import type { ManagerGrant } from "@/lib/declutter/managerMode";

const grant = (over: Partial<ManagerGrant>): ManagerGrant => ({
  id: "g1", role: "manager", seller_id: "s1", manager_id: "m1", seller_first_name: "Kaci", manager_first_name: "Dana",
  status: "offered", share_type: "percent", share_pct: 20, share_cents: null,
  can_list: true, can_prices: false, can_offers: true, can_messages: true, can_pickups: false,
  created_at: "", responded_at: null, ended_at: null, ...over,
});

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
async function spanish() {
  setLang("es");
  await ensureLangLoaded();
}
const es = (k: keyof typeof esDeclSell, vars: Record<string, string | number> = {}) =>
  esDeclSell[k].replace(/\{(\w+)\}/g, (m, v: string) => (v in vars ? String(vars[v]) : m));

afterEach(() => {
  cleanup();
  __resetLangForTests();
  st.grants = [];
  st.shares = [];
});

describe("Q4-56 FTU-0849: the manager cards and Meetup times read in Spanish", () => {
  it("FTU-0849: the ask-a-friend card and its form have no English line for a Spanish member", async () => {
    await spanish();
    wrap(<ManagerPanel />);
    // FTU-0843: the card is the one Get help selling button; the friend choice opens the form (in a sheet).
    fireEvent.click(screen.getByRole("button", { name: es("dsl.mgr.askSomeone") }));
    fireEvent.click(screen.getByTestId("get-help-friend"));
    expect(await screen.findByRole("heading", { name: es("dsl.mgr.title") })).toBeTruthy();
    const container = document.body;
    for (const k of ["dsl.mgr.whatHandle", "dsl.mgr.memberName", "dsl.mgr.theirShare", "dsl.mgr.pctOption", "dsl.mgr.flatOption", "dsl.mgr.cancel", "dsl.mgr.stepPick"] as const) {
      expect(container.textContent?.toLowerCase(), k).toContain(es(k).toLowerCase());
    }
    expect(screen.getByPlaceholderText(es("dsl.mgr.searchByName"))).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: es("dsl.mgr.shareType") })).toBeTruthy();
    expect(container.textContent).toContain("Venta de $40 · $8 para esa persona · $32 para usted");
    for (const w of ["Let a friend sell for you", "Ask someone", "Get help selling", "Hire a local Helpr", "Ask a friend", "What they handle", "Member's name", "Their share", "% of each sale", "$ per item", "Send offer", "Pick who helps you", " sale · ", "to you"]) {
      expect(container.textContent, w).not.toContain(w);
    }
  });

  it("FTU-0849: the manager's offer card, Managing and acting for the seller have no English line", async () => {
    st.grants = [grant({ id: "g1", status: "offered" }), grant({ id: "g2", status: "active", seller_id: "s2" })];
    st.shares = [{ order_id: "o9", seller_id: "s2", manager_id: "m1", share_type: "percent", share_pct: 20, share_cents: null, paid_cents: 800, payout_status: "pending" }];
    await spanish();
    const { container } = wrap(<ManagerPanel />);
    expect(screen.getByRole("heading", { name: es("dsl.mgr.askedYou", { seller: "Kaci" }) })).toBeTruthy();
    expect(container.textContent).toContain(es("dsl.mgr.youGet", { share: "20% de cada venta", seller: "Kaci" }));
    expect(container.textContent?.toLowerCase()).toContain(es("dsl.mgr.acceptOrDecline").toLowerCase());
    expect(screen.getByRole("button", { name: es("dsl.mgr.accept") })).toBeTruthy();
    expect(screen.getByRole("button", { name: es("dsl.mgr.decline") })).toBeTruthy();
    expect(container.textContent).toContain(es("dsl.mgr.yourShareOf", { seller: "Kaci", share: "20% de cada venta" }));
    expect(container.textContent).toContain(`$8 · ${es("dsl.mgr.pay.pending")}`);
    expect(screen.getByRole("link", { name: es("dsl.mgr.payoutButton") })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: es("dsl.mgr.theirs", { seller: "Kaci" }) }));
    await screen.findByText(es("dsl.mgr.offeredFor", { buyer: "Luis", price: "$30", title: "Mesa de roble" }));
    for (const k of ["dsl.mgr.offersHead", "dsl.mgr.questionsHead", "dsl.mgr.draftsHead"] as const) {
      expect(screen.getByRole("heading", { name: es(k) }), k).toBeTruthy();
    }
    expect(container.textContent?.toLowerCase()).toContain(es("dsl.mgr.answerOffers1", { seller: "Kaci" }).toLowerCase());
    expect(screen.getByPlaceholderText(es("dsl.mgr.answerFor", { seller: "Kaci" }))).toBeTruthy();
    expect(screen.getByRole("button", { name: es("dsl.mgr.sendAnswer") })).toBeTruthy();
    expect(screen.getByRole("button", { name: es("dsl.mgr.sendForOk", { seller: "Kaci" }) })).toBeTruthy();
    for (const w of ["asked you to help sell", "Accept or decline", "You get", "approves each listing", "You handle", "Your share of", "on its way",
      "Set up payouts", "Managing", "My share", "Kaci's", "offered $30 for", "Offers", "Questions", "Drafts", "Answer for", "Send answer", "for OK",
      "Answer 1 offer", "No listings yet", "Free"]) {
      expect(container.textContent, w).not.toContain(w);
    }
  });

  it("FTU-0849: the seller's Managed by card and the sale's split have no English line", async () => {
    st.grants = [grant({ id: "g3", role: "seller", status: "active", share_type: "flat", share_pct: null, share_cents: 500 })];
    st.shares = [{ order_id: "o1", seller_id: "s1", manager_id: "m1", share_type: "flat", share_pct: null, share_cents: 500, paid_cents: null, payout_status: null }];
    await spanish();
    const { container } = wrap(<><ManagerPanel /><ManagerSaleShare orderId="o1" itemsCents={4000} itemCount={1} /></>);
    expect(screen.getByRole("heading", { name: es("dsl.mgr.managedBy", { name: "Dana" }) })).toBeTruthy();
    expect(container.textContent).toContain("$5 por artículo vendido");
    expect(container.textContent).toContain(es("dsl.mgr.part.offers"));
    expect(screen.getByRole("button", { name: es("dsl.mgr.endAccess") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: es("dsl.mgr.changeParts", { name: "Dana" }) }));
    expect(screen.getByRole("button", { name: es("dsl.mgr.save") })).toBeTruthy();
    expect(container.textContent).toContain("Venta de $40 · $5 para Dana · $35 para usted");
    expect(container.textContent).not.toMatch(/Cancel(?!ar)/);
    for (const w of ["Managed by", "per item sold", "End access", "Change what", "What they handle", "Offers", "Messages", "Save", " sale · ", "to you"]) {
      expect(container.textContent, w).not.toContain(w);
    }
  });

  it("FTU-0849: Meetup times reads in Spanish, title, hours, helper line and Save", async () => {
    await spanish();
    const { container } = wrap(<MeetupTimesCard userId="u1" />);
    const title = await screen.findByText(es("dsl.mt.title"));
    expect(title.closest("[data-meetup-times-card]")?.getAttribute("aria-label")).toBe(es("dsl.mt.title"));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(es("dsl.mt.title")) }));
    expect(container.textContent).toContain(es("dsl.mt.help"));
    expect(screen.getByRole("button", { name: es("dsl.mt.save") })).toBeTruthy();
    for (const w of ["Police spot meetup times", "When you can meet a buyer", "Save times", "None yet", "Loading"]) {
      expect(container.textContent, w).not.toContain(w);
    }
  });

  it("FTU-0849: English readers keep the exact English words", async () => {
    st.grants = [grant({ id: "g1", status: "offered" })];
    const { container } = wrap(<ManagerPanel />);
    expect(screen.getByRole("heading", { name: "Kaci asked you to help sell" })).toBeTruthy();
    expect(container.textContent).toContain("You get 20% of each sale. Kaci approves each listing before it posts.");
    cleanup();
    const meet = wrap(<MeetupTimesCard userId="u1" />);
    await screen.findByText("Police spot meetup times");
    expect(meet.container.textContent).not.toContain(es("dsl.mt.title"));
  });

  it("FTU-0849: every new manager and Meetup times word has a Spanish twin and reads plainly", () => {
    const keys = (Object.keys(enDeclSell) as (keyof typeof enDeclSell)[]).filter((k) =>
      /^dsl\.mt\./.test(k) || /^dsl\.mgr\.(title|askSomeone|step|whatHandle|them|aMember|change|member|searchB|noMember|theirShare|shareType|pct|flat|cancel|asked$|sendFailed|saved|saveFailed|offerTakenBack|ended|doFailed|askedToHelp|managedBy|waitingOn|save$|takeBack|endAccess|managingFor|declined|answer|askedYou|acceptOrDecline|youGet|youHandle|decline|accept$|payout|pay\.|yourShareOf|soldNotFinal|managing|whose|mine|theirs|loadFailed|tryMoment|loading|nothingWaiting|free|noListings|part\.|share|split|offer|sent|send|anItem|offersHead|questionsHead|draftsHead|yourManager)/.test(k));
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) {
      expect(esDeclSell[k], k).toBeTruthy();
      expect(esDeclSell[k], `${k} still English`).not.toBe(enDeclSell[k]);
      expect(enDeclSell[k], k).not.toMatch(/—|!/);
      expect(esDeclSell[k], k).not.toMatch(/—/);
    }
  });
});
