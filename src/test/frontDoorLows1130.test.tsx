/**
 * Audit 11-30 front door, Lows held here:
 *  #62 small tap targets: Sign up's referral toggle is a 44px row (was 16px); Unsubscribe's "profile" link gets the
 *      44px tap box (was 36x14). (Sign up's consent rows were already 44px label rows on touch.)
 *  #61 404: one 48px Go home, then one quiet link row (Jobs · Declutter · Gift guides, each a 44px row), no Go back.
 *  #66 Legal at 1440: the policy text ran ~170 characters a line; every row body is capped at 72ch.
 *  #68 the front door's dictionary words (Log in, Sign up, Forgot, auth, password rules, the guest header, Check your
 *      email, the public pages, enFrontDoor) use the curly apostrophe, extending authLegalCurlyNoDashes1129 to the
 *      dictionaries those screens read.
 *  #67 admin onboarding preview: the form is keyed by the stage, so a chip shows that stage (it turned green, the form
 *      stayed put).
 *
 * @mutate src/pages/auth/signup/ReferralCodeField.tsx | className="flex items-center gap-1 min-h-11 text-ds-12 underline" | className="flex items-center gap-1 text-ds-12 underline"
 * @mutate src/pages/auth/Unsubscribe.tsx | className="tap-44 underline underline-offset-2" data-unsub-profile-link="" | className="underline underline-offset-2" data-unsub-profile-link=""
 * @mutate src/pages/info/NotFound.tsx | <Button asChild variant="primary" size="authMain" className="w-full max-w-[280px] rounded-full"> | <Button asChild variant="primary" size="lg" className="w-full max-w-[280px] rounded-full">
 * @mutate src/pages/info/NotFound.tsx |                 </nav>\n | </nav><button>{w("pub.goBack", "Go back")}</button>\n
 * @mutate src/components/policy/CollapsedPolicy.tsx | border-l-2 border-border/40 ml-5 my-1 max-w-[72ch]" | border-l-2 border-border/40 ml-5 my-1"
 * @mutate src/lib/i18n/enScreens.ts | "login.noMatch": "That email and password don’t match an account.", | "login.noMatch": "That email and password don't match an account.",
 * @mutate src/pages/admin/preview/OnboardingPreviewPage.tsx | <div key={stage} data-preview-view={stage}> | <div data-preview-view={stage}>
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { ReferralCodeField } from "@/pages/auth/signup/ReferralCodeField";
import { enScreens } from "@/lib/i18n/enScreens";
import { enGuest } from "@/lib/i18n/enGuest";
import { enVerify } from "@/lib/i18n/enVerify";
import { enPublic } from "@/lib/i18n/enPublic";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("front door Lows (audit 11-30)", () => {
  it("#62 the referral toggle is a 44px row; the Unsubscribe profile link has the 44px tap box", () => {
    const { getByTestId } = render(<MemoryRouter><ReferralCodeField referralCode="" setReferralCode={() => {}} inputCls="" labelCls="" /></MemoryRouter>);
    const toggle = getByTestId("referral-code-toggle");
    expect(toggle.className.split(/\s+/)).toContain("min-h-11");
    expect(code("src/pages/auth/Unsubscribe.tsx")).toMatch(/className="tap-44 underline underline-offset-2" data-unsub-profile-link=""/);
    expect(code("src/pages/auth/signup/SignupStep1.tsx").match(/min-h-\[44px\]/g)?.length ?? 0).toBeGreaterThan(1);
  });

  it("#61 the 404 has one 48px Go home and one link row, no Go back", () => {
    const nf = code("src/pages/info/NotFound.tsx");
    expect(nf).toContain('<Button asChild variant="primary" size="authMain" className="w-full max-w-[280px] rounded-full">');
    const row = nf.slice(nf.indexOf("data-not-found-quick-links"), nf.indexOf("</nav>"));
    const links = row.match(/<Link to="[^"]+"/g) ?? [];
    expect(links.length).toBeGreaterThan(2);
    expect(row.match(/min-h-11/g)?.length).toBe(links.length);
    expect(nf).not.toContain('"pub.goBack"');
    expect(nf).not.toMatch(/variant="outline" size="sm"/);
  });

  it("#66 every policy row body is capped at 72ch", () => {
    const src = code("src/components/policy/CollapsedPolicy.tsx");
    const bodies = src.match(/<div className="[^"]*border-l-2 border-border\/40[^"]*"/g) ?? [];
    expect(bodies.length).toBeGreaterThan(1);
    for (const b of bodies) expect(b).toContain("max-w-[72ch]");
  });

  it("#68 the front door's dictionary words use the curly apostrophe", () => {
    const words: Array<[string, string]> = [
      ...Object.entries(enScreens).filter(([k]) => /^(login|signup|forgot|auth|pw)\./.test(k)),
      ...Object.entries(enGuest),
      ...Object.entries(enVerify),
      ...Object.entries(enPublic).filter(([k]) => /^(pub|footer)\./.test(k)),
      ...Object.entries(enFrontDoor),
    ];
    expect(words.length).toBeGreaterThan(200);
    const straight = words.filter(([, v]) => /[A-Za-z]'[a-z]/.test(v)).map(([k, v]) => `${k}: ${v}`);
    expect(straight).toEqual([]);
  });

  it("#67 the onboarding preview form is keyed by its stage", () => {
    expect(code("src/pages/admin/preview/OnboardingPreviewPage.tsx")).toContain("<div key={stage} data-preview-view={stage}>");
  });
});
