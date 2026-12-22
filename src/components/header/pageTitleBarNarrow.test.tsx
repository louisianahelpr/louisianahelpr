/**
 * FTU-1791 (audit 12-21): on the desktop site a narrow page (Sell an item) had its title at the bar's far left while its
 * form sat centered. The bar's title row starts where the page's column starts; a full-width page's row is untouched.
 *
 * @mutate src/components/header/PageTitleBar.tsx | titleHidden={titleHidden} inset={inset} | titleHidden={titleHidden}
 * @mutate src/components/header/PageTitleBar.tsx | window.addEventListener("resize", measure); | void 0;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PageTitleBar, registerDesktopTitleSlot } from "./PageTitleBar";

vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => true }));

let bar: HTMLDivElement;
let columnLeft = 556;
beforeEach(() => {
  columnLeft = 556;
  bar = document.createElement("div");
  document.body.appendChild(bar);
  registerDesktopTitleSlot(bar);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { left: this.hasAttribute("data-app-page-narrow") ? columnLeft : 280 } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  act(() => registerDesktopTitleSlot(null));
  bar.remove();
});

const row = () => bar.querySelector<HTMLElement>("[data-page-title-row]")!;
const page = (narrow: boolean) => (
  <MemoryRouter>
    <div {...(narrow ? { "data-app-page-narrow": "" } : {})}>
      <PageTitleBar title="Sell an item" back={{ onBack: () => {} }} phone={<span />} />
    </div>
  </MemoryRouter>
);

describe("the desktop title sits in a narrow page's column", () => {
  it("the bar's row starts at the column's left edge, and follows it when the window changes", () => {
    render(page(true));
    expect(row().style.paddingLeft).toBe("276px");
    columnLeft = 400;
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(row().style.paddingLeft).toBe("120px");
    // Never pulled left of the bar.
    columnLeft = 200;
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(row().style.paddingLeft).toBe("");
  });

  it("a full-width page's row is untouched", () => {
    render(page(false));
    expect(row().style.paddingLeft).toBe("");
  });
});
