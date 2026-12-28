/**
 * Audit 12-1 Medium #65: the gift-card email's claim link (/profile?tab=gift_card&claim=…) opened signed out said
 * "Log in to see your profile." with nothing about the gift. The notice now names it (GIFT_CLAIM_NOTICE; train
 * walk2 12-1 keeps the front-door wording that also names the way in for someone new), and the Create account tab
 * beside it keeps the claim link through signupUrlFor's ?redirect=.
 *
 * @mutate src/pages/auth/loginNotice.ts |     if (params.get("tab") === "gift_card" && (heldLinkSecret("gift") \|\| params.get("claim"))) return GIFT_CLAIM_NOTICE; |
 */
import { afterEach, describe, expect, it } from "vitest";
import { GIFT_CLAIM_NOTICE, loginNotice, loginNoticeInLang } from "@/pages/auth/loginNotice";
import { signupUrlFor } from "@/lib/jobIntent";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import "@/lib/i18n/enPublic";

const base = { oauthError: null, connect: null, signedOutForInactivity: false, arrivedFromSignup: false, bouncedFromGatedRoute: true };
const CLAIM = "/profile?tab=gift_card&claim=tok_123";

describe("audit 12-1 #65: a signed-out gift claim link names the gift", () => {
  afterEach(() => __resetLangForTests());

  it("the claim link says gift card; the plain gift card tab still says profile", () => {
    expect(loginNotice({ ...base, redirect: CLAIM }).notice).toBe(GIFT_CLAIM_NOTICE);
    expect(GIFT_CLAIM_NOTICE).toMatch(/^Log in to claim your gift card\./);
    expect(loginNotice({ ...base, redirect: "/profile?tab=gift_card" }).notice).toBe("Log in to see your profile.");
  });

  it("the Create account tab keeps the claim link", () => {
    expect(signupUrlFor(CLAIM)).toBe(`/signup?redirect=${encodeURIComponent(CLAIM)}`);
  });

  it("Spanish reads its twin", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(loginNoticeInLang(GIFT_CLAIM_NOTICE)).toMatch(/^Inicie sesión para canjear su tarjeta de regalo\./);
  });
});
