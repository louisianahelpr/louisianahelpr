/**
 * audit-1201 #181 (Low, 12-02): a signed-out referral link (/profile?tab=referral) landed on Log in with the
 * generic "Log in to see your profile." while the Money, receipts and settings tabs each say where they were
 * heading (audit 11-30 #97). The referral tab now names itself, in English and in Spanish.
 *
 * @mutate src/pages/auth/loginNotice.ts |   referral: "Log in to see your referrals.", |
 * @mutate src/lib/i18n/esPublic.ts |   "ln.p.referrals": "Inicie sesión para ver sus referidos.", |
 */
import { afterEach, describe, expect, it } from "vitest";
import { loginNotice, loginNoticeInLang } from "@/pages/auth/loginNotice";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import "@/lib/i18n/enPublic";

const base = { oauthError: null, connect: null, signedOutForInactivity: false, arrivedFromSignup: false, bouncedFromGatedRoute: true };
const REFERRAL = "/profile?tab=referral";

describe("audit-1201 #181: a signed-out referral link names the referrals tab", () => {
  afterEach(() => __resetLangForTests());

  it("English: the referral tab says referrals, not profile", () => {
    const notice = loginNotice({ ...base, redirect: REFERRAL }).notice;
    expect(notice).toBe("Log in to see your referrals.");
    expect(loginNoticeInLang(notice!)).toBe("Log in to see your referrals.");
  });

  it("Spanish reads its twin", async () => {
    setLang("es");
    await ensureLangLoaded();
    const notice = loginNotice({ ...base, redirect: REFERRAL }).notice;
    expect(loginNoticeInLang(notice!)).toBe("Inicie sesión para ver sus referidos.");
  });

  it("the other tabs keep their own lines (floor)", () => {
    expect(loginNotice({ ...base, redirect: "/profile?tab=receipts" }).notice).toBe("Log in to see your receipts.");
    expect(loginNotice({ ...base, redirect: "/profile" }).notice).toBe("Log in to see your profile.");
  });
});
