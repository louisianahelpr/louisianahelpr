/**
 * Fix queue 12-03, packet Q3-41: sign-up and email-change emails name Louisiana Helpr and say what it is for
 * (FTU-0564, FTU-0559), the link is printed as text under the button (FTU-0027), the empty Coming up offers
 * Declutter too (FTU-0100), and a new member's Home explains hiring and paying (FTU-1715, already on the train).
 *
 * @mutate supabase/functions/_shared/email-templates/authEmailWords.ts |     email_change: 'Confirm your new email for Louisiana Helpr', |     email_change: 'Confirm your new email',
 * @mutate supabase/functions/_shared/email-templates/authEmailWords.ts |     body: 'Thanks for joining Louisiana Helpr, where neighbors hire help, find work, and buy and sell. Tap |     body: 'Tap
 * @mutate supabase/functions/_shared/email-templates/signup.tsx |       <Text className="e-text" style={text}>{w.canDoSell}</Text> | {null}
 * @mutate supabase/functions/_shared/email-templates/recovery.tsx | >{w.backup} {confirmationUrl}</Text> | >{w.backup}</Text>
 * @mutate src/pages/home/homeDashboard/ComingUpCta.tsx |       {sell && ( |       {false && (
 * @mutate src/pages/home/HomeDashboard.tsx | <extras.ComingUpCta sell={sellOpen} /> | <extras.ComingUpCta />
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { enHome } from "@/lib/i18n/enHome";
import { esHome } from "@/lib/i18n/esHome";
import {
  AUTH_EMAIL_SUBJECTS,
  RECOVERY_WORDS,
  SIGNUP_WORDS,
} from "../../../supabase/functions/_shared/email-templates/authEmailWords";

vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({
    underAge: false,
    explain: vi.fn(),
    gate: (_kind: string, go: () => void) => () => go(),
    gatedProps: () => ({}),
  }),
}));

import { ComingUpCta } from "@/pages/home/homeDashboard/ComingUpCta";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));
const TPL = "supabase/functions/_shared/email-templates/";

describe("Q3-41 account emails", () => {
  it("FTU-0564: the email-change subjects name Louisiana Helpr, English and Spanish", () => {
    for (const lang of ["en", "es"] as const) {
      for (const type of ["signup", "email_change", "email_change_new", "email_change_current"]) {
        expect(AUTH_EMAIL_SUBJECTS[lang][type], `${lang} ${type}`).toContain("Louisiana Helpr");
      }
    }
    expect(AUTH_EMAIL_SUBJECTS.en.email_change).toBe("Confirm your new email for Louisiana Helpr");
    expect(AUTH_EMAIL_SUBJECTS.en.email_change_current).toBe("Louisiana Helpr: email change requested");
    expect(AUTH_EMAIL_SUBJECTS.es.email_change_new).toBe("Confirme su nuevo correo de Louisiana Helpr");
  });

  it("FTU-0564: the sign-up email says what Louisiana Helpr is before the tap", () => {
    expect(SIGNUP_WORDS.en.body).toMatch(/^Thanks for joining Louisiana Helpr, where neighbors hire help, find work, and buy and sell\. Tap/);
    expect(SIGNUP_WORDS.es.body).toMatch(/^Gracias por unirse a Louisiana Helpr, donde los vecinos contratan ayuda/);
  });

  it("FTU-0559: every sign-up email lists what you can do first: hire, work, sell", () => {
    expect(SIGNUP_WORDS.en.canDoTitle).toBe("What you can do");
    expect(SIGNUP_WORDS.en.canDoHire).toMatch(/^Need a hand\? Post a job/);
    expect(SIGNUP_WORDS.en.canDoWork).toMatch(/^Want work\? Browse jobs near you and apply/);
    expect(SIGNUP_WORDS.en.canDoSell).toMatch(/^Got stuff to sell\? List it on Declutter/);
    for (const k of ["canDoTitle", "canDoHire", "canDoWork", "canDoSell"] as const) {
      expect(SIGNUP_WORDS.es[k].length, k).toBeGreaterThan(10);
      expect(SIGNUP_WORDS.es[k], `${k} in Spanish`).not.toBe(SIGNUP_WORDS.en[k]);
      // Copy rules: no em dashes.
      expect(SIGNUP_WORDS.en[k]).not.toContain("—");
    }
    const src = code(TPL + "signup.tsx");
    const button = src.indexOf("<BrandButton href={confirmationUrl}");
    const list = ["{w.canDoTitle}", "{w.canDoHire}", "{w.canDoWork}", "{w.canDoSell}"].map((s) => src.indexOf(s));
    expect(button, "inventory floor: found the button").toBeGreaterThan(100);
    for (const at of list) expect(at).toBeGreaterThan(button);
    expect(list).toEqual([...list].sort((a, b) => a - b));
    expect(list[3]).toBeLessThan(src.indexOf("{w.idNote}"));
  });

  it("FTU-0027: the sign-up and reset emails print the link as text under the button", () => {
    expect(SIGNUP_WORDS.en.backup).toBe("Button not working? Copy this link into your browser:");
    expect(RECOVERY_WORDS.en.backup).toBe(SIGNUP_WORDS.en.backup);
    expect(SIGNUP_WORDS.es.backup).toMatch(/^¿El botón no funciona\?/);
    for (const file of ["signup.tsx", "recovery.tsx"]) {
      const src = code(TPL + file);
      const button = src.indexOf("<BrandButton href={confirmationUrl}");
      const backup = src.indexOf(">{w.backup} {confirmationUrl}</Text>");
      expect(button, file).toBeGreaterThan(100);
      expect(backup, file).toBeGreaterThan(button);
    }
  });
});

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}
const draw = (sell?: boolean) =>
  render(
    <MemoryRouter initialEntries={["/home"]}>
      <Routes><Route path="*" element={<><ComingUpCta sell={sell} /><Where /></>} /></Routes>
    </MemoryRouter>,
  );

describe("Q3-41 Home", () => {
  afterEach(cleanup);

  it("FTU-0100: the empty Coming up says scheduled, and offers Sell an item when Declutter is open", () => {
    expect(enHome["home.nothingYet"]).toBe("Nothing scheduled yet.");
    expect(esHome["home.nothingYet"]).toBe("Todavía no hay nada programado.");
    expect(esHome["home.cu.sellItem"]).toBe("Vender algo");
    draw(true);
    const labels = [...document.querySelectorAll("[data-coming-up-cta] button")].map((b) => b.textContent);
    expect(labels).toEqual(["Post a job", "Find work", "Sell an item"]);
    fireEvent.click(screen.getByText("Sell an item"));
    expect(screen.getByTestId("where").textContent).toBe("/declutter/sell");
    cleanup();
    // Declutter closed: only the job buttons.
    draw(false);
    expect([...document.querySelectorAll("[data-coming-up-cta] button")].map((b) => b.textContent)).toEqual(["Post a job", "Find work"]);
    // Home passes whether Declutter is open.
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain("<extras.ComingUpCta sell={sellOpen} />");
  });

  it("FTU-1715: a new member's Home explains hiring and paying in place of the empty cards (already on the train)", () => {
    const home = code("src/pages/home/HomeDashboard.tsx");
    // A new member with nothing to do gets NewMemberHome (Get started) where "You're all caught up" would be.
    expect(home).toMatch(/\{welcome \? <NewMemberHome [^>]*\/> : \(/);
    expect(home).toContain("welcome && summary.upcoming.length === 0 ? null :");
    // ...and the How paying works card, for both sides.
    const first = code("src/pages/home/homeDashboard/FirstJobHome.tsx");
    expect(first).toContain('{tr("home.fj.howPays")}');
    expect(first).toContain('{tr("home.fj.hireBody")}');
    expect(enHome["home.fj.hireBody"]).toMatch(/only charged when you hire/);
    expect(enHome["home.fj.hireBody"]).toMatch(/held until you approve the work/);
  });
});
