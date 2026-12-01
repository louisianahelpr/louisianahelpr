/**
 * Audit 12-1 #59: on a public page the site header (Navbar, aria-label "Primary") sits INSIDE <main id="main-content">,
 * so the app's 'Skip to content' link (SkipToContent, href="#main-content") left the next Tab on 'Helpr home' again.
 * While the header is drawn inside <main>, the link moves focus to the page's title instead: the first shown <h1>
 * after the header, so the next Tab lands in the page. Signed-in pages (no header in <main>) keep the plain jump.
 *
 * Its own lazy chunk (usePublicHeaderSkipLink loads it after the header draws), so neither the boot chunk nor the
 * home page's first screen carries it (review of round 2: the Navbar is on '/'s critical path).
 * The title gets no focus ring while it holds this focus (inline outline:none, removed on blur): the heading looks as
 * it did before the fix, and the next Tab draws the ring on the page's first control as usual.
 */
function skipPastPublicHeader(e: MouseEvent): void {
  if (!(e.target instanceof Element) || !e.target.closest("a[data-skip-link]")) return;
  const nav = document.getElementById("main-content")?.querySelector('nav[aria-label="Primary"]');
  if (!nav) return;
  const title = [...document.querySelectorAll<HTMLElement>("#main-content h1")].find(
    (h) => nav.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING && h.getClientRects().length > 0,
  );
  if (!title) return;
  e.preventDefault();
  if (!title.hasAttribute("tabindex")) title.setAttribute("tabindex", "-1");
  title.style.outline = "none";
  title.addEventListener("blur", () => title.style.removeProperty("outline"), { once: true });
  title.focus();
}

/** Starts the handler; returns its stop. */
export function attachSkipPastPublicHeader(): () => void {
  document.addEventListener("click", skipPastPublicHeader);
  return () => document.removeEventListener("click", skipPastPublicHeader);
}
