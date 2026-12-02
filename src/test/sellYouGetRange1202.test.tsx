/**
 * Polish 12-2 #138 (Declutter posting, Price row): with a price outside $1 to $1,000 the "You get if it sells today"
 * line still showed under the red "Set a price between $1 and $1,000" (for example "$0.50"). It now shows only for a
 * price that can be posted (sellForm.ts priceCanPost, formProblem's range), on the new-listing card and the saved
 * draft's price step alike.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | {!form.free && priceCanPost(priceCents) && <SellYouGet | {!form.free && !!priceCents && <SellYouGet
 * @mutate src/components/declutter/sellForm.ts | cents !== null && cents >= 100 && cents <= 100_000; | cents !== null && cents > 0;
 * @mutate src/components/declutter/DeclutterSellView.tsx | {step === 3 && priceCanPost(priceCents) && ( | {step === 3 && priceCents && (
 */
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SellSummaryCard } from "@/components/declutter/SellSummaryCard";
import { priceCanPost } from "@/components/declutter/sellForm";
import { dollarsToCents } from "@/lib/declutter/money";
import { blankComments } from "./helpers/blankNonCode";
import "@/lib/i18n/enDeclutter";

/** Every table read answers empty; every RPC answers null. */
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

type Flow = Parameters<typeof SellSummaryCard>[0]["s"];

const flow = (price: string): Flow =>
  ({
    form: { title: "Oak chair", free: false, price, category: "furniture", conditionStars: 4, description: "", deliverySize: "large" },
    set: vi.fn(),
    ai: { state: { status: "idle" } },
    hintAt: null,
    priceCents: dollarsToCents(price),
    sizeKnown: true,
    sizePicked: true,
    setSizePicked: vi.fn(),
    tradesWanted: false,
    setTradesWanted: vi.fn(),
  }) as unknown as Flow;

const mount = (price: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SellSummaryCard s={flow(price)} open={null} setOpen={() => {}} priceExtras={null} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe("You get shows only for a price that can be posted (polish 12-2 #138)", () => {
  it("$0.50 and $100,000 (outside $1 to $1,000): no You get line", () => {
    for (const price of ["0.5", "100000", "1000.01"]) {
      const { container, unmount } = mount(price);
      expect(container.querySelector("[data-sell-summary]"), price).not.toBeNull();
      expect(container.querySelector("[data-sell-keep]"), price).toBeNull();
      unmount();
    }
  });

  it("$20, $1 and $1,000: the line shows with the price", () => {
    for (const [price, words] of [["20", "$20"], ["1", "$1"], ["1000", "$1"]] as const) {
      const { container, unmount } = mount(price);
      const line = container.querySelector("[data-sell-keep]");
      expect(line, price).not.toBeNull();
      expect(line?.textContent, price).toContain("You get if it sells today");
      expect(line?.textContent, price).toContain(words);
      unmount();
    }
  });

  it("priceCanPost is formProblem's range, and the saved draft's price step uses it too", () => {
    expect([null, 50, 99, 100, 2000, 100_000, 100_001].map(priceCanPost)).toEqual([false, false, false, true, true, true, false]);
    const view = blankComments(readFileSync("src/components/declutter/DeclutterSellView.tsx", "utf8"));
    const calls = view.match(/<SellYouGet\b/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(view).toContain("{step === 3 && priceCanPost(priceCents) && (");
  });
});
