/**
 * HOM-01 (homes audit 12-27): inside the iPhone app the page's own address is capacitor://localhost (https://localhost on
 * Android), so an invite link built from it opened nothing on the tenant's phone. The class: a link handed to another
 * person must come from getPublicSiteUrl(), never window.location.origin.
 *
 * Inventory: every source file that reads location.origin, with why it is not a shared link. Exact both ways.
 *
 * @mutate src/lib/rentals/copy.ts |   return `${getPublicSiteUrl()}/rentals/invite/${token}`; |   return `${window.location.origin}/rentals/invite/${token}`;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inviteUrl } from "@/lib/rentals/copy";
import { blankComments } from "../helpers/blankNonCode";
import { walkSource } from "../helpers/walkSource";

const NOT_A_SHARED_LINK: Record<string, string> = {
  "src/components/reviewPanel/types.ts": "reads the scheme of an address, builds none",
  "src/components/auth/AccountChoiceDialog.tsx": "reads the path out of an address, for this app's own navigate()",
  "src/components/auth/SocialAuthButtons.tsx": "reads the path out of an address, for this app's own navigate()",
  "src/hooks/useInAppLinkGuard.ts": "asks whether a tapped link is this app's own",
  "src/lib/authRedirects.ts": "getPublicOrigin and the money return: they already swap in the public site inside the app",
  "src/lib/chunkReload.ts": "asks whether a failed script is this app's own",
  "src/lib/metaPixel.ts": "the page address in a page-view count, sent to nobody as a link",
  "src/lib/connectivity.ts": "the address of our own online check",
  "src/pages/post-job/ownPaymentReturn.ts": "asks whether a payment came back to this app",
};

describe("HOM-01: a link sent to another person is the public site's", () => {
  it("the tenant's invite link opens on any phone", () => {
    expect(inviteUrl("abc")).toBe("https://www.louisianahelpr.com/rentals/invite/abc");
  });

  it("no other file builds from the page's own address", () => {
    const files = walkSource(["src"]).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f) && !f.includes("/test/"));
    expect(files.length).toBeGreaterThan(500);
    const users = files.filter((f) => /\blocation\??\.origin\b/.test(blankComments(readFileSync(f, "utf8")))).map((f) => f.slice(f.indexOf("src/"))).sort();
    expect(users).toEqual(Object.keys(NOT_A_SHARED_LINK).sort());
  });
});
