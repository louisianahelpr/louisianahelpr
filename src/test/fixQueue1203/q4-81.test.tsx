/**
 * Q4-81 (fix queue 12-03), Declutter free items and Haul it away:
 *   DEC-388 (+FTU-1302) a paused member, or one at the 3-at-a-time cap, is told before the Ask sheet opens.
 *   DEC-389 (+FTU-1300) both sides are told an ask ends at its pickup time; the giver's step has a "by".
 *   DEC-392 How free items work is a numbered list with the rules a newcomer needs; its opener is not 12px.
 *   DEC-390 Haul it away has ONE choice of where it goes and ONE button; a picked charity makes it the donation job.
 *   DEC-542 the card says the suggested pay and that it's a job you post (not "Posted as a job").
 *
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |   if (pause.data) { |   if (false) {
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |   if (atLimit) { |   if (false) {
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |     \|\| (l.status === "paid" && l.order_status === "paid" && l.source !== "swap"))).length; |     )).length;
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |       ) : soonest ? ( |       ) : false ? (
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |         {myAsk.pickup_at ? ( |         {false ? (
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | {r.pickup_at ? t("free.giverPicksBy", { time: pickedTimeLabel(r.pickup_at) }) : t("free.giverPicks")} | {t("free.giverPicks")}
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | {freeRuleSteps(offered).map((step) => <li key={step}>{step}</li>)} | <li>{freeRuleSteps(offered).join(" ")}</li>
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |       <p className="text-ds-14 text-foreground" data-free-ask-note=""> |       <p className="text-ds-11 text-foreground" data-free-ask-note="">
 * @mutate src/components/declutter/DeclutterHaulAway.tsx |       ) : donatePath ? ( |       ) : false ? (
 * @mutate src/components/declutter/DeclutterDonate.tsx |           const next = id === HELPR_CHOICE ? null : id; |           const next = id;
 * @mutate src/components/declutter/DeclutterHaulAway.tsx | t("dsl.haul.jobOne", { n: pay }) | t("dsl.haul.postedOne")
 * @mutate src/lib/declutter/haulAwayLink.ts |   return Math.max(HAUL_AWAY_MIN_SUGGEST, haulAwayItemsSum(sizes)); |   return haulAwayItemsSum(sizes);
 * @mutate src/components/declutter/DeclutterHaulAway.tsx |             {t("dsl.haul.finishPaying")} |             {t("dsl.haul.seeJob")}
 * @mutate src/components/declutter/DeclutterHaulAway.tsx |         {!hasPartners && ( |         {true && (
 * @mutate src/components/declutter/DeclutterDonate.tsx |     onHasPartners?.(hasPartners); |     onHasPartners?.(false);
 * @mutate src/components/declutter/FreeAsksToPick.tsx | {r.first_pickup_at ? ` · ${firstPickupWords(r.first_pickup_at)}` : null} | {null}
 * @mutate src/lib/declutter/freeAsks.ts |     if (at > now && (!had.first_pickup_at \|\| at < Date.parse(had.first_pickup_at))) |     if (at > 0 && !had.first_pickup_at)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  pause: null as string | null,
  asks: [] as { id: string; item_id: string; status: string; created_at: string; pickup_at?: string | null; declutter_items?: { title: string; category: string } }[],
  cart: [] as unknown[],
  giverAsks: [] as unknown[],
  chosen: null as string | null,
  picks: [] as (string | null)[],
  noPartners: false,
}));

vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/mobileNav/useDockYield", () => ({ useDockYield: () => undefined }));
vi.mock("@/lib/declutter/api", () => ({
  fetchMyCart: async () => state.cart,
  fetchMyFreePause: async () => state.pause,
  fetchSellerCard: async () => ({ name: "Ann Guidry" }),
  fetchMyFreeRequests: async () => state.asks,
  fetchFreeRequestsForItem: async () => state.giverAsks,
  fetchItemHandovers: async () => null,
  fetchPhotos: async () => [],
  pickFreeRequest: async () => undefined,
  withdrawFreeRequest: async () => undefined,
  checkoutFree: async () => "o1",
  pickupsLabel: (n: number) => `${n} pickups`,
  fetchFreeAsksToPick: async () => [],
}));
vi.mock("@/lib/declutter/donate", () => ({
  fetchDonationPartnersNear: async () => state.noPartners ? [] : [
    { id: "p1", name: "St. Vincent de Paul", address: "220 St Vincent de Paul Pl", parish: "East Baton Rouge", takes: null, miles: 2, chosen: state.chosen === "p1" },
  ],
  chooseDonation: async (_ids: string[], id: string | null) => {
    state.picks.push(id);
    state.chosen = id;
    return 1;
  },
  donatePostJobPath: (p: string) => `${p}&donate=1`,
  fetchMyDonations: async () => [],
}));

import { FreeClaimPanel, FreeRequestsForGiver, MyFreeAsks, freeWaitingCount } from "@/components/declutter/DeclutterFreeClaim";
import { HaulAwayCard, HaulAwayItemLine } from "@/components/declutter/DeclutterHaulAway";
import { haulAwaySuggestedPay } from "@/lib/declutter/haulAwayLink";
import { FreeAsksToPick, firstPickupWords } from "@/components/declutter/FreeAsksToPick";
import { groupFreeAsks } from "@/lib/declutter/freeAsks";
import { haulAwayPayDollars } from "@/lib/declutter/haulAway";
import type { CartLine, DeclutterItem, DeliverySize } from "@/lib/declutter/api";
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import { enFree } from "@/lib/i18n/enFree";
import { esFree } from "@/lib/i18n/esFree";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const ITEM = {
  id: "i1", seller_id: "s1", title: "Crib", status: "live", current_price_cents: 0, price_cents: 0,
  category: "baby", condition_stars: 4, porch_ok: true,
} as unknown as DeclutterItem;
const HOUR = 3_600_000;

function show(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}
const freeLine = (over: Partial<CartLine>): CartLine => ({
  line_id: "l", item_id: "x", item_title: "Lamp", my_side: "buyer", seller_id: "s2", price_cents: 0, status: "in_cart",
  checkout_by: new Date(Date.now() + 10 * HOUR).toISOString(), order_id: null, order_status: null, handover: null,
  premium_cents: null, total_cents: null, porch_ok: true, ...over,
});

beforeEach(() => {
  state.pause = null;
  state.asks = [];
  state.cart = [];
  state.giverAsks = [];
  state.chosen = null;
  state.picks = [];
  state.noPartners = false;
});
afterEach(cleanup);

describe("Q4-81 free items", () => {
  it("DEC-388 FTU-1302: a paused member sees the pause where Ask for it was, before any sheet", async () => {
    state.pause = "2026-12-20T18:00:00Z";
    show(<FreeClaimPanel item={ITEM} />);
    expect(await screen.findByText("You can ask for free items again on December 20.")).toBeTruthy();
    expect(screen.getByText(enFree["free.pausedBody"])).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask for it" })).toBeNull();
  });

  it("DEC-388 FTU-1302: at 3 asks plus waiting free items, the member is told and sent to Buying instead of asking", async () => {
    state.asks = [
      { id: "r1", item_id: "a", status: "open", created_at: "2026-12-01T00:00:00Z" },
      { id: "r2", item_id: "b", status: "open", created_at: "2026-12-01T00:00:00Z" },
    ];
    state.cart = [freeLine({ line_id: "w1" })];
    show(<FreeClaimPanel item={ITEM} />);
    expect(await screen.findByText("You have 3 free items asked for or waiting.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See them in Buying" }).getAttribute("href")).toBe("/declutter?tab=buying");
    expect(screen.queryByRole("button", { name: "Ask for it" })).toBeNull();
    cleanup();
    // Under the cap: the Ask bar as before.
    state.cart = [];
    show(<FreeClaimPanel item={ITEM} />);
    const ask = await screen.findByRole("button", { name: "Ask for it" });
    await waitFor(() => expect(ask).not.toBeDisabled());
    expect(screen.queryByText("You have 3 free items asked for or waiting.")).toBeNull();
  });

  it("DEC-388: free items waiting are counted as the server counts them", () => {
    const now = Date.now();
    expect(freeWaitingCount([
      freeLine({}), // free, in the cart, still open: counts
      freeLine({ checkout_by: new Date(now - HOUR).toISOString() }), // its 48 hours ran out: no
      freeLine({ price_cents: 2500 }), // paid item: no
      freeLine({ my_side: "seller" }), // the giver's side: no
      freeLine({ status: "paid", order_status: "paid" }), // free pickup not done yet: counts
      freeLine({ status: "paid", order_status: "completed" }), // picked up: no
    ], now)).toBe(2);
    expect(freeWaitingCount(undefined)).toBe(0);
  });

  it("DEC-389 FTU-1300: the giver's step is due by the soonest open pickup time and says each ask ends then", async () => {
    const soon = new Date(Date.now() + 5 * HOUR).toISOString();
    state.giverAsks = [
      { request_id: "r1", display_name: "Kaci B.", review_count: 0, avg_rating: null, pickup_at: new Date(Date.now() + 30 * HOUR).toISOString() },
      { request_id: "r2", display_name: "Bo T.", review_count: 0, avg_rating: null, pickup_at: soon },
      { request_id: "r3", display_name: "Al M.", review_count: 0, avg_rating: null, pickup_at: new Date(Date.now() - HOUR).toISOString() },
    ];
    show(<FreeRequestsForGiver item={ITEM} />);
    await screen.findByText("Kaci B.");
    const line = document.querySelector('[data-free-requests] [data-next-step="you"]');
    const when = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }).format(new Date(soon)).replace(":00", "");
    expect(line?.textContent).toContain("Next: pick who gets it · by ");
    expect(line?.textContent).toContain(when);
    expect(line?.querySelector("[data-next-step-body]")?.textContent).toBe("Pick by then or the first ask ends. Each ask ends at its own pickup time if you haven't picked.");
    // FTUD-308: Al M.'s pickup time has passed, so the ask can't be picked and is hidden (no grey row); two remain.
    expect(screen.getByRole("heading", { name: "Who asked (2)" })).toBeTruthy();
    expect(screen.queryByText("Al M.")).toBeNull();
  });

  it("DEC-389 FTU-1300: the asker reads that the ask ends at their time, here and on Buying", async () => {
    const at = new Date(Date.now() + 30 * HOUR).toISOString();
    state.asks = [{ id: "r1", item_id: "i1", status: "open", created_at: "2026-12-01T00:00:00Z", pickup_at: at, declutter_items: { title: "Crib", category: "baby" } }];
    show(<FreeClaimPanel item={ITEM} />);
    await waitFor(() => expect(document.querySelector("[data-free-claim] [data-next-step]")?.textContent)
      .toMatch(/^Waiting on Ann to pick\. If they haven't picked by .+, your ask ends and you can ask again\.$/));
    cleanup();
    show(<MyFreeAsks />);
    expect(await screen.findByText(/^Pickup .+ if you're picked · ends then if not$/)).toBeTruthy();
  });

  it("DEC-392: How free items work is a numbered list, and its opener is not 12px", async () => {
    show(<FreeClaimPanel item={ITEM} />);
    const how = await screen.findByRole("button", { name: "How it works" });
    const note = how.closest("[data-free-ask-note]")!;
    // FTU-0727 (3bf7c02344): the key line went up to text-ds-14 in the foreground colour; still never 12px.
    expect(note.className).toMatch(/\btext-ds-14\b/);
    expect(note.className).not.toMatch(/\btext-xs\b/);
    expect(how.className).not.toMatch(/\btext-xs\b/);
    fireEvent.click(how);
    const list = await waitFor(() => { const el = document.querySelector("[data-free-rule-steps]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(list.tagName).toBe("OL");
    const steps = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(5);
    expect(steps[0]).toMatch(/nothing is charged/);
    expect(steps[1]).toMatch(/sees your name, your rating and how many pickups/);
    expect(steps[2]).toMatch(/If they haven't picked by your time, your ask ends\./);
    expect(steps[3]).toMatch(/Miss it and you get one new time\. Miss again and free asks pause for 30 days\./);
    expect(steps[4]).toMatch(/take back an ask any time/);
  });

  it("DEC-388 DEC-389 DEC-392: every new free-item string is in English and Spanish, with no em dash", () => {
    const keys = ["free.byTime", "free.askEndsGiver", "free.waitingOnBy", "free.waitingOnGiverBy", "free.giverPicksBy", "free.step1", "free.step2",
      "free.step3", "free.step4", "free.step5", "free.atLimit", "free.atLimitBody", "free.seeBuying"] as const;
    for (const k of keys) {
      expect(enFree[k], k).toBeTruthy();
      expect((esFree as Record<string, string>)[k], k).toBeTruthy();
      expect(enFree[k]).not.toMatch(/—/);
    }
  });
});

const haulRow = (over: Partial<HaulAwayRow>): HaulAwayRow => ({
  item_id: "i1", title: "Oak rocking chair", description: "", delivery_size: "large", item_status: "live", state: "eligible",
  eligible_at: null, job_id: null, pickup_group: "g", photo_paths: [], job_hold: null, ...over,
});

describe("Q4-81 Haul it away", () => {
  it("DEC-390: one choice of where it goes and one button; a charity makes it the donation job, Helpr's choice clears it", async () => {
    show(<HaulAwayCard group={[haulRow({})]} />);
    const group = await screen.findByRole("radiogroup", { name: "Pick where it goes" });
    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(within(group).getByRole("radio", { name: /Helpr's choice/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("You get a receipt on your Selling tab")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Post a haul-away job" }).getAttribute("href")).toBe("/post-job?haulAway=i1");

    fireEvent.click(within(group).getByRole("radio", { name: /St\. Vincent de Paul/ }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Post a donation job" }).getAttribute("href")).toBe("/post-job?haulAway=i1&donate=1"));
    expect(screen.queryByRole("link", { name: "Post a haul-away job" })).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(state.picks).toEqual(["p1"]);

    fireEvent.click(within(group).getByRole("radio", { name: /Helpr's choice/ }));
    await waitFor(() => expect(screen.getByRole("link", { name: "Post a haul-away job" })).toBeTruthy());
    expect(state.picks).toEqual(["p1", null]);
    expect(screen.queryByRole("link", { name: "Post a donation job" })).toBeNull();
  });

  it("DEC-542: the card says the suggested pay and that it's a job you post, not that it was posted", async () => {
    show(<HaulAwayCard group={[haulRow({ item_id: "a", delivery_size: "small" })]} />);
    expect(await screen.findByText(/we suggest \$40\)/)).toBeTruthy();
    expect(screen.getByText(/^It's a job you post: .*The pay covers any dump or drop-off fee\. You won't be charged more\. Once it's booked, it comes off sale\.$/)).toBeTruthy();
    expect(screen.getByText("Book a Helpr to pick up what didn't sell. Donate it to a charity (with a receipt) or have it taken away.")).toBeTruthy();
    expect(screen.queryByText(/Posted as a job/)).toBeNull();
    cleanup();
    show(<HaulAwayCard group={[haulRow({ item_id: "a", delivery_size: "xl" }), haulRow({ item_id: "b", delivery_size: "large" })]} />);
    expect(await screen.findByText(/we suggest \$95\).*they come off sale\.$/)).toBeTruthy();
  });

  it("DEC-542: the card's suggested pay is the pay Post a Job pre-fills, for every size mix", () => {
    const sizes: DeliverySize[] = ["small", "large", "xl"];
    for (let n = 1; n <= 10; n++) {
      for (const s of sizes) {
        const mix = Array.from({ length: n }, (_, i) => (i % 2 ? s : sizes[(i + n) % 3]));
        expect(haulAwaySuggestedPay(mix), mix.join(",")).toBe(haulAwayPayDollars(mix));
      }
    }
    expect(haulAwaySuggestedPay(["small"])).toBe(40);
  });

  it("DEC-540: an open haul-away checkout links to the job to finish paying, and says what happens if it closes", () => {
    show(<HaulAwayItemLine row={haulRow({ state: "paying", job_id: "j9" })} />);
    const line = document.querySelector("[data-haul-state=paying]") as HTMLElement;
    expect(line.textContent).toMatch(/^Your haul-away checkout is still open\. Pay for the job, or wait about an hour for it to close\./);
    expect(within(line).getByRole("link", { name: "Pay for the job" }).getAttribute("href")).toBe("/jobs/j9");
    expect(line.textContent).not.toMatch(/Pay there|that payment page/);
    cleanup();
    show(<HaulAwayItemLine row={haulRow({ state: "paying", job_id: null })} />);
    const bare = document.querySelector("[data-haul-state=paying]") as HTMLElement;
    expect(bare.textContent).toMatch(/^Your haul-away checkout is still open\. Wait about an hour/);
    expect(within(bare).queryByRole("link")).toBeNull();
    for (const k of ["dsl.haul.payingOpen", "dsl.haul.payingWait", "dsl.haul.finishPaying"] as const) {
      expect((esDeclSell as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclSell[k]).not.toMatch(/—/);
    }
  });

  it("DEC-390 DEC-542: the new haul-away words are in English and Spanish, with no em dash", () => {
    for (const k of ["dsl.haul.subJob", "dsl.haul.jobOne", "dsl.haul.jobMany", "dsl.don.choose", "dsl.don.helpr", "dsl.don.helprSub", "dsl.don.receipt"] as const) {
      expect(enDeclSell[k], k).toBeTruthy();
      expect((esDeclSell as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclSell[k]).not.toMatch(/—/);
    }
  });

  it("DEC-390 (review): with charities near, the choice list is the only \"where it goes\"; no fixed Helpr's-pick line", async () => {
    const { container } = show(<HaulAwayCard group={[haulRow({})]} />);
    const group = await screen.findByRole("radiogroup", { name: "Pick where it goes" });
    expect(screen.queryByText(/The Helpr's pick of a donation center/)).toBeNull();
    expect(screen.queryByText("Where it goes")).toBeNull();
    expect(container.querySelector("[data-haul-where]")).toBeNull();
    // The choice sits right after the "didn't sell" row, before the pay line and the one button.
    const pay = screen.getByText(/we suggest \$40\)/);
    expect(group.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    // No charity near: the fixed line is the answer, and there is no list.
    state.noPartners = true;
    show(<HaulAwayCard group={[haulRow({})]} />);
    expect(await screen.findByText("Where it goes")).toBeTruthy();
    expect(screen.getByText(/^The Helpr's pick of a donation center, or the dump if they won't take it\./)).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
});

describe("Q4-81 Selling's free items to give", () => {
  it("FTU-1300: the Selling row says when the first pickup is (an ask ends then)", () => {
    const soon = new Date(Date.now() + 5 * HOUR).toISOString();
    show(<FreeAsksToPick rows={[{ item_id: "i1", title: "Crib", asked: 2, first_at: "2026-12-01T00:00:00Z", first_pickup_at: soon }]} />);
    const sub = document.querySelector("[data-free-ask-sub]") as HTMLElement;
    expect(sub.textContent).toBe(`Free · 2 asked · ${firstPickupWords(soon)}`);
    // DEC-405 (Q5-31): one date style everywhere; FTUD (M10) words it as when to pick by.
    expect(firstPickupWords(soon)).toMatch(/^pick by (today \d{1,2}(:\d{2})?\s[AP]M|\w{3}, \w{3} \d{1,2}, \d{1,2}(:\d{2})?\s[AP]M) or the first ask ends$/);
    cleanup();
    // No pickup time on file (an older ask): the line as before.
    show(<FreeAsksToPick rows={[{ item_id: "i1", title: "Crib", asked: 1, first_at: "2026-12-01T00:00:00Z" }]} />);
    expect((document.querySelector("[data-free-ask-sub]") as HTMLElement).textContent).toBe("Free · 1 asked");
    for (const k of ["dsl.free.firstPickup", "dsl.free.today"] as const) {
      expect(enDeclSell[k], k).toMatch(/\{time\}/);
      expect((esDeclSell as Record<string, string>)[k], k).toMatch(/\{time\}/);
    }
  });

  it("FTU-1300: the row's first pickup is the soonest one still ahead among the item's open asks", () => {
    const now = Date.parse("2026-12-07T12:00:00Z");
    const row = (pickup_at: string | null, created_at = "2026-12-07T08:00:00Z") => ({ item_id: "a", created_at, pickup_at, declutter_items: { title: "Crib" } });
    const [g] = groupFreeAsks([
      row("2026-12-07T20:00:00Z"),
      row("2026-12-07T10:00:00Z"), // already past: not "first pickup"
      row(null),
      row("2026-12-07T15:00:00Z"),
      row("2026-12-08T09:00:00Z"),
    ], now);
    expect(g).toMatchObject({ asked: 5, first_pickup_at: "2026-12-07T15:00:00Z" });
    expect(groupFreeAsks([row(null)], now)[0].first_pickup_at).toBeUndefined();
  });
});
