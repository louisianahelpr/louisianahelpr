/**
 * FTU-1696: a new listing asks for the owner's six; offers, trades, size and the settings rows sit in one closed
 * "More options" row that says what it holds, and it opens by itself when something inside it needs an answer.
 * The price drops are said with the price.
 *
 * @mutate src/components/declutter/SellMoreOptions.tsx | if (forceOpen) setOpen(true); | void forceOpen;
 * @mutate src/components/declutter/SellMoreOptions.tsx | hidden={!open} | hidden={false}
 * @mutate src/components/declutter/SellSummaryCard.tsx | !!problems?.size \|\| !!moreProblem | !!problems?.size
 * @mutate src/components/declutter/SellingSettingsRows.tsx | {control ?? (firstSale ? null : ( | {(firstSale ? null : (
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SellDropsLine } from "@/components/declutter/SellingSettingsRows";
import { SellSummaryCard } from "@/components/declutter/SellSummaryCard";

vi.mock("@/integrations/supabase/client", () => {
  const empty = { data: [], error: null, count: 0 };
  const builder = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, k) => (k === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(empty).then(ok) : () => builder()),
      apply: () => builder(),
    });
  return {
    supabase: {
      from: () => builder(),
      rpc: async () => ({ data: null, error: null }),
      auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    },
  };
});

type Props = Parameters<typeof SellSummaryCard>[0];

const flow = (extra: object = {}): Props["s"] =>
  ({
    form: { title: "Oak chair", free: false, price: "20", category: "furniture", conditionStars: 4, description: "", deliverySize: "small" },
    newListing: true,
    set: vi.fn(),
    ai: { state: { status: "idle" } },
    hintAt: null,
    priceCents: 2000,
    categoryKnown: true,
    conditionKnown: true,
    sizeKnown: true,
    setSizePicked: vi.fn(),
    offersWanted: true,
    setOffersWanted: vi.fn(),
    tradesWanted: false,
    setTradesWanted: vi.fn(),
    ways: ["porch"],
    ...extra,
  }) as unknown as Props["s"];

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (node: ReactNode) => <QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>;
const card = (extra: Partial<Props> = {}) => wrap(<SellSummaryCard s={flow()} open={null} setOpen={() => {}} priceExtras={null} settingsRows={<li>Porch pickup</li>} {...extra} />);
const button = () => screen.getByRole("button", { name: /^More options/ });

afterEach(cleanup);

describe("FTU-1696: everything past the six is in one closed row", () => {
  it("closed, it says what it holds and hides the switches; opened, they are there", () => {
    render(card());
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("[data-sell-more-summary]")?.textContent).toMatch(/offers.* · .*trades.* · .*Small \(fits in a car\)/i);
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("Porch pickup")).not.toBeVisible();
    fireEvent.click(button());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("switch").map((s) => s.id)).toEqual(["sell-offers", "sell-trades"]);
    expect(screen.getByText("Porch pickup")).toBeVisible();
    fireEvent.click(button());
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("opens by itself when a row inside it blocks Post", () => {
    const { rerender } = render(card());
    expect(button().getAttribute("aria-expanded")).toBe("false");
    rerender(card({ moreProblem: true }));
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Porch pickup")).toBeVisible();
  });

  it("a saved draft has no More options row: its size is in sight as before", () => {
    render(card({ s: flow({ newListing: false }) }));
    expect(document.querySelector("[data-sell-more]")).toBeNull();
    expect(document.querySelector('[data-summary-row="size"]')).toBeVisible();
  });
});

describe("FTU-1696: the price drops are said with the price", () => {
  it("a seller with saved settings gets Change; a starting seller gets the switch instead", () => {
    const { rerender } = render(wrap(<SellDropsLine value="Lowers 5% each evening" firstSale={false} changeTo="/declutter/settings?from=sell" />));
    expect(screen.getByText("Lowers 5% each evening")).toBeVisible();
    expect(screen.getByRole("link", { name: "Change your price drops" }).getAttribute("href")).toBe("/declutter/settings?from=sell");
    rerender(wrap(<SellDropsLine value="Off" firstSale changeTo="/declutter/settings?from=sell" control={<input type="checkbox" aria-label="drops" />} />));
    expect(screen.getByRole("checkbox", { name: "drops" })).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
