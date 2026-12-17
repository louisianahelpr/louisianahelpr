/**
 * Audit 11-30 front door, Lows held here:
 *  #62 small tap targets: Sign up's referral toggle is a 44px row (was 16px); Unsubscribe's "profile" link gets the
 *      44px tap box (was 36x14). (Sign up's consent rows were already 44px label rows on touch.)
 *  #61 404: one 48px Go home, then one quiet link row (Jobs · Declutter · Gift guides, each a 44px row), no Go back.
 *  #66 Legal at 1440: the policy text ran ~170 characters a line; every row body is capped at 72ch.
 *  #68 the front door's dictionary words (Log in, Sign up, Forgot, auth, password rules, the guest header, Check your
 *      email, the public pages, enFrontDoor) use the curly apostrophe, extending authLegalCurlyNoDashes1129 to the
 *      dictionaries those screens read.
 *  Medium #15 onboarding Terms + 18+ step: the Log in card (the H, a 16px heading, no frame below 480px via .auth-card),
 *      English / Español under it, a plain 48px Continue, solid muted while a box is unticked, no shield icon. The two
 *      boxes stay (owner 10-14 18+ box, socialSignupPassesThe18Box).
 *  Medium #16 Finish your profile: a profile with Terms and 18+ on record is not asked to agree again; Log out is a
 *      quiet text button.
 *  #67 admin onboarding preview: the form is keyed by the stage, so a chip shows that stage (it turned green, the form
 *      stayed put).
 *
 * @mutate src/pages/auth/signup/ReferralCodeField.tsx | className="flex items-center gap-1 min-h-11 text-ds-14 underline text-primary" | className="flex items-center gap-1 text-ds-14 underline text-primary"
 * @mutate src/pages/auth/Unsubscribe.tsx | className="tap-44 underline underline-offset-2" data-unsub-profile-link="" | className="underline underline-offset-2" data-unsub-profile-link=""
 * @mutate src/pages/info/NotFound.tsx | <Button asChild variant="primary" size="authMain" className="w-full max-w-[280px] rounded-full"> | <Button asChild variant="primary" size="lg" className="w-full max-w-[280px] rounded-full">
 * @mutate src/pages/info/NotFound.tsx |                 </nav>\n | </nav><button>{w("pub.goBack", "Go back")}</button>\n
 * @mutate src/components/policy/CollapsedPolicy.tsx | border-l-2 border-border/40 ml-5 my-1 max-w-[72ch]" | border-l-2 border-border/40 ml-5 my-1"
 * @mutate src/lib/i18n/enScreens.ts | "login.noMatch": "That email and password don’t match an account.", | "login.noMatch": "That email and password don't match an account.",
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx |           <LanguageToggle />\n | \n
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx | <form onSubmit={submit} className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-5"> | <form onSubmit={submit} className="rounded-2xl border border-border/60 bg-card p-6 space-y-5">
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx | : "w-full rounded-full bg-muted text-muted-foreground"} | : "w-full rounded-full"}
 * @mutate src/pages/auth/CompleteProfile.tsx |  && profile.terms_version_accepted === LATEST_TERMS_VERSION && | &&
 * @mutate src/pages/auth/CompleteProfile.tsx |               size="sm"\n              onClick={() => { void signOut( |               size="lg"\n              onClick={() => { void signOut(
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

  it("Medium #15 the Terms + 18+ step is the Log in card with a solid 48px Continue", () => {
    const src = code("src/pages/auth/completeProfile/ConsentStep.tsx");
    expect(src).toContain('<form onSubmit={submit} className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-5">');
    // Walk 12-1 #222 (consentStepTwoSteps1201): the head says "two steps" when the phone step follows; still the Log in card head.
    expect(src).toContain('<AuthCardHead title={t(moreToCome ? "profileGate.consentTitleTwo" : "profileGate.consentTitle")}');
    expect(src).toMatch(/<LanguageToggle \/>/);
    expect(src).toContain('size="authMain"');
    // FTU-0024 (audit 12-16): still the solid muted fill while a box is unticked, but tappable (submit names the box).
    expect(src).toContain(': "w-full rounded-full bg-muted text-muted-foreground"}');
    expect(src).not.toContain("ShieldCheck");
    expect((src.match(/<Checkbox /g) ?? []).length).toBeGreaterThan(1);
  });

  it("Medium #16 Finish your profile hides the agreement already on record; Log out is a text button", () => {
    const src = code("src/pages/auth/CompleteProfile.tsx");
    const gate = "{!(profile && (profile.accepted_terms_at || profile.terms_accepted_at) && profile.terms_version_accepted === LATEST_TERMS_VERSION && (profile.age_attested_at || profile.date_of_birth)) && (";
    expect(src).toContain(gate);
    expect(src.indexOf(gate)).toBeLessThan(src.indexOf('<label htmlFor="accept-policies"'));
    const logOut = src.slice(src.lastIndexOf("<Button", src.indexOf('data-profile-log-out=""')), src.indexOf('data-profile-log-out=""'));
    expect(logOut).toContain('variant="ghost"');
    expect(logOut).toContain('size="sm"');
    expect(src.slice(src.indexOf('data-profile-log-out=""'), src.indexOf('data-profile-log-out=""') + 200)).not.toMatch(/size=/);
    expect(logOut.length).toBeGreaterThan(20);
  });

  it("#67 the onboarding preview form is keyed by its stage", () => {
    expect(code("src/pages/admin/preview/OnboardingPreviewPage.tsx")).toContain("<div key={stage} data-preview-view={stage}>");
  });
});
