/**
 * Audit 12-1 #59: on a public page (gift guides, /holidays, fun tools) the site header sits inside
 * <main id="main-content">, so 'Skip to content' left the next Tab on 'Helpr home'. The link now moves focus to the
 * page's title after that header. A signed-in page (no header in <main>) keeps the plain jump.
 *
 * The handler is its own lazy chunk (publicHeaderSkip.ts) that the Navbar loads after it draws, so neither the boot
 * chunk (SkipToContent, App.tsx) nor the home page's first screen carries it. The focused title draws no ring.
 *
 * @mutate src/components/navbar/publicHeaderSkip.ts |   title.focus(); |   void title;
 * @mutate src/components/navbar/publicHeaderSkip.ts |   title.style.outline = "none"; |   void 0;
 * @mutate src/components/navbar/usePublicHeaderSkipLink.ts |         if (on && m) stop = m.attachSkipPastPublicHeader(); |         void m;
 * @mutate src/components/Navbar.tsx |   usePublicHeaderSkipLink(); |   void usePublicHeaderSkipLink;
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("a public page: focus goes to the page's title after the header, with no focus ring on it", async () => {
    page(true);
    const link = document.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    expect(link).not.toBeNull();
    const title = screen.getByRole("heading", { name: "Gifts for Her" });
    // The handler arrives in its own chunk after the header draws.
    await waitFor(() => {
      expect(fireEvent.click(link)).toBe(false);
      expect(document.activeElement).toBe(title);
    });
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(title.style.outline).toBe("none");
    // Once focus moves on, the title's own look is back.
    title.blur();
    expect(title.style.outline).toBe("");
  });

  it("a signed-in page (no header in <main>): the plain jump, nothing focused by the link", async () => {
    page(false);
    await import("@/components/navbar/publicHeaderSkip");
    await new Promise((r) => setTimeout(r, 0));
    const link = document.querySelector<HTMLAnchorElement>("[data-skip-link]")!;
    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByRole("heading", { name: "Gifts for Her" }));
  });

  it("the Navbar (the public header) runs it, and the boot chunk's SkipToContent stays a plain link", () => {
    const read = (f: string) => blankComments(readFileSync(join(__dirname, "..", "..", f), "utf8"));
    expect(read("src/components/Navbar.tsx")).toMatch(/\n {2}usePublicHeaderSkipLink\(\);\n\n {2}if \(railOwnsNav\) return null;/);
    expect(read("src/components/SkipToContent.tsx")).not.toContain("onClick");
    // The handler is a dynamic import, never a static one (it would join '/'s first screen with the Navbar).
    const hook = read("src/components/navbar/usePublicHeaderSkipLink.ts");
    expect(hook).toContain('import("./publicHeaderSkip")');
    expect(hook).not.toMatch(/from\s+["']\.\/publicHeaderSkip["']/);
  });
});
