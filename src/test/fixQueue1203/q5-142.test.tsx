/**
 * Fix queue 1203, packet Q5-142 (Declutter Low findings: enDeclBuy, declutterLightActions, sellForm).
 *
 * Behaviour: the heart's toast (FTU-1080), the free listing's address problem (FTU-1248), the guest heart saved after
 * sign-up (FTU-0160), the "New this week" row leaving the grid enough listings (FTU-1076). Copy and wiring: the
 * empty Browse line (FTU-0739), the move-pickup picker (FTU-0830), the free no-show sheet (FTU-1336), the stale tab
 * names (FTU-1072) and the accepted offer's unpaid outcome (FTU-1218).
 *
 * @mutate src/components/declutter/declutterLightActions.ts | toast(t("decl.savedToast"), | toast("Saved. Find it under Buying, in Saved.",
 * @mutate src/components/declutter/sellForm.ts | code === "address" && free ? "sf.fp.addressFree" : | false ? "sf.fp.addressFree" :
 * @mutate src/components/declutter/useWatchToggle.ts | for (const id of ids) mutate({ id, on: true }); | void ids;
 * @mutate src/components/declutter/DeclutterItemCard.tsx | onClick={() => rememberPendingDeclutterSave(item.id)} | onClick={() => undefined}
 * @mutate src/lib/declutter/newThisWeek.ts | others - fresh.length < NEW_THIS_WEEK_GRID_MIN | fresh.length >= others
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const setWatch = vi.fn<(id: string, on: boolean) => Promise<string>>();
vi.mock("@/lib/declutter/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/declutter/api")>()),
  setWatch: (id: string, on: boolean) => setWatch(id, on),
}));
const toastFn = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastFn }));

import { toastWatching } from "@/components/declutter/declutterLightActions";
import { EMPTY, formProblem, sellStepProblem } from "@/components/declutter/sellForm";
import { rememberPendingDeclutterSave, takePendingDeclutterSave } from "@/lib/declutter/guestSave";
import { useWatchToggle } from "@/components/declutter/useWatchToggle";
import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { newThisWeek } from "@/lib/declutter/newThisWeek";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { DECLUTTER_ERROR_COPY } from "@/lib/declutter/errors";

const SRC = join(__dirname, "..", "..");
const src = (rel: string) => blankComments(readFileSync(join(SRC, rel), "utf8"));

beforeEach(() => {
  setWatch.mockReset();
  toastFn.mockReset();
  takePendingDeclutterSave();
});

describe("Q5-142 Declutter Low findings", () => {
  it("FTU-1080: the heart's toast says the seller may send a lower price", () => {
    toastWatching(() => undefined);
    expect(toastFn).toHaveBeenCalledTimes(1);
    expect(toastFn.mock.calls[0][0]).toBe("Saved. Find it under Buying › Saved. The seller may send you a lower price.");
    expect(es["decl.savedToast"]).toContain("precio más bajo");
  });

  it("FTU-1248: a free listing's address problem has no 'after they pay'", () => {
    const form = { ...EMPTY, title: "Old lamp", free: true, pickupAddress: "", areaLabel: "Mid-City" };
    expect(formProblem(form)).toBe("Add the pickup address. Only the person you give it to sees it.");
    expect(sellStepProblem(4, form, 3)).toBe("Add the pickup address. Only the person you give it to sees it.");
    // A paid listing keeps its words.
    expect(formProblem({ ...form, free: false, price: "20" })).toBe("Add the pickup address. Buyers only see it after they pay.");
    expect(src("components/declutter/SellOneScreen.tsx")).toContain("formProblemWords(code, probe.free)");
  });

  it("FTU-0160: a guest's heart remembers the item, and coming back as a member saves it", async () => {
    const card = { id: "i9", seller_id: "u2", status: "live", title: "Old lamp", category: "home", condition_stars: 4,
      price_cents: 300, current_price_cents: 300, area_label: "Mid-City", area_lat: 30.45, area_lng: -91.15 } as never;
    const r = render(<MemoryRouter><ItemCard item={card} miles={null} approximate={false} saves={0} guestSaveTo="/signup?reason=save_item" /></MemoryRouter>);
    fireEvent.click(r.container.querySelector("[data-card-guest-heart]")!);
    r.unmount();

    setWatch.mockResolvedValue("ok");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    // Signed out: the pending save is not used up.
    const guest = renderHook(({ id }: { id: string | null }) => useWatchToggle(id), { wrapper, initialProps: { id: null as string | null } });
    expect(setWatch).not.toHaveBeenCalled();
    guest.rerender({ id: "u-1" });
    await waitFor(() => expect(setWatch).toHaveBeenCalledWith("i9", true));
    expect(setWatch).toHaveBeenCalledTimes(1);
    expect(takePendingDeclutterSave()).toBeNull();
    expect(en["signup.saveItemSubtitle"]).toMatch(/^Sign up and we'll save it for you\./);
  });

  it("FTU-0160: the pending save is read once", () => {
    rememberPendingDeclutterSave("x1");
    expect(takePendingDeclutterSave()).toBe("x1");
    expect(takePendingDeclutterSave()).toBeNull();
  });

  it("FTU-1076: 'New this week' stays in the grid unless at least 6 listings are left under the row", () => {
    const now = Date.parse("2026-12-03T12:00:00Z");
    const item = (i: number, fresh: boolean) => ({ id: `i${i}`, seller_id: "s", status: "live", live_at: null,
      created_at: new Date(now - (fresh ? 3600_000 * (i + 1) : 30 * 86_400_000)).toISOString() });
    const eleven = [...Array.from({ length: 10 }, (_, i) => item(i, true)), item(10, false)];
    expect(newThisWeek(eleven, null, now)).toEqual([]);
    const sixteen = [...eleven, ...Array.from({ length: 5 }, (_, i) => item(11 + i, false))];
    expect(newThisWeek(sixteen, null, now)).toHaveLength(10);
    const fifteen = sixteen.slice(0, 15);
    expect(newThisWeek(fifteen, null, now)).toEqual([]);
  });

  it("FTU-0739 FTU-0830 FTU-1336 FTU-1072 FTU-1218: the words match what the member can see", () => {
    // FTU-0739: no "near you" when no location is known.
    expect(en["decl.empty.noneAnywhere"]).toBe("Nothing for sale on Declutter yet.");
    expect(es["decl.empty.noneAnywhere"]).toBeTruthy();
    expect(src("components/declutter/DeclutterBrowseView.tsx")).toContain('others.length === 0 ? (origin.status === "ready" ? t("decl.empty.none") : t("decl.empty.noneAnywhere"))');
    // FTU-0830: no "Cancel" next to Move, and no "the other side".
    expect(en["dbk.cancel"]).toBe("Keep the current time");
    for (const k of ["dbk.movedPickup", "dbk.movedMeet"] as const) expect(en[k]).toContain("Message the seller");
    for (const k of ["dbk.movedPickupSeller", "dbk.movedMeetSeller"] as const) expect(en[k]).toContain("Message the buyer");
    for (const k of ["dbk.movedPickup", "dbk.movedMeet", "dbk.movedPickupSeller", "dbk.movedMeetSeller"] as const) {
      expect(en[k]).not.toContain("other side");
      expect(es[k]).not.toContain("otra persona");
    }
    expect(src("components/declutter/DeclutterBookingPanel.tsx")).toContain('order.side === "seller" ? (meet ? t("dbk.movedMeetSeller") : t("dbk.movedPickupSeller"))');
    // FTU-1336: no sale words on a giveaway, and the taker's 30-day pause.
    expect(en["dhs.ns.secondFree"]).toBe("A second miss gives them 24 hours to answer. With no answer this pickup is cancelled, and your item is free to ask for again."); // DEC-175
    expect(en["dhs.ns.againstTakerFree"]).toContain("can't ask for free items for 30 days");
    expect(en["dhs.ns.againstTakerFree"]).not.toMatch(/buyer|sale/);
    expect(src("components/declutter/DeclutterHandoverSheets.tsx")).toContain('{free ? t("dhs.ns.againstTakerFree") : t("dhs.ns.againstBuyer")}');
    // FTU-1072: no "Offers" tab, the button is "Buy now".
    expect(en["de.offer_already_open"]).toBe("You already have an offer on this item. Change it on this page or under Buying.");
    expect(en["de.invalid_offer_amount"]).toBe("Offer less than the price. To pay the price, tap Buy now.");
    expect(DECLUTTER_ERROR_COPY.offer_already_open).toBe(en["de.offer_already_open"]);
    expect(DECLUTTER_ERROR_COPY.invalid_offer_amount).toBe(en["de.invalid_offer_amount"]);
    expect(en["dt5.so.body"]).toContain("a private offer in Buying");
    expect(es["de.offer_already_open"]).not.toContain("Ofertas");
    expect(es["dt5.so.body"]).not.toContain("Ofertas");
    // FTU-1218: what happens if the buyer never pays.
    expect(en["dof.sellBody"]).toContain("If they don't, it goes back on sale by itself.");
    expect(es["dof.sellBody"]).toContain("Si no paga");
  });
});
