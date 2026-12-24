/**
 * Fix queue 1203 Q5-33 (Declutter: Wanted posts, part 1). One test per finding, named by its id.
 * Already fixed on the train, confirmed here: DEC-433 / FTU-0733 (every Wanted word is a dsl.* key), DEC-441's label,
 * FTU-0730's profile link.
 * @mutate src/components/declutter/DeclutterWantedViews.tsx | useCloseOnBack(open, onClose) |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WantedPost, WantedReply } from "@/lib/declutter/wanted";

const mine = { rows: [] as WantedPost[] };
const origin = { value: { status: "ready", lat: 30, lng: -92, source: "device", approximate: false } as Record<string, unknown>, asked: false, canAskAgain: false };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({
  useDeclutterOrigin: () => ({ origin: origin.value, askDevice: () => {}, asked: origin.asked, asking: false, canAskAgain: origin.canAskAgain, deviceNote: null }),
}));
vi.mock("@/lib/declutter/wanted", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/wanted")>()),
  fetchMyWanted: async () => mine.rows,
  fetchWantedNear: async () => [],
  fetchWantedFromAlert: async () => null,
}));

const { WantedView } = await import("@/components/declutter/DeclutterWantedViews");
const { byWords } = await import("@/components/declutter/wantedCardWords");
const { en } = await import("@/lib/i18n/en");

const reply = (over: Partial<WantedReply>): WantedReply => ({
  offer_id: "11111111-1111-4111-8111-111111111111", item_id: "i1", item_title: "Oak dresser", seller_name: "Sam S.", amount_cents: 3000,
  status: "open", awaiting: "buyer", created_at: "2026-12-01", paid: false, checkout_by: null,
  respond_by: new Date(Date.now() + 3 * 3_600_000).toISOString(), ...over,
});
const post = (over: Partial<WantedPost> = {}): WantedPost => ({
  id: "w9", what: "Dresser", category: "furniture", max_price_cents: 4000, radius_miles: 10, status: "open",
  expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString(), created_at: "2026-12-01", matches: [], public: true,
  photo_paths: [], replies: [], ...over,
});
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={["/declutter?tab=wanted"]}><WantedView /></MemoryRouter>
  </QueryClientProvider>,
);
const read = (p: string) => readFileSync(resolve(__dirname, "../../../", p), "utf8");

beforeEach(() => {
  mine.rows = [];
  origin.value = { status: "ready", lat: 30, lng: -92, source: "device", approximate: false };
  origin.asked = false;
  origin.canAskAgain = false;
});

describe("Q5-33", () => {
  it("DEC-434 FTU-1316 Answer in Buying and Check out open the offer they are about", async () => {
    mine.rows = [post({ replies: [reply({}), reply({ offer_id: "22222222-2222-4222-8222-222222222222", item_id: "i2", status: "accepted", awaiting: "seller", checkout_by: "2026-12-20T18:00:00Z" })] })];
    const { container } = open();
    await waitFor(() => expect(container.querySelector("[data-wanted-post]")).not.toBeNull());
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/declutter?tab=buying&offer=11111111-1111-4111-8111-111111111111");
    expect(hrefs).toContain("/declutter?tab=buying&offer=22222222-2222-4222-8222-222222222222");
    expect(hrefs).not.toContain("/declutter?tab=buying");
  });

  it("DEC-441 the measured-from line sits under the chips, and the label says how far you'd go", async () => {
    mine.rows = [post()];
    const { container } = open();
    fireEvent.click(await screen.findByRole("button", { name: en["dsl.wh.post"] }));
    const where = await waitFor(() => { const w = container.ownerDocument.querySelector("[data-wanted-where]"); if (!w) throw new Error("no"); return w; });
    const chips = container.ownerDocument.querySelector("[data-wanted-within]")!;
    expect(chips.compareDocumentPosition(where) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(en["dsl.w.within"]).toBe("How far you'd go");
  });

  it("DEC-443 one skeleton while the area is pending, not three status lines", () => {
    origin.value = { status: "pending" };
    const { container } = open();
    expect(container.querySelector("[data-declutter-tab-bones]")).not.toBeNull();
    expect(container.textContent).not.toContain(en["dsl.wh.findingArea"]);
    expect(read("src/components/declutter/DeclutterWantedReplies.tsx")).toContain("data-wanted-near-bones");
  });

  it("DEC-444 the counts are 14px bold and the empty lines 13px, with the reply split over two lines", async () => {
    mine.rows = [post({ replies: [reply({})], matches: [{ id: "m1", title: "Pine chair", price_cents: 1000 }] })];
    const { container } = open();
    await waitFor(() => expect(container.querySelector("[data-wanted-reply]")).not.toBeNull());
    const row = container.querySelector("[data-wanted-reply]")!;
    expect(row.querySelector("a")!.className).toContain("text-ds-15");
    const meta = row.querySelector("[data-wanted-reply-meta]")!;
    expect(meta.className).toContain("text-ds-13");
    expect(meta.textContent).toContain("Sam S.");
    expect(container.querySelector("[data-wanted-replies] > p")!.className).toContain("text-ds-14");
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).not.toMatch(/className="text-xs/);
  });

  it("DEC-452 a voided reply says No longer available, never Ended", async () => {
    mine.rows = [post({ replies: [reply({ status: "voided" })] })];
    const { container } = open();
    await waitFor(() => expect(container.querySelector("[data-wanted-reply]")).not.toBeNull());
    expect(container.querySelector("[data-wanted-reply]")!.textContent).toContain("No longer available");
    expect(container.querySelector("[data-wanted-reply]")!.textContent).not.toContain("Ended");
    expect(read("src/lib/i18n/esDeclSell.ts")).toContain('"dsl.wv.ended": "Ya no está disponible"');
  });

  it("FTU-0728 FTU-1317 times are Central, say Today or Tomorrow, and drop :00", () => {
    const now = Date.parse("2026-12-10T16:00:00Z"); // 10 AM Central Thursday
    expect(byWords("2026-12-10T20:00:00Z", now)).toBe("Today 2 PM");
    expect(byWords("2026-12-11T21:30:00Z", now)).toBe("Tomorrow 3:30 PM");
    expect(byWords("2026-12-14T20:00:00Z", now)).toBe("Mon 2 PM");
    // 11:30 PM Central on the 10th is already the 11th in UTC: still Today for a Central reader
    expect(byWords("2026-12-11T05:30:00Z", now)).toBe("Today 11:30 PM");
  });

  it("FTU-0730 FTU-1314 with no area, the button comes back as Try my location again", async () => {
    origin.value = { status: "none", zipOnFile: false };
    origin.asked = true;
    origin.canAskAgain = true;
    open();
    expect(await screen.findByRole("button", { name: "Try my location again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en["dsl.wh.addZip"] })).toBeInTheDocument();
  });

  it("FTU-1315 a new post with nothing yet says it once", async () => {
    mine.rows = [post()];
    const { container } = open();
    await waitFor(() => expect(container.querySelector("[data-wanted-post]")).not.toBeNull());
    expect(container.textContent).toContain(en["dsl.wv.waitingSellers"]);
    expect(container.textContent).not.toContain(en["dsl.wv.noOffers"]);
    expect(container.textContent).not.toContain(en["dsl.wv.noMatch"]);
  });

  it("FTU-1326 the Wanted form and I have this sheets close on phone Back", () => {
    expect(read("src/components/declutter/DeclutterWantedViews.tsx")).toMatch(/useCloseOnBack\(open, onClose\)/);
    expect(read("src/components/declutter/DeclutterWantedReplies.tsx")).toMatch(/useCloseOnBack\(!!post,/);
  });

  it("DEC-433 FTU-0733 no English word is left in the Wanted card or the I have this sheet", () => {
    const v = read("src/components/declutter/DeclutterWantedViews.tsx") + read("src/components/declutter/DeclutterWantedReplies.tsx");
    for (const w of ["No replies from sellers yet", "For sale now at or under", "Which of your listings", "Your price<", "Answered<"]) expect(v).not.toContain(w);
  });
});
