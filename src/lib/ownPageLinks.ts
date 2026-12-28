/**
 * Links to our OWN pages that ask for a new window, in the app (IPH-04, audit 2026-12-27).
 *
 * On the website `<a href="/terms" target="_blank">` opens a tab beside the form. In the app there are no tabs:
 * Capacitor hands every new-window link to iOS (WebViewDelegationHandler.swift, createWebViewWith), and for one of our
 * own pages that address is capacitor://localhost/terms, which no app answers. The tap did nothing, so a new member
 * agreed to Terms, Rules and Privacy they could not open.
 *
 * One listener for the whole app instead of a special link each screen must remember: the page opens from the website
 * in the in-app browser, over the form, and Done comes back to it as it was. Links to other sites are left to iOS.
 */
import { openExternalUrl } from "@/lib/openExternalUrl";
import { report } from "@/lib/errorLogger";
import { wordInLang } from "@/lib/i18n/inLang";
import { toast } from "sonner";

const WEBSITE = "https://www.louisianahelpr.com";

/** The website address of a new-window link to one of our own pages, or null for any other link. */
export function ownPageInNewWindow(target: EventTarget | null, here: Location = window.location): string | null {
  const link = target instanceof Element ? target.closest("a[target]") : null;
  if (!(link instanceof HTMLAnchorElement) || link.target !== "_blank") return null;
  let url: URL;
  try {
    url = new URL(link.href);
  } catch {
    return null; // no usable address: nothing to open
  }
  // Not `origin`: a custom scheme (capacitor://localhost) has the origin "null" in some engines.
  if (url.protocol !== here.protocol || url.host !== here.host) return null;
  return `${WEBSITE}${url.pathname}${url.search}${url.hash}`;
}

let listening = false;

/** App only (nativeInit.ts). In the capture phase: the sign-up links stop the click before it bubbles this far. */
export function openOwnPagesInApp(): void {
  if (listening) return;
  listening = true;
  document.addEventListener("click", (e) => {
    const url = e.defaultPrevented ? null : ownPageInNewWindow(e.target);
    if (!url) return;
    e.preventDefault();
    void openExternalUrl(url).catch((err: unknown) => {
      report(err, { severity: "warning", tags: { source: "ownPageLinks" }, context: { url } });
      toast.error(wordInLang("core.pageNotOpened", "Couldn't open that page. Try again."));
    });
  }, true);
}
