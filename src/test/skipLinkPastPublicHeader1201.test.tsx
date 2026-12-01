/**
 * Audit 12-1 #59: on a public page (gift guides, /holidays, fun tools) the site header sits inside
 * <main id="main-content">, so 'Skip to content' left the next Tab on 'Helpr home'. The link now moves focus to the
 * page's title after that header. A signed-in page (no header in <main>) keeps the plain jump.
 *
 * The fix lives with the Navbar (a lazy chunk), not SkipToContent (App.tsx, the boot chunk).
 *
 * @mutate src/components/navbar/usePublicHeaderSkipLink.ts |   title.focus(); |   void title;
 * @mutate src/components/Navbar.tsx |   usePublicHeaderSkipLink(); |   void usePublicHeaderSkipLink;
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SkipToContent } from "@/components/SkipToContent";
import { usePublicHeaderSkipLink } from "@/components/navbar/usePublicHeaderSkipLink";
import { blankComments } from "@/test/helpers/blankNonCode";

function Header() {
  usePublicHeaderSkipLink();
  return <nav aria-label="Primary"><a href="/">Helpr home</a></nav>;
}

function page(withHeader: boolean) {
  return render(
    <>
      <SkipToContent />
      <main id="main-content">
        {withHeader && (
          <Header />
        )}
        <h1 hidden>Hidden title</h1>
        <header><h1>Gifts for Her</h1></header>
        <a href="/x">First gift</a>
      </main>
    </>,
  );
}

describe("#59: Skip to content skips the public header", () => {
  beforeEach(() => {
    // jsdom lays nothing out: count every element as shown except a [hidden] one.
    vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
      return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("a public page: focus goes to the page's title after the header", () => {
    page(true);
    const link = document.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    expect(link).not.toBeNull();
    const notPrevented = fireEvent.click(link);
    const title = screen.getByRole("heading", { name: "Gifts for Her" });
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(notPrevented).toBe(false);
  });

  it("a signed-in page (no header in <main>): the plain jump, nothing focused by the link", () => {
    page(false);
    const link = document.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByRole("heading", { name: "Gifts for Her" }));
  });

  it("the Navbar (the public header) runs it, and the boot chunk's SkipToContent stays a plain link", () => {
    const read = (f: string) => blankComments(readFileSync(join(__dirname, "..", "..", f), "utf8"));
    expect(read("src/components/Navbar.tsx")).toMatch(/\n {2}usePublicHeaderSkipLink\(\);\n\n {2}if \(railOwnsNav\) return null;/);
    expect(read("src/components/SkipToContent.tsx")).not.toContain("onClick");
  });
});
