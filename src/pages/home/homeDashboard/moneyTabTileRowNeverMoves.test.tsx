/**
 * Q2706 (lead decision 11-05, owner may override): You > Money's tile row never appears late or collapses. The
 * live lab (prod, helper, 375, Fast 4G + 4x) measured CLS 0.41-0.51 there, 0.385 of it the tiles landing at the
 * top after their reads (~2.2 s). On that page the row now holds one tile's shape while the reads are out, and a
 * member with nothing coming or held sees "Coming to you $0.00". A failed read still draws nothing (never $0 on a
 * guess). Home's strip is unchanged: hidden at $0 (its own hold, B98).
 *
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   if (placement === "money" && money.pending && !money.coming && !money.held) return <MoneyTilesLoading />; |   if (false) return <MoneyTilesLoading />;
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   if (placement === "money" && !money.failed && !money.coming && !money.held && !stack) { |   if (placement === "money" && !money.coming && !money.held) {
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   if (placement === "money" && !money.failed && !money.coming && !money.held && !stack) { |   if (false) {
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { HomeMoneyTiles } from "./HomeMoneyTiles";
import { moneyTileHeightKnown } from "./MoneyTilesLoading";
import type { HomeMoney } from "./homeMoney";

vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));

const draw = (money: HomeMoney, placement: "main" | "money") =>
  render(<MemoryRouter><HomeMoneyTiles money={money} placement={placement} /></MemoryRouter>).container;

const COMING: HomeMoney["coming"] = { cents: 12_500, at: null, overdue: false, severalDates: false, hasPayoutAccount: true };

describe("You > Money's tile row holds its place", () => {
  it("holds a tile's shape while the reads are out", () => {
    const c = draw({ coming: null, held: null, pending: true }, "money");
    const row = c.querySelector('[data-home-money="money"][data-money-loading]');
    expect(row).not.toBeNull();
    expect(row!.getAttribute("aria-hidden")).toBe("true");
    // Three grey lines, and none of their words is ever drawn (Windows high contrast showed "$0,000.00" through a
    // transparent colour, 2026-12-28).
    // @mutate src/pages/home/homeDashboard/MoneyTilesLoading.tsx | <span className="invisible">$0,000.00</span> | $0,000.00
    const lines = [...row!.querySelectorAll("div > span")];
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.innerHTML).toMatch(/^<span class="invisible">[^<]+<\/span>$/);
  });

  it("shows Heading to your bank $0.00 when the reads answered with nothing (F266a: the stack's head)", () => {
    const c = draw({ coming: null, held: null, pending: false }, "money");
    const tile = c.querySelector('[data-money-tile="coming"]');
    expect(tile?.textContent).toContain("Heading to your bank");
    expect(tile?.textContent).toContain("$0.00");
    expect(tile?.textContent).toContain("Nothing heading to your bank yet");
  });

  // SPQ-26 (2026-12-28): Earned / Spent dropped 117 px when the amounts came, because the frame was one height for all.
  // @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |       ref={placement === "money" && !money.pending ? keepMoneyTileHeight : undefined} |
  // @mutate src/pages/home/homeDashboard/MoneyTilesLoading.tsx | style={held ? { minHeight: held } : undefined} |
  it("the next visit holds the height this member's own card had, and never a damaged one", () => {
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(178);
    draw({ coming: COMING, held: null, pending: false, stack: { waitingCents: 6600, disputeCents: 34170, inProgressCents: 124065 } } as HomeMoney, "money");
    height.mockRestore();
    const box = () => draw({ coming: null, held: null, pending: true }, "money").querySelector<HTMLElement>("[data-money-loading] > div")!;
    expect(box().style.minHeight).toBe("178px");
    localStorage.setItem("helpr_money_tile_h", "9000");
    expect(box().style.minHeight).toBe("");
    localStorage.removeItem("helpr_money_tile_h");
  });

  // @mutate src/components/profile/EarningsTab.tsx |   const holdSwitch = !cardHeightKnown && money.pending; |   const holdSwitch = false;
  // @mutate src/pages/home/homeDashboard/MoneyTilesLoading.tsx | lastMoneyTileHeight() !== null | true
  it("SPQ-26: on a device's first visit Earned / Spent is a grey bar until the amounts are in, so no tap lands wrong", () => {
    localStorage.removeItem("helpr_money_tile_h");
    expect(moneyTileHeightKnown()).toBe(false);
    localStorage.setItem("helpr_money_tile_h", "178");
    expect(moneyTileHeightKnown()).toBe(true);
    localStorage.removeItem("helpr_money_tile_h");
    const tab = readFileSync("src/components/profile/EarningsTab.tsx", "utf8");
    expect(tab).toContain("const holdSwitch = !cardHeightKnown && money.pending;");
    expect(tab).toMatch(/\{holdSwitch \? <Skeleton [^>]*\/> : <MoneyViewSwitcher value=\{view\} onChange=\{chooseView\} \/>\}/);
  });

  it("draws nothing on a failed read, never $0.00", () => {
    expect(draw({ coming: null, held: null, pending: false, failed: true }, "money").textContent).toBe("");
  });

  it("the real tiles once they are known", () => {
    const c = draw({ coming: COMING, held: null, pending: false }, "money");
    expect(c.querySelector('[data-money-tile="coming"]')?.textContent).toContain("$125.00");
    expect(c.querySelector("[data-money-loading]")).toBeNull();
  });

  it("Home's strip is unchanged: hidden while loading and at $0", () => {
    expect(draw({ coming: null, held: null, pending: true }, "main").textContent).toBe("");
    expect(draw({ coming: null, held: null, pending: false }, "main").textContent).toBe("");
  });

  it("useHomeMoney reports a failed read", () => {
    const src = readFileSync("src/pages/home/homeDashboard/homeMoney.ts", "utf8");
    expect(src).toContain("return { coming, held, ...(stack ? { stack } : {}), pending, failed };");
  });
});
