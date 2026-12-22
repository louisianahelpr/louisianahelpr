/**
 * SHO-517 (owner-approved, 2026-12-22): "Suggest a category" in the shop editor is on for everyone when Shops opens.
 * It follows the `shops` switch, not the testers-only `suggest_category` one, on the screen and on the server.
 *
 * @mutate src/components/SuggestCategory.tsx |   const on = area === "shops" ? shopsOn : suggestOn; |   const on = suggestOn;
 * @mutate supabase/migrations/20261222200309_sho517_suggest_a_shop_category.sql |     PERFORM public.require_feature('shops'); |     PERFORM public.require_feature('suggest_category');
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let open: string[] = [];
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => open.includes(key) }));

const { SuggestCategory } = await import("@/components/SuggestCategory");

afterEach(cleanup);
const shown = (area: "shops" | "jobs" | "declutter") => {
  const { container } = render(<SuggestCategory area={area} />);
  const text = container.textContent ?? "";
  cleanup();
  return text;
};

describe("Suggest a category follows Shops (SHO-517)", () => {
  it("shows in Shops once Shops is open, with the testers-only switch closed", () => {
    open = ["shops"];
    expect(shown("shops")).toMatch(/Suggest a category/);
  });

  it("opening Shops does not open it in Jobs or Declutter, and it stays hidden while Shops is closed", () => {
    open = ["shops"];
    expect(shown("jobs")).toBe("");
    expect(shown("declutter")).toBe("");
    open = ["suggest_category"];
    expect(shown("shops")).toBe("");
    expect(shown("jobs")).toMatch(/Suggest a category/);
  });

  it("the server reads the Shops switch for a shop suggestion, and no switch is flipped", () => {
    const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261222200309_sho517_suggest_a_shop_category.sql"), "utf8").replace(/\s+/g, " ");
    expect(sql).toContain("IF p_area = 'shops' THEN PERFORM public.require_feature('shops');");
    expect(sql).not.toMatch(/(UPDATE|INSERT INTO) public\.feature_switches/);
  });
});
