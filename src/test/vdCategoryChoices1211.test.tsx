/**
 * VD-1 (owner 12-11, Vinted vs Declutter item 1): the photo tool's category is a guess. The sell form's Category row
 * says "our guess" (like the Size row) until the seller picks or confirms one, and when the tool gave more than one
 * category the 2-3 choices sit under the row, one tap to confirm. The edge function keeps at most 3 real, distinct
 * categories, the best guess first.
 *
 * @mutate src/components/declutter/SellSummaryCard.tsx | ${catGuess ? t("sf.catGuess") : ""} | 
 * @mutate src/components/declutter/SellSummaryCard.tsx | catChoices.length >= 2 && open !== "category" | false
 * @mutate supabase/functions/declutter-ai-draft/sanitize.ts | if (categories.length >= MAX_CATEGORY_CHOICES) break; | 
 */
import { fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SellSummaryCard } from "@/components/declutter/SellSummaryCard";
import { sanitizeDraft } from "../../supabase/functions/declutter-ai-draft/sanitize";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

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

const flow = (categoryPicked: boolean, categories: string[] | undefined, set = vi.fn(), setCategoryPicked = vi.fn()): Flow =>
  ({
    form: { title: "Sand art kit", free: false, price: "8", category: "crafts_hobbies", conditionStars: 4, description: "", deliverySize: "small" },
    set,
    ai: { state: { status: "done", draft: { title: "Sand art kit", description: "", category: "crafts_hobbies", categories, deliverySize: "small", conditionStars: 4, flagged: false } } },
    hintAt: null,
    priceCents: 800,
    sizeKnown: true,
    sizePicked: true,
    setSizePicked: vi.fn(),
    categoryKnown: true,
    setCategoryKnown: vi.fn(),
    categoryPicked,
    setCategoryPicked,
    conditionKnown: true,
    setConditionKnown: vi.fn(),
    tradesWanted: false,
    setTradesWanted: vi.fn(),
  }) as unknown as Flow;

const mount = (s: Flow) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SellSummaryCard s={s} open={null} setOpen={() => {}} priceExtras={null} />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const catValue = (c: HTMLElement) => c.querySelector('[data-summary-row="category"] [data-summary-value]')?.textContent ?? "";

describe("VD-1: the photo tool's category is a guess with 2-3 choices", () => {
  it("the edge function keeps up to 3 real, distinct categories, best guess first", () => {
    const d = sanitizeDraft({ title: "Sand art kit", category: "crafts_hobbies", other_categories: ["toys_games", "crafts_hobbies", "weapons", "other", "baby_kids", "kitchen"], possibly_banned: false });
    expect(d?.categories).toEqual(["crafts_hobbies", "toys_games", "baby_kids"]);
    expect(sanitizeDraft({ title: "Lamp", category: "home_decor", possibly_banned: false })?.categories).toEqual(["home_decor"]);
  });

  it("not confirmed yet: the row says our guess and shows the choices", () => {
    setLang("en");
    const set = vi.fn();
    const setCategoryPicked = vi.fn();
    const { container, getByRole } = mount(flow(false, ["crafts_hobbies", "toys_games", "baby_kids"], set, setCategoryPicked));
    expect(catValue(container)).toBe("Crafts and hobbies, our guess");
    const choices = container.querySelector("[data-category-choices]");
    expect(choices?.textContent).toContain("Pick the one that fits best");
    expect(choices?.querySelectorAll("button")).toHaveLength(3);
    fireEvent.click(getByRole("radio", { name: "Toys and games" }));
    expect(set).toHaveBeenCalledWith("category", "toys_games");
    expect(setCategoryPicked).toHaveBeenCalledWith(true);
  });

  it("one guess only: the label, no choices", () => {
    setLang("en");
    const { container } = mount(flow(false, ["crafts_hobbies"]));
    expect(catValue(container)).toBe("Crafts and hobbies, our guess");
    expect(container.querySelector("[data-category-choices]")).toBeNull();
  });

  it("the seller picked: no label and no choices", () => {
    setLang("en");
    const { container } = mount(flow(true, ["crafts_hobbies", "toys_games"]));
    expect(catValue(container)).toBe("Crafts and hobbies");
    expect(container.querySelector("[data-category-choices]")).toBeNull();
  });

  it("in Spanish too", async () => {
    setLang("es");
    await ensureLangLoaded();
    const { container } = mount(flow(false, ["crafts_hobbies", "toys_games"]));
    expect(catValue(container)).toContain(", calculado por nosotros");
    expect(container.querySelector("[data-category-choices]")?.textContent).toContain("Elige la que mejor encaja");
    setLang("en");
  });
});
