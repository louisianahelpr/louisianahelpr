/**
 * Fix queue 12-03, packet Q5-15 (Declutter: charity picker, free checkout, free asks).
 * DEC-401 DEC-406 DEC-146 DEC-404 FTU-0727 FTU-1331 FTU-1333.
 *
 * @mutate src/components/declutter/DeclutterDonate.tsx |   if (partners.isError) return <ErrorState | if (false) return <ErrorState
 * @mutate src/components/declutter/DeclutterDonate.tsx | value={shownId ?? HELPR_CHOICE} | value={chosenId ?? HELPR_CHOICE}
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |       void qc.invalidateQueries({ queryKey: ["declutter", "free-requests", item.id] }); | 
 * @mutate src/components/declutter/FreeAskSheet.tsx |       setSlot(null);\n      for (const k of ["item-pickup-places" |       for (const k of ["item-pickup-places"
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | chosen === h ? "border-2 border-primary" : "border-border" | "border-border"
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | (time) => tr("free.tomorrow", { time })) | undefined)
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | <p className="text-ds-14 text-foreground" data-free-ask-note=""> | <p className="text-ds-13 text-muted-foreground" data-free-ask-note="">
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const S = vi.hoisted(() => ({
  partnersFail: false, partnerReads: 0, chooseGate: null as null | (() => void), toasts: [] as string[],
  giverReads: 0, pickFails: false, placeReads: 0, askFails: false,
  asks: [] as unknown[],
}));

vi.mock("sonner", () => {
  const toast = Object.assign((m: string) => { S.toasts.push(m); }, { success: vi.fn(), error: (m: string) => { S.toasts.push(`ERR ${m}`); } });
  return { toast };
});
vi.mock("@/lib/declutter/donate", () => ({
  fetchDonationPartnersNear: async () => {
    S.partnerReads++;
    if (S.partnersFail) throw new Error("boom");
    return [{ id: "p2", name: "Habitat ReStore", address: "10566 Airline Hwy", parish: "EBR", takes: null, miles: 1, chosen: false }];
  },
  chooseDonation: () => new Promise<void>((res) => { S.chooseGate = res; }),
  donatePostJobPath: (p: string) => p,
  fetchMyDonations: async () => [],
}));
vi.mock("@/lib/declutter/haulAwayLink", () => ({ haulAwayPostJobPath: () => "/post-job" }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/mobileNav/useDockYield", () => ({ useDockYield: () => undefined }));
// DEC-412: the sheet reads the usual times and weekdays together with the places, so a test that mocks the places mocks these too.
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()), fetchItemPickupWindows: async () => [], fetchFreeAskWeekdays: async () => null,
}));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<object>()), fetchMyPorchPlaces: async () => [], fetchSellerPorchPlaces: async () => [], fetchOrderPorchPlace: async () => null,
  fetchItemPickupPlaces: async () => {
    S.placeReads++;
    return [{ id: "p1", label: "Home", area: "New Iberia", weekdays: [0, 1, 2, 3, 4, 5, 6],
      windows: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "07:00", ends: "21:00" })) }];
  },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<object>()),
  fetchMyCart: async () => [],
  fetchMyFreeRequests: async () => S.asks,
  fetchMyFreePause: async () => null,
  fetchSellerCard: async () => ({ name: "Lexi Lombas" }),
  fetchItemHandovers: async () => null,
  fetchPhotos: async () => [],
  fetchWatching: async () => new Set<string>(),
  noteFreeNoTimes: async () => undefined,
  fetchFreeRequestsForItem: async () => {
    S.giverReads++;
    return [{ request_id: "r1", display_name: "Sam", pickup_at: new Date(Date.now() + 5 * 3_600_000).toISOString(), review_count: 0, avg_rating: null, pickup_count: 0 }];
  },
  pickFreeRequest: async () => { if (S.pickFails) throw new Error("request_not_open"); },
  requestFreeAt: async () => { if (S.askFails) throw new Error("pickup_time_unavailable"); return "r9"; },
  checkoutFree: async () => "ord1",
}));

import { DonatePicker } from "@/components/declutter/DeclutterDonate";
import { FreeCheckoutForSeller, FreeClaimPanel, FreeRequestsForGiver, MyFreeAsks } from "@/components/declutter/DeclutterFreeClaim";
import FreeAskSheet from "@/components/declutter/FreeAskSheet";
import { pickupTimeLabel } from "@/lib/declutter/freePickupTime";
import { enFree } from "@/lib/i18n/enFree";
import { esFree } from "@/lib/i18n/esFree";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import type { DeclutterItem } from "@/lib/declutter/api";

const GIVE = "Give it to Sam";
const ITEM = { id: "i1", seller_id: "s1", title: "Oak desk", status: "live", current_price_cents: 0, price_cents: 0, category: "furniture", condition_stars: 4, porch_ok: true, area_label: "New Iberia" } as unknown as DeclutterItem;
function show(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  Object.assign(S, { partnersFail: false, partnerReads: 0, chooseGate: null, toasts: [], giverReads: 0, pickFails: false, placeReads: 0, askFails: false, asks: [] });
});

describe("Q5-15", () => {
  it("DEC-401: a failed charity read says so with a retry, instead of hiding the choice", async () => {
    S.partnersFail = true;
    show(<DonatePicker itemIds={["i1"]} />);
    expect(await screen.findByText("We couldn't load charities near you.")).toBeInTheDocument();
    const before = S.partnerReads;
    fireEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    await waitFor(() => expect(S.partnerReads).toBeGreaterThan(before));
  });

  it("DEC-406: a tap shows at once and a toast says it saved and what is next; Spanish has the words too", async () => {
    show(<DonatePicker itemIds={["i1"]} />);
    const card = await screen.findByRole("radio", { name: /Habitat ReStore/ });
    expect(card).toHaveAttribute("aria-checked", "false");
    fireEvent.click(card);
    await waitFor(() => expect(screen.getByRole("radio", { name: /Habitat ReStore/ })).toHaveAttribute("aria-checked", "true"));
    S.chooseGate?.();
    await waitFor(() => expect(S.toasts).toContain("Saved Habitat ReStore as your charity. Post the donation job to book it.")); // the charity name no longer ends a sentence (nameEndsSentenceOnce)
    for (const k of ["dsl.don.pickerError", "dsl.don.savedCharity", "dsl.don.savedHelpr"] as const) {
      expect(enDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k as keyof typeof esDeclSell]).toBeTruthy();
    }
  });

  it("DEC-404: a refused Pick reads the asks again; a refused time clears the pick and reads the times again", async () => {
    S.pickFails = true;
    show(<FreeRequestsForGiver item={ITEM} />);
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }));
    const before = S.giverReads;
    fireEvent.click(await screen.findByRole("button", { name: GIVE }));
    await waitFor(() => expect(S.giverReads).toBeGreaterThan(before));
  });

  it("DEC-404: the Ask sheet clears the refused time and reads the times again", async () => {
    S.askFails = true;
    show(<FreeAskSheet item={ITEM} giverFirstName="Lexi" open onClose={() => undefined} />);
    const times = await screen.findByRole("group", { name: /^Pickup time on / });
    fireEvent.click(within(times).getAllByRole("button")[0]);
    const send = screen.getByRole("button", { name: /^Ask for it · / });
    const before = S.placeReads;
    fireEvent.click(send);
    await waitFor(() => expect(S.toasts.some((m) => m.startsWith("ERR"))).toBe(true));
    expect(await screen.findByRole("button", { name: "Pick a time to ask" })).toBeInTheDocument();
    await waitFor(() => expect(S.placeReads).toBeGreaterThan(before));
  });

  it("DEC-146: free checkout reads like paid: chosen card border, rounded cards, and the button says Confirm pickup", () => {
    show(<FreeCheckoutForSeller sellerId="s1" porchOk onDone={() => undefined} />);
    expect(screen.getByRole("button", { name: "Confirm pickup" })).toBeInTheDocument();
    const rows = [...document.querySelectorAll("[data-free-checkout] fieldset label")];
    expect(rows.length).toBe(2);
    expect(rows[0].className).toContain("border-2 border-primary");
    expect(rows[0].className).toContain("rounded-[20px]");
    expect(rows[1].className).not.toContain("border-2");
    expect(enFree["free.confirmPick"]).toBe("Confirm pickup");
    expect(esFree["free.confirmPick"]).toBe("Confirmar recogida");
  });

  it("FTU-0727: tomorrow's pickup reads 'Tomorrow 3 PM' on the item page, as in the sheet", async () => {
    const at = new Date(Date.now() + 86_400_000).toISOString();
    expect(pickupTimeLabel(at, (x) => `Today ${x}`, (x) => `Tomorrow ${x}`)).toMatch(/^Tomorrow /);
    expect(pickupTimeLabel(at, (x) => `Today ${x}`)).not.toMatch(/^Tomorrow /);
    S.asks = [{ id: "a1", item_id: "i1", status: "open", created_at: new Date().toISOString(), pickup_at: at }];
    show(<FreeClaimPanel item={ITEM} />);
    const el = await screen.findByText(/^Pickup /, { selector: "[data-my-ask-time]" });
    expect(el.textContent).toMatch(/^Pickup Tomorrow /);
    expect(esFree["free.tomorrow"]).toBe("Mañana {time}");
  });

  it("FTU-1331: the key line is 14px foreground text and no longer repeats 'nothing is charged'", async () => {
    show(<FreeClaimPanel item={ITEM} />);
    const note = await waitFor(() => { const n = document.querySelector("[data-free-ask-note]"); expect(n).not.toBeNull(); return n as HTMLElement; });
    expect(note.className).toContain("text-ds-14");
    expect(note.className).toContain("text-foreground");
    expect(note.className).not.toContain("text-muted-foreground");
    expect(note.textContent).not.toMatch(/nothing is charged/i);
    expect(note.textContent).toMatch(/You pick a pickup time when you ask\./);
    const { enFreeAsk } = await import("@/lib/i18n/enFreeAsk");
    expect(enFreeAsk["fask.noteLead"]).not.toMatch(/nothing is charged/i);
  });

  it("FTU-1333: Buying's free-ask row shows the pickup time the member chose", async () => {
    const at = new Date(Date.now() + 2 * 86_400_000).toISOString();
    S.asks = [{ id: "a1", item_id: "i1", status: "open", created_at: new Date().toISOString(), pickup_at: at, declutter_items: { title: "Crib", category: "kids" } }];
    show(<MyFreeAsks />);
    expect(await screen.findByText(/^Pickup .+ if you're picked/)).toBeInTheDocument();
  });
});
