/**
 * Fix queue 12-03, packet Q3-07, V-229: the sell form's "Before you post" card no longer opens with the sales-tax
 * sentence. The four statements and the one checkbox stay as they are (attestItem records them; their wording is the
 * owner's, 2026-10-28 / 10-30); the tax sentence waits behind a "Why we ask" link. Real SellTaxBox, stubbed flow.
 *
 * @mutate src/components/declutter/SellFormParts.tsx |           {why && <p id="sell-tax-why" | {true && <p id="sell-tax-why"
 */
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SellTaxBox } from "@/components/declutter/SellFormParts";
import type { SellFlow } from "@/components/declutter/useSellFlowState";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";

function flow(free: boolean): SellFlow {
  return { attested: false, setAttested: () => {}, form: { free } } as unknown as SellFlow;
}
const card = () => document.querySelector("[data-sell-tax]") as HTMLElement;

describe("Q3-07 V-229 sell form check", () => {
  it("V-229: the card opens with its statements, not the sales-tax sentence; Why we ask shows it", () => {
    render(<SellTaxBox s={flow(false)} />);
    const taxLine = enSellForm["sf.taxLine"];
    expect(card().textContent).not.toContain(taxLine);
    // The heading, the statements and the checkbox are still there.
    expect(screen.getByText("Before you post, confirm it's yours")).toBeTruthy();
    expect(document.getElementById("sell-tax")).not.toBeNull();
    const why = screen.getByRole("button", { name: "Why we ask" });
    expect(why.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(why);
    expect(why.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById("sell-tax-why")?.textContent).toBe(taxLine);
    // The link comes after the statements, never above them.
    const statements = card().querySelector("[data-tax-statements]") as HTMLElement;
    expect(statements.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(why);
    expect(card().textContent).not.toContain(taxLine);
  });

  it("V-229: a free item has no tax line and no Why we ask link", () => {
    render(<SellTaxBox s={flow(true)} />);
    expect(screen.queryByRole("button", { name: "Why we ask" })).toBeNull();
    expect(card().textContent).not.toContain(enSellForm["sf.taxLine"]);
  });

  it("V-229: the link reads in Spanish too, with no em dash", () => {
    expect(enSellForm["sf.taxWhy"]).toBe("Why we ask");
    expect(esSellForm["sf.taxWhy"]).toBe("Por qué preguntamos");
    expect(esSellForm["sf.taxWhy"]).not.toContain("—");
  });
});
