/**
 * FTUD M4 (Declutter first-time-user findings 12-11): single, bulk and moving sell screens. One block per finding id.
 *
 * @mutate src/lib/declutter/sellerDefaults.ts | export const SELLER_DEFAULTS: SellerDefaults = { keepUp: true, drops: false, | export const SELLER_DEFAULTS: SellerDefaults = { keepUp: true, drops: true,
 * @mutate src/components/declutter/SellAiDraft.tsx |     runId.current += 1; |     runId.current += 0;
 * @mutate src/components/declutter/DeclutterBunchPile.tsx | {showReason && <p className="text-ds-13 text-foreground" role="alert" data-bunch-not-sorted-reason="">{onPick ? t("lp.bp.byHand") : item.sortReason}</p>} | <p className="text-ds-13 text-foreground" role="alert" data-bunch-not-sorted-reason="">{onPick ? t("lp.bp.byHand") : item.sortReason}</p>
 * @mutate src/components/declutter/DeclutterPriceHint.tsx |     if (buyer \|\| place !== "near_you" \|\| !settled) return null; |     return null;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";
import { PICKUP_TIME_PRESETS, PickupTimesQuickChoice } from "@/components/declutter/DeclutterPickupTimes";
import { AI_SLOW_MS, SellAiDraftPanel, useSellAiDraft } from "@/components/declutter/SellAiDraft";
import { BunchPileCard } from "@/components/declutter/DeclutterBunchPile";
import { ReadingPhotos } from "@/components/declutter/SellProgress";
import { sortTimeLeftLine } from "@/lib/declutter/bunch";
import type { BunchItem } from "@/lib/declutter/bunch";
import PriceHint from "@/components/declutter/DeclutterPriceHint";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/lib/declutter/priceHint", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/priceHint")>()), fetchPriceHint: vi.fn(async () => null) }));

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../../..", p), "utf8"));
const enT = en as Record<string, string>;
const esT = es as Record<string, string>;

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("FTUD-85: price drops start off, asked as a plain yes/no", () => {
  it("a seller with nothing saved (first listing, setup, Sell several) starts with drops off", () => {
    expect(SELLER_DEFAULTS.drops).toBe(false);
    expect(code("src/components/declutter/BunchChoices.tsx")).toMatch(/drops: false,/);
  });
  it("the switch says what it does in plain words, EN and ES", () => {
    expect(enT["lp.dropsSwitch"]).toBe("Lower the price each night if it doesn't sell");
    expect(esT["lp.dropsSwitch"]).toBe("Bajar el precio cada noche si no se vende");
  });
});

describe("FTUD-86: pickup times are asked as a choice", () => {
  it("offers three choices, none chosen until tapped, and a tap gives its windows", () => {
    const onPick = vi.fn();
    render(<PickupTimesQuickChoice windows={PICKUP_TIME_PRESETS[2].windows} picked={false} onPick={onPick} />);
    expect(screen.getByText("When can buyers pick up?")).toBeTruthy();
    const chips = screen.getAllByRole("button");
    expect(chips.map((c) => c.textContent)).toEqual(["Weekday evenings", "Weekends", "Every evening"]);
    expect(chips.every((c) => c.getAttribute("aria-pressed") === "false")).toBe(true);
    fireEvent.click(screen.getByText("Weekends"));
    expect(onPick.mock.calls[0][0].map((w: { weekday: number }) => w.weekday).sort()).toEqual([0, 6]);
  });
  it("shows on the first-sale box, the setup screen and the Approve card, and the Approve times row is at the top", () => {
    for (const f of ["FirstSalePickup.tsx", "SellerSetup.tsx", "ApprovePickupTimes.tsx"]) expect(code(`src/components/declutter/${f}`)).toMatch(/<PickupTimesQuickChoice /);
    const card = code("src/components/declutter/ListedForYouCard.tsx");
    expect(card.indexOf("<ApprovePickupTimesRow")).toBeGreaterThan(0);
    expect(card.indexOf("<ApprovePickupTimesRow")).toBeLessThan(card.indexOf("{rows.map("));
  });
});

describe("FTUD-88: a guest who fills it in is not told we'll write it", () => {
  it("the note and button follow the choice", () => {
    expect(enT["sf.gu.selfNote"]).toBe("Fill in each line. You can post after a quick sign-up.");
    expect(esT["sf.gu.selfNote"]).toBeTruthy();
    expect(code("src/components/declutter/SellSummaryCard.tsx")).toMatch(/t\(selfFill \? "sf\.gu\.selfNote" : "sf\.gu\.aiNote2"\)/);
    expect(code("src/components/declutter/SellOneScreen.tsx")).toMatch(/!guestSelfFill \? "sf\.gu\.ctaWrite" : "sf\.gu\.cta"/);
  });
});

describe("FTUD-89: the AI draft never blocks Post", () => {
  it("says how long it usually takes, then that it is slow, and offers Skip", () => {
    vi.useFakeTimers();
    const onSkip = vi.fn();
    render(<SellAiDraftPanel state={{ status: "busy" }} onRun={() => {}} oneScreen onSkip={onSkip} />);
    expect(screen.getByText(/usually takes under 20 seconds/)).toBeTruthy();
    expect(document.querySelector("[data-ai-draft-slow]")).toBeNull();
    act(() => { vi.advanceTimersByTime(AI_SLOW_MS); });
    expect(document.querySelector("[data-ai-draft-slow]")?.textContent).toMatch(/Taking longer than usual/);
    fireEvent.click(screen.getByText("Skip, I'll fill it in"));
    expect(onSkip).toHaveBeenCalled();
  });
  it("skip stops the wait and a late answer does not overwrite the form", async () => {
    let answer: (d: unknown) => void = () => {};
    const ask = vi.fn(() => new Promise((r) => { answer = r; }));
    const setForm = vi.fn();
    const form = { title: "", description: "", category: "", condition: "", price: "", size: "" } as never;
    const { result } = renderHook(() => useSellAiDraft({ ask: ask as never, form, setForm, autoStart: true, photosAdded: 1 } as never));
    await waitFor(() => expect(result.current.state.status).toBe("busy"));
    act(() => { result.current.skip(); });
    expect(result.current.state.status).toBe("idle");
    await act(async () => { answer({ title: "Oak chair", description: "x", priceDollars: 20 }); await Promise.resolve(); });
    expect(setForm).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe("idle");
  });
  it("Post it now is offered while Post waits for the writer", () => {
    expect(code("src/components/declutter/SellOneScreen.tsx")).toMatch(/ai\.skip\(\); setPostWhenWritten\("setup"\)/);
  });
});

describe("FTUD-90: More ways to sell for guests, naming moving", () => {
  it("the link is not hidden from guests or by saved work", () => {
    const one = code("src/components/declutter/SellOneScreen.tsx");
    expect(one).not.toMatch(/!s\.keptWork\.restored && !s\.isGuest && \(/);
    expect(one).toMatch(/data-sell-more-ways=""/);
    expect(enT["sf.moreWays"]).toBe("More ways to sell");
    expect(enT["sf.moreWaysSub"]).toBe("Several things, moving out, or giving it away");
    expect(code("src/components/declutter/DeclutterSellChooser.tsx")).toMatch(/\(movingOut \|\| !user\) && <Link data-sell-choice="move"/);
  });
});

describe("FTUD-91: the moving sale date is required, one line, name folded", () => {
  it("no (optional) or No date warning; the date is checked on the moving page; one after-line", () => {
    const mv = code("src/components/declutter/DeclutterBunchMovingSale.tsx");
    expect(mv).not.toMatch(/lp\.mv\.optional|lp\.mv\.noDate|lp\.mv\.how"/);
    expect(mv).toMatch(/lp\.mv\.addName/);
    expect([code("src/components/declutter/DeclutterBunchView.tsx"), code("src/components/declutter/DeclutterBunchPhotosStep.tsx")].join("\n")).toMatch(/const dateAsked = !!moveDate \|\| \(moving && movingOpen\);/);
    expect(enT["lp.mv.after"]).toMatch(/unsold items stay listed, and we'll remind you/);
    expect(esT["lp.mv.after"]).toBeTruthy();
  });
});

describe("FTUD-92: the empty-card line names the real button", () => {
  it("EN and ES", () => {
    expect(enT["lp.bc.noWords"]).toContain(enT["lp.bc.writeForMe"]);
    expect(esT["lp.bc.noWords"]).toContain(esT["lp.bc.writeForMe"]);
  });
});

describe("FTUD-93: a sorting failure is said once", () => {
  const pile = { key: "p1", photoKeys: ["a", "b"], notSorted: true, sortReason: "We couldn't sort these 2 photos yet: busy" } as unknown as BunchItem;
  it("the pile card drops its reason while the top note shows", () => {
    render(<ul><BunchPileCard item={pile} urls={new Map()} busy={false} onSortAgain={() => {}} onOneItem={() => {}} onDrop={() => {}} showReason={false} /></ul>);
    expect(document.querySelector("[data-bunch-not-sorted-reason]")).toBeNull();
    cleanup();
    render(<ul><BunchPileCard item={pile} urls={new Map()} busy={false} onSortAgain={() => {}} onOneItem={() => {}} onDrop={() => {}} /></ul>);
    expect(document.querySelector("[data-bunch-not-sorted-reason]")).toBeTruthy();
  });
  it("the top note has Sort them all again", () => {
    expect([code("src/components/declutter/DeclutterBunchView.tsx"), code("src/components/declutter/DeclutterBunchPhotosStep.tsx")].join("\n")).toMatch(/data-bunch-sort-all="" onClick=\{\(\) => void onSortAllAgain\(\)\}/);
  });
});

describe("FTUD-94: reading photos says the time left", () => {
  it("About N minutes left", () => {
    expect(sortTimeLeftLine(0, 24)).toBe("About 2 minutes left.");
    render(<ReadingPhotos adding={null} sorting={{ done: 0, total: 24 }} found={0} left={sortTimeLeftLine(0, 24)} />);
    expect(document.querySelector("[data-reading-left]")?.textContent).toBe("About 2 minutes left.");
  });
});

describe("FTUD-95: haul-away on Your moving sale", () => {
  it("the card links to a pre-filled haul-away", () => {
    expect(code("src/components/declutter/YourMovingSaleCard.tsx")).toMatch(/<Link to=\{haulAwayPostJobPath\(haulIds\)\} data-your-moving-sale-haul="">\{t\("lp\.mv\.haul"\)\}/);
  });
});

describe("FTUD-97: a friend who isn't a member can be invited", () => {
  it("the picker offers an invite", () => {
    expect(enT["dsl.mgr.notMember"]).toBe("Not on Louisiana Helpr yet?");
    expect(esT["dsl.mgr.invite"]).toBeTruthy();
    expect(code("src/components/declutter/ManagerPanel.tsx")).toMatch(/shareNative\(\{ title: t\("dsl\.mgr\.inviteTitle"\)/);
  });
});

describe("FTUD-98: with no local range the seller gets a garage-sale guide", () => {
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
  it("seller: guide line; buyer: nothing", async () => {
    render(<PriceHint category="furniture" conditionStars={4} at={{ lat: 30, lng: -91 }} place="near_you" />, { wrapper: wrap });
    await waitFor(() => expect(document.querySelector("[data-price-guide]")?.textContent).toMatch(/quarter to a third/));
    cleanup();
    render(<PriceHint category="furniture" conditionStars={4} at={{ lat: 30, lng: -91 }} place="this_area" buyer />, { wrapper: wrap });
    await new Promise((r) => setTimeout(r, 20));
    expect(document.querySelector("[data-price-guide]")).toBeNull();
  });
});
