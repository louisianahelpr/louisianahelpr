/**
 * The hand-off of a gift guide's server-drawn first screen (audit 11-30 High #9, src/lib/guideShell.mjs) into the app,
 * on the pattern of /browse's (browseShellHandoff.ts).
 *
 * api/share.ts puts the overlay (#lh-guide-shell) first inside #boot-loader. React's first commit removes #boot-loader
 * with everything in it, and the guide's own list draws a moment later (its picks chunk), so before createRoot
 * main.tsx calls adoptGuideShell(), which moves the overlay to <body>, where React never touches it. GiftGuides drops
 * it (dropGuideShell) once its list, its error or any other page is on screen. Removing a fixed overlay is not a
 * layout shift.
 *
 * Kept only for a signed-out visit to a guide's own address with no #section or ?query (those open somewhere the
 * shell's top does not show), and never longer than SHELL_MAX_MS.
 *
 * Guard: src/test/guideShell1130.test.ts.
 */
export const GUIDE_SHELL_ELEMENT_ID = "lh-guide-shell";
/** Upper bound on how long the overlay may cover the booting app. */
export const SHELL_MAX_MS = 10_000;

export function adoptGuideShell(pathname: string, signedIn: boolean, doc: Document = document, search: string = "", hash: string = ""): void {
  const el = doc.getElementById(GUIDE_SHELL_ELEMENT_ID);
  if (!el) return;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const plain = (search === "" || search === "?") && (hash === "" || hash === "#");
  if (!/^\/gift-guides\/[^/]+$/.test(path) || signedIn || !plain) {
    el.remove();
    return;
  }
  doc.body.appendChild(el);
  setTimeout(() => el.remove(), SHELL_MAX_MS);
}

/** Removes the overlay (the page's own first screen is drawn). Safe to call on every render. */
export function dropGuideShell(doc: Document = document): void {
  doc.getElementById(GUIDE_SHELL_ELEMENT_ID)?.remove();
}
