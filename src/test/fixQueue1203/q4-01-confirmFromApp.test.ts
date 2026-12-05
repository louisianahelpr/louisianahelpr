/**
 * Fix queue 12-03, Q4-136 / FTU-1572: a sign-up made in the app carries `from=app` from the redirect into the email's
 * confirm link, so the page that opens in Safari can send the new member back to the app.
 *
 * @mutate src/lib/authRedirects.ts |   if (isInNativeApp()) q.set("from", "app"); |
 * @mutate src/lib/authRedirects.ts | return cap?.isNativePlatform?.() === true \|\| !window.location.protocol.startsWith("http"); | return !window.location.protocol.startsWith("http");
 * @mutate supabase/functions/_shared/confirmLink.ts |   url.searchParams.set("from", "app"); |
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getSignupConfirmRedirect } from "@/lib/authRedirects";
import { confirmLinkFromApp, confirmLinkFromAppRedirect, confirmLinkUrl, withConfirmLinkFromApp } from "../../../supabase/functions/_shared/confirmLink";
import { blankComments } from "../helpers/blankNonCode";

// vitest's jsdom environment exposes its JSDOM instance; reconfigure moves window.location to another origin.
const dom = (globalThis as unknown as { jsdom: { reconfigure: (o: { url: string }) => void } }).jsdom;
// eslint-disable-next-line no-restricted-syntax -- stays on-device: jsdom is put back on this URL after each test, nothing is sent anywhere.
const startUrl = window.location.href;
afterEach(() => {
  dom.reconfigure({ url: startUrl });
  delete (window as { Capacitor?: unknown }).Capacitor;
});

describe("FTU-1572: the confirm link knows the sign-up started in the app", () => {
  it("FTU-1572 the app's redirect says from=app; the website's does not", () => {
    dom.reconfigure({ url: "capacitor://localhost/signup" });
    expect(window.location.protocol).toBe("capacitor:");
    const app = new URL(getSignupConfirmRedirect());
    expect(app.origin).toBe("https://www.louisianahelpr.com");
    expect(app.pathname).toBe("/signup-pending");
    expect(app.searchParams.get("from")).toBe("app");
    dom.reconfigure({ url: "https://www.louisianahelpr.com/signup" });
    const web = new URL(getSignupConfirmRedirect());
    expect(web.origin).toBe("https://www.louisianahelpr.com");
    expect(web.searchParams.get("from")).toBeNull();
  });

  it("FTU-1572 an Android app sign-up (https://localhost, Capacitor native) says from=app too", () => {
    dom.reconfigure({ url: "https://localhost/signup" });
    (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    expect(new URL(getSignupConfirmRedirect()).searchParams.get("from")).toBe("app");
    (window as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => false };
    expect(new URL(getSignupConfirmRedirect()).searchParams.get("from")).toBeNull();
  });

  it("FTU-1572 the scanner-safe confirm link carries from=app from the redirect", () => {
    const redirect = "https://www.louisianahelpr.com/signup-pending?from=app";
    expect(confirmLinkFromAppRedirect(redirect)).toBe(true);
    expect(confirmLinkFromAppRedirect("https://www.louisianahelpr.com/other?from=app")).toBe(false);
    expect(confirmLinkFromAppRedirect("https://www.louisianahelpr.com/signup-pending")).toBe(false);
    const link = new URL(withConfirmLinkFromApp(confirmLinkUrl("https://www.louisianahelpr.com", "abcdefgh123", "signup"), true));
    expect(link.searchParams.get("token_hash")).toBe("abcdefgh123");
    expect(link.searchParams.get("from")).toBe("app");
    expect(confirmLinkFromApp(link.search)).toBe(true);
    const plain = confirmLinkUrl("https://www.louisianahelpr.com", "abcdefgh123", "signup");
    expect(withConfirmLinkFromApp(plain, false)).toBe(plain);
    expect(new URL(plain).searchParams.get("from")).toBeNull();
  });

  it("FTU-1572 the auth email hook passes the from=app flag into the confirm link", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "supabase/functions/auth-email-hook/index.ts"), "utf8"));
    expect(src).toMatch(/withConfirmLinkFromApp\(confirmLinkUrl\([\s\S]{0,300}\),\s*confirmLinkFromAppRedirect\(emailData\.redirect_to\)\)/);
  });
});
