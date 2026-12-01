import { useEffect } from "react";

/**
 * Audit 12-1 #59: on a public page this header (Navbar, aria-label "Primary") sits INSIDE <main id="main-content">,
 * so the app's 'Skip to content' link (SkipToContent, href="#main-content") left the next Tab on 'Helpr home' again.
 * While the header is drawn inside <main>, the link moves focus to the page's title instead: the first shown <h1>
 * after the header, so the next Tab lands in the page. Signed-in pages (no header in <main>) keep the plain jump.
 * Lives with the Navbar, not SkipToContent, so the boot chunk (App.tsx) gains nothing. Guard:
 * src/test/skipLinkPastPublicHeader1201.test.tsx.
 */
export function skipPastPublicHeader(e: MouseEvent): void {
  if (!(e.target instanceof Element) || !e.target.closest("a[data-skip-link]")) return;
  const nav = document.getElementById("main-content")?.querySelector('nav[aria-label="Primary"]');
  if (!nav) return;
  const title = [...document.querySelectorAll<HTMLElement>("#main-content h1")].find(
    (h) => nav.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING && h.getClientRects().length > 0,
  );
  if (!title) return;
  e.preventDefault();
  if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1");
  title.focus();
}

export function usePublicHeaderSkipLink(): void {
  useEffect(() => {
    document.addEventListener("click", skipPastPublicHeader);
    return () => document.removeEventListener("click", skipPastPublicHeader);
  }, []);
}
