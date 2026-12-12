/**
 * SS-5 (saved audit 10-30): a hearted Declutter item can be found again. Buying lists "Watching" (each row opens its
 * item page), and a new heart's toast says where it went, with a way there.
 *
 * @mutate src/components/declutter/DeclutterBuyingViews.tsx |       <WatchingList /> |       {null}
 * A3-98 (audit 7, 11-01): one word, "Save", for keeping something for later in both sections (Jobs' "Save job").
 * @mutate src/components/declutter/DeclutterWatching.tsx | <h2 className="text-base font-semibold">{wordInLang("ip.saved", "Saved")}</h2> | <h2 className="text-base font-semibold">{wordInLang("ip.saved", "Watching")}</h2>
 * @mutate src/components/declutter/DeclutterWatching.tsx | aria-label={wordInLang("ip.saved", "Saved")} data-watching="" | aria-label={wordInLang("ip.saved", "Watching")} data-watching=""
 * @mutate src/lib/i18n/enDeclBrowse.ts | Find it under Buying › Saved. | Find it under Buying › Watching.
 * @mutate src/components/declutter/DeclutterItemCard.tsx | : t("decl.card.save", { title: displayTitle(item.title) })} | : `Watch ${displayTitle(item.title)}`}
 * @mutate src/components/declutter/DeclutterItemView.tsx | : t("decl.item.save")} | : "Watch this item"}
 * @mutate src/components/declutter/DeclutterWatching.tsx |   if (item.status === "reserved") return wordInLang("ip.heldForOther", "On hold for another buyer"); |   if (item.status === "reserved") return wordInLang("ip.notForSale", "No longer for sale");
 * @mutate src/components/declutter/DeclutterWatching.tsx |   const gone = goneLine(list.length - rows.length); |   const gone = null;
 * @mutate src/components/declutter/useWatchToggle.ts |       if (on) onWatched?.(); |       if (!on) onWatched?.();
 * @mutate src/components/declutter/DeclutterItemView.tsx | useWatchToggle(user?.id, () => toastWatching(navigate), saveFromLink); | useWatchToggle(user?.id, undefined, saveFromLink);
 * @mutate src/components/declutter/DeclutterBrowseView.tsx | useWatchToggle(userId, () => toastWatching(navigate)); | useWatchToggle(userId);
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = { ids: new Set<string>(), items: [] as unknown[], toasts: [] as unknown[][], cart: [] as unknown[] };

vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => { state.toasts.push(a); }, { error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("@/lib/declutter/api", () => ({
  fetchWatching: async () => state.ids,
  fetchWatchedItems: async () => state.items,
  fetchMyCart: async () => state.cart,
  fetchWatchGone: async () => [],
  respondOffer: async () => undefined,
}));

import { WatchingList, goneLine, watchedLine } from "./DeclutterWatching";
import { toastWatching } from "./declutterLightActions";

const item = (id: string, title: string, status: string, cents: number) => ({ id, title, status, current_price_cents: cents });

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><WatchingList /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  state.ids = new Set(["a", "b", "c", "d"]);
  state.items = [item("b", "Oak dresser", "reserved", 4000), item("a", "Blue lamp", "live", 1999), item("c", "Free crib", "live", 0)];
  state.toasts = [];
  state.cart = [];
});

describe("Watching under Buying (SS-5)", () => {
  it("lists every hearted item, live first, each opening its item page, and counts the ones no longer listed", async () => {
    show();
    const section = await screen.findByRole("region", { name: "Saved" });
    expect(within(section).getByRole("heading", { name: "Saved" })).toBeInTheDocument();
    // VD2 item 2 (owner 12-12): the "See similar" links are not rows; the rows are the item links.
    const rows = within(section).getAllByRole("link").filter((a) => a.hasAttribute("data-watching-row"));
    expect(rows.length).toBeGreaterThan(2);
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/declutter/item/a", "/declutter/item/c", "/declutter/item/b"]);
    // Owner 11-27 ("One price, fee included"): $19.99 shows as the buyer total, $21.69.
    expect(rows[0]).toHaveTextContent("Blue lamp$21.69");
    expect(rows[1]).toHaveTextContent("Free crib" + "Free");
    expect(rows[2]).toHaveTextContent("Oak dresserOn hold for another buyer");
    expect(within(section).getByText("1 item you saved is no longer listed.")).toBeInTheDocument();
  });

  // Audit 11-20 night #12: the buyer's own hold read "On hold for another buyer" under Saved.
  // @mutate src/components/declutter/DeclutterWatching.tsx | {watchedLine(item, !!myHoldOn(cart.data, item.id))}</span> | {watchedLine(item)}</span>
  it("says the hold is the buyer's own when their cart holds the item", async () => {
    state.cart = [{ item_id: "b", my_side: "buyer", status: "in_cart" }];
    show();
    const section = await screen.findByRole("region", { name: "Saved" });
    expect(await within(section).findByText("On hold for you. Check out")).toBeInTheDocument();
    expect(within(section).queryByText("On hold for another buyer")).toBeNull();
    expect(watchedLine({ status: "reserved", current_price_cents: 4000 }, true)).toBe("On hold for you. Check out");
    expect(watchedLine({ status: "reserved", current_price_cents: 4000 })).toBe("On hold for another buyer");
  });

  it("shows nothing with no hearts", async () => {
    state.ids = new Set();
    const { container } = show();
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it("row words and the gone line", () => {
    expect(watchedLine({ status: "sold", current_price_cents: 500 })).toBe("No longer for sale");
    expect(goneLine(0)).toBeNull();
    expect(goneLine(2)).toBe("2 items you saved are no longer listed.");
  });

  it("the toast says where the item went and opens Buying", () => {
    const go = vi.fn();
    toastWatching(go);
    expect(state.toasts[0][0]).toBe("Saved. Find it under Buying › Saved. The seller may send you a lower price.");
    const opts = state.toasts[0][1] as { action: { label: string; onClick: () => void } };
    expect(opts.action.label).toBe("See it");
    opts.action.onClick();
    expect(go).toHaveBeenCalledWith("/declutter?tab=buying#declutter-saved");
  });

  it("Buying shows the list, and a heart turned ON (item page and Browse) shows the toast", () => {
    const mine = blankComments(readFileSync("src/components/declutter/DeclutterBuyingViews.tsx", "utf8"));
    expect(mine).toContain("<WatchingList />");
    const page = blankComments(readFileSync("src/components/declutter/DeclutterItemView.tsx", "utf8"));
    expect(page).toContain("useWatchToggle(user?.id, () => toastWatching(navigate), saveFromLink);");
    const browse = blankComments(readFileSync("src/components/declutter/DeclutterBrowseView.tsx", "utf8"));
    expect(browse).toContain("useWatchToggle(userId, () => toastWatching(navigate));");
    // Q2018: the shared heart hook calls the toast only for a heart turned ON, once the server says yes.
    const hook = blankComments(readFileSync("src/components/declutter/useWatchToggle.ts", "utf8"));
    expect(hook).toContain("if (on) onWatched?.();");
  });

  it("A3-98: the heart is named Save, on the card and on the item page", () => {
    // The card's heart (ItemCard) and the item page's control carry the one word the toast and the Saved list use.
    const card = blankComments(readFileSync("src/components/declutter/DeclutterItemCard.tsx", "utf8"));
    // Owner 11-07: the name may end ", saved by N" when the heart shows its count; the word stays Save.
    // F260q (11-11): the words come from the dictionary now; the card draws those keys, and the English says Save.
    expect(card).toContain('aria-label={`${save.on ? t("decl.card.unsave", { title: displayTitle(item.title) }) : t("decl.card.save", { title: displayTitle(item.title) })}');
    const en = readFileSync("src/lib/i18n/enDeclutter.ts", "utf8");
    expect(en).toContain('"decl.card.save": "Save {title}",');
    expect(en).toContain('"decl.card.unsave": "Remove {title} from saved",');
    const page = blankComments(readFileSync("src/components/declutter/DeclutterItemView.tsx", "utf8"));
    expect(page).toContain(': t("decl.item.save")}');
    expect(en).toContain('"decl.item.save": "Save this item",');
  });
});
