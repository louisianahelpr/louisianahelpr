/**
 * Fix queue 1203 Q4-80, FTU-1763: after the pick, the giver's own free-item page says who they picked and when, with
 * the way to the pickup (Message and Cancel live there). Before this it said only "Your listing: Claimed".
 *
 * @mutate src/components/declutter/DeclutterItemView.tsx | {isSeller && user && free && (it.status === "sold" \|\| it.status === "reserved") && <Suspense | {false && <Suspense
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | if (waiting) return picked.data ? <FreeGiverWaiting | if (waiting) return false ? <FreeGiverWaiting
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | const orderId = sales.data?.get(itemId)?.orderId ?? null; | const orderId = null as string \| null;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enFree } from "@/lib/i18n/enFree";
import { esFree } from "@/lib/i18n/esFree";

const st = vi.hoisted(() => ({
  order: "o1" as string | null, first: "Eli" as string | null, slot: "2026-12-12T16:00:00Z" as string | null,
  picked: { first: "Eli", chooseBy: "2026-12-12T16:00:00Z" } as { first: string | null; chooseBy: string } | null,
}));

vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMySales: async () => new Map(st.order ? [["i1", { cents: 0, orderId: st.order }]] : []),
  fetchFreePickedForItem: async () => st.picked,
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyBookings: async () => (st.slot ? [{ order_id: st.order, slot_start: st.slot }] : []),
}));
vi.mock("@/lib/declutter/reviews", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/reviews")>()),
  fetchOrderOtherFirstName: async () => ({ first: st.first }),
}));

import { FreeGiverPicked } from "@/components/declutter/DeclutterFreeClaim";

const show = (waiting = false) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <FreeGiverPicked itemId="i1" userId="me" waiting={waiting} />
      </QueryClientProvider>
    </MemoryRouter>,
  );

// The fixtures name a fixed day (Sat 12/12), and the page words a time relative to now ("Today 10 AM" on that day,
// a past time after it). So the clock is pinned to a fixed instant days before it: red on CI from 2026-12-12 00:00
// Central on (run 48939656658), green again only by accident. Only Date is faked; timers stay real for findBy.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-03T18:00:00Z"));
  cleanup();
  st.order = "o1";
  st.first = "Eli";
  st.slot = "2026-12-12T16:00:00Z";
  st.picked = { first: "Eli", chooseBy: "2026-12-12T16:00:00Z" };
});afterEach(() => { vi.useRealTimers(); });


afterEach(() => {
  vi.useRealTimers();
});

describe("Q4-80 FTU-1763 the giver's page after the pick", () => {
  it("FTU-1763: names who was picked and the pickup time, and links to that pickup", async () => {
    show();
    expect(await screen.findByText("You picked Eli.")).toBeTruthy();
    expect((await screen.findByText(/^Pickup Sat,? Dec 12, 10 AM\.$/)).getAttribute("data-free-picked-time")).toBe("");
    expect(screen.getByText("Message them or cancel from the pickup.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the pickup" }).getAttribute("href")).toBe("/declutter?tab=selling&order=o1");
  });

  it("FTU-1763: with no name to show and no booked time it still says what is known", async () => {
    st.first = null;
    st.slot = null;
    show();
    expect(await screen.findByText("No pickup time yet.")).toBeTruthy();
    expect(screen.getByText("You picked someone for it.")).toBeTruthy();
  });

  it("FTU-1763: nothing shows without a picked order", async () => {
    st.order = null;
    const { container } = show();
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-free-picked]")).toBeNull();
  });

  it("FTU-1763 review: picked with no booked time (reserved, no order) it names them and says until when they can choose", async () => {
    st.order = null;
    show(true);
    expect(await screen.findByText("You picked Eli.")).toBeTruthy();
    expect((await screen.findByText(/^Eli has until Sat,? Dec 12, 10 AM to choose a pickup time\.$/)).getAttribute("data-free-picked-choose-by")).toBe("");
    expect(screen.getByText("If plans change, you can cancel it from Selling.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See it in Selling" }).getAttribute("href")).toBe("/declutter?tab=selling&status=waiting");
  });

  it("FTU-1763 review: reserved with the name hidden (a block) it still says what is known; nobody waiting shows nothing", async () => {
    st.picked = { first: null, chooseBy: "2026-12-12T16:00:00Z" };
    const first = show(true);
    expect(await screen.findByText("You picked someone for it.")).toBeTruthy();
    expect(screen.getByText(/^They have until Sat,? Dec 12, 10 AM to choose a pickup time\.$/)).toBeTruthy();
    first.unmount();
    st.picked = null;
    const { container } = show(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-free-picked]")).toBeNull();
  });

  it("FTU-1763: the item page shows it on the giver's own free item once it is taken, and every word is in Spanish", () => {
    const src = blankComments(readFileSync(join(__dirname, "../../components/declutter/DeclutterItemView.tsx"), "utf8"));
    expect(src).toContain('{isSeller && user && free && (it.status === "sold" || it.status === "reserved") && <Suspense fallback={null}><FreeGiverPicked itemId={it.id} userId={user.id} waiting={it.status === "reserved"} />');
    const keys = ["free.youPicked", "free.youPickedSomeone", "free.pickedPickup", "free.pickedNoTime", "free.pickedThere", "free.pickedOpen",
      "free.pickedChooseBy", "free.pickedChooseBySomeone", "free.pickedWaitThere", "free.pickedWaitOpen"] as const;
    for (const k of keys) {
      expect(enFree[k], k).toBeTruthy();
      expect(esFree[k], k).toBeTruthy();
      expect(esFree[k], k).not.toBe(enFree[k]);
    }
    expect(keys.length).toBeGreaterThan(5);
  });
});
