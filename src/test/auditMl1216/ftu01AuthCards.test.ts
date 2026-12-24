/**
 * FTU-0024 / FTU-0124 (audit 12-16 lane ftu-01): Account banned, Under-13 and both profile steps are the same auth card
 * as Log in and Sign up: the H mark row, the sm column, the frameless-on-phone .auth-card, no web chrome; the details
 * form has the 16px head and the language switch; Continue on the Terms step is always tappable.
 * @mutate src/components/auth/Under13Blocked.tsx | maxWidth="sm" noWebChrome | maxWidth="md"
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "../helpers/blankNonCode";

const code = (f: string) => blankComments(readFileSync(f, "utf8"));

describe("FTU-0024 / FTU-0124 one auth card", () => {
  it("Account banned and Under-13 use the auth card with the H and no web chrome", () => {
    const banned = code("src/pages/auth/AccountBanned.tsx");
    expect(banned).not.toMatch(/maxWidth="md"/);
    expect(banned.match(/maxWidth="sm" noWebChrome/g)?.length).toBe(3);
    expect(banned.match(/<AuthCardMarkRow noBack \/>/g)?.length).toBe(2);
    const u13 = code("src/components/auth/Under13Blocked.tsx");
    expect(u13).toMatch(/maxWidth="sm" noWebChrome/);
    expect(u13).toMatch(/liquid-glass auth-card/);
    expect(u13).toMatch(/<AuthCardHead noBack/);
  });

  it("the details form is the Terms step's card: sm column, AuthCardHead, language switch, authMain Finish", () => {
    const page = code("src/pages/auth/CompleteProfile.tsx");
    expect(page).toMatch(/maxWidth="sm" noWebChrome/);
    expect(page).toMatch(/className="liquid-glass auth-card p-5 sm:p-6 lg:p-8 space-y-5"/);
    expect(page).toMatch(/<AuthCardHead noBack title=/);
    expect(page).toMatch(/<LanguageToggle \/>/);
    expect(page).not.toMatch(/ShieldCheck|text-headline-hero|min-h-\[60px\]/);
    const consent = code("src/pages/auth/completeProfile/ConsentStep.tsx");
    expect(consent).toMatch(/maxWidth="sm" noWebChrome/);
    expect(consent).toMatch(/disabled=\{saving\}/);
    expect(code("src/pages/auth/completeProfile/CheckingProfileCard.tsx")).toMatch(/liquid-glass auth-card[\s\S]*<AuthCardMarkRow noBack \/>/);
  });
});
