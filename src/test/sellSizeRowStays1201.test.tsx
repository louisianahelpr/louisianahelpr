/**
 * Audit 12-1 #34 (Medium, declutter-seller): on /declutter/sell, tapping a Size chip hid the whole Size row, so the
 * chosen size showed nowhere and a wrong tap could not be changed before posting. The row now stays after the seller's
 * own pick, showing the size. Since Q4-56 (DEC-321 / FTU-1769) it also stays when the photo tool answered the size,
 * marked as our guess, since the size sets the delivery price.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | const sizeRow = busy ? null : ( | const sizeRow = busy \|\| ai.state.status === "done" ? null : (
 */
import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SellSummaryCard } from "@/components/declutter/SellSummaryCard";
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

const flow = (sizePicked: boolean, aiDone: boolean): Flow =>
  ({
    form: { title: "Oak chair", free: false, price: "20", category: "furniture", conditionStars: 4, description: "", deliverySize: "large" },
    set: vi.fn(),
    ai: { state: aiDone ? { status: "done", draft: null } : { status: "idle" } },
    hintAt: null,
    priceCents: 2000,
    sizeKnown: sizePicked || aiDone,
    sizePicked,
    setSizePicked: vi.fn(),
    tradesWanted: false,
    setTradesWanted: vi.fn(),
    held: [],
    photoCount: 0,
    categoryKnown: false,
  }) as unknown as Flow;

const mount = (sizePicked: boolean, aiDone: boolean, open: Parameters<typeof SellSummaryCard>[0]["open"] = null, extra: Partial<Flow> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SellSummaryCard s={{ ...flow(sizePicked, aiDone), ...extra } as Flow} open={open} setOpen={() => {}} priceExtras={null} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const sizeRow = (c: HTMLElement) => c.querySelector("#sell-row-size-title");

describe("the sell form's Size row after a pick (audit 12-1 #34)", () => {
  it("not picked yet: the row asks for the size", () => {
    const { container } = mount(false, false);
    expect(sizeRow(container)).not.toBeNull();
    // FTUD-223: no photo, no category, nothing read yet, so nothing was guessed: "Add a size", never "our guess".
    expect(container.querySelector('[data-summary-row="size"] [data-summary-value]')?.textContent).toBe("Add a size");
    expect(container.textContent).not.toContain("our guess");
  });

  it("the seller picked Large: the row stays and shows it, so it can be changed", () => {
    const { container } = mount(true, false);
    expect(sizeRow(container)).not.toBeNull();
    expect(container.textContent).toContain("Large (needs a truck)");
  });

  it("the photo tool answered the size and the seller never picked: the row shows it as our guess (DEC-321)", () => {
    const { container } = mount(false, true);
    expect(container.querySelector("[data-sell-summary]")).not.toBeNull();
    expect(sizeRow(container)).not.toBeNull();
    expect(container.textContent).toContain("Large (needs a truck), our guess");
  });

  // @mutate src/components/declutter/SellSummaryCard.tsx | labelHidden value={categoryKnown ? form.category : ""} onChange | labelHidden value={form.category} onChange
  it("FTUD-224: before the seller or the photo tool answers, the category picker shows nothing as chosen", () => {
    const { container } = mount(false, false, "category");
    expect([...container.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).filter((l) => /chosen/i.test(l ?? ""))).toEqual([]);
    cleanup();
    const known = mount(false, false, "category", { categoryKnown: true } as Partial<Flow>);
    expect([...known.container.querySelectorAll("[aria-label]")].some((e) => /Furniture chosen/.test(e.getAttribute("aria-label") ?? ""))).toBe(true);
  });

  it("FTUD-87: the open Size row tells the seller about Helpr delivery and why size sets its price", () => {
    // @mutate src/components/declutter/SellSummaryCard.tsx | {!form.free && <p className="text-ds-13 text-muted-foreground" data-size-explainer=""> | {false && <p className="text-ds-13 text-muted-foreground" data-size-explainer="">
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <SellSummaryCard s={flow(true, false)} open="size" setOpen={() => {}} priceExtras={null} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(container.querySelector("[data-size-explainer]")?.textContent).toBe(
      "Buyers can also choose Helpr delivery. A driver picks it up during your pickup times. Size sets the delivery price ($5 small, $50 large).");
  });
});
