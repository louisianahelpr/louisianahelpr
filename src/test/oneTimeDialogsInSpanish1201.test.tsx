/**
 * Audit 12-1 Medium #74 (dialogs half): in Español the Terms re-consent gate ("Please take a moment to re-agree",
 * "I agree", its failure toasts), the birthday card ("Happy birthday, Hallie", "Thank you") and the text-alerts ask
 * ("Turn on texts so you don't miss updates", its line, "Not now") were English. Each reads enFrontDoor/esFrontDoor
 * ("fd.terms.*", "fd.bday.*", "fd.sms.*") through wordInLang; English members read the old words. (Train walk2 12-1
 * keeps the front-door fd.terms.* keys that landed first; this file reads them.)
 * Not in this change: socialAuthErrorCopy's Google/Apple refusals on /login (boot path; oauthRedirectError runs in
 * main.tsx). AccountChoiceDialog is Spanish on main already (round-2 train).
 *
 * @mutate src/components/BirthdayPopup.tsx | wl("fd.bday.title", `Happy birthday, ${firstName}`, { name: firstName }) | `Happy birthday, ${firstName}`
 * @mutate src/components/TermsReconsentDialog.tsx |           title={wl("fd.terms.title", "Please take a moment to re-agree")} |           title="Please take a moment to re-agree"
 * @mutate src/components/notificationPreferences/SmsPhonePromptDialog.tsx | wl("fd.sms.notNow", "Not now") | "Not now"
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import BirthdayPopup from "@/components/BirthdayPopup";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));
const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const today = () => {
  const d = new Date();
  return `1990-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

describe("audit 12-1 #74: one-time dialogs in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
    try { localStorage.clear(); } catch { /* jsdom always has it; a test reset only */ }
  });

  it("every new word has a Spanish twin with the same blanks", () => {
    const keys = Object.keys(enFrontDoor).filter((k) => /^fd\.(terms|bday|sms)\./.test(k));
    expect(keys.length).toBeGreaterThan(15);
    for (const k of keys) {
      const w = (esFrontDoor as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enFrontDoor as Record<string, string>)[k]);
      expect(ph(w), k).toEqual(ph((enFrontDoor as Record<string, string>)[k]));
    }
  });

  it("the birthday card greets in Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<BirthdayPopup dateOfBirth={today()} firstName="Hallie" />);
    expect(await screen.findByText("Feliz cumpleaños, Hallie")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Gracias" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Happy birthday|Thank you/);
  });

  it("English keeps the birthday words", async () => {
    render(<BirthdayPopup dateOfBirth={today()} firstName="Hallie" />);
    expect(await screen.findByText("Happy birthday, Hallie")).toBeTruthy();
  });

  it("the Terms gate and the text-alerts ask go through the dictionary", () => {
    const terms = src("src/components/TermsReconsentDialog.tsx");
    for (const k of ["fd.terms.title", "fd.terms.bodyLead", "fd.terms.tos", "fd.terms.bodyTail", "fd.terms.agree", "fd.terms.saving", "fd.terms.failed", "fd.terms.rejected"]) expect(terms, k).toContain(`wl("${k}"`);
    expect(terms).not.toMatch(/title="Please take a moment/);
    const sms = src("src/components/notificationPreferences/SmsPhonePromptDialog.tsx");
    for (const k of ["fd.sms.allSet", "fd.sms.textsTitle", "fd.sms.phoneTitle", "fd.sms.line", "fd.bday.close", "fd.sms.notNow"]) expect(sms, k).toContain(`wl("${k}"`);
  });
});
