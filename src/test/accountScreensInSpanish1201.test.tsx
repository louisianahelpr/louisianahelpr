/**
 * Audit 12-1 Medium #46 (part): in Spanish, the membership-unavailable page ("Memberships aren't available right
 * now.", "Back to You"), a saved search's line ("Alerts off · under $400"), the "Bigger text and buttons" row and
 * Help's "Quick answer? Browse the help center" / "Take the tour again" were English. Each reads the dictionary now.
 * Not in this change (still English): Referrals, the Edit profile body, Gift card, Saved Helprs rows, Help's topic
 * picker.
 *
 * @mutate src/lib/savedSearches.ts |   else if (s.max_budget) out.push(wordInLang("ss.under", `under $${s.max_budget}`, { max: s.max_budget })); |   else if (s.max_budget) out.push(`under $${s.max_budget}`);
 * @mutate src/components/profile/subscriptionTab/MembershipFootnotes.tsx | {wordInLang("acct.mb.noneNeededBody", "You don't need a membership to use Louisiana Helpr. Nothing on this page will charge you.")} | You don't need a membership to use Louisiana Helpr. Nothing on this page will charge you.
 * @mutate src/components/profile/AccessibilityTab.tsx | {wordInLang("acct.bigger", BIGGER_TEXT_LABEL)}</p> | {BIGGER_TEXT_LABEL}</p>
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
// The header reads the member's row; this test is about the page's own words, so it draws only the title.
vi.mock("@/components/profile/ProfileTabHeader", () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));
import { MembershipsUnavailable } from "@/components/profile/subscriptionTab/MembershipFootnotes";
import { rowSummary, type SavedSearch } from "@/lib/savedSearches";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const src = (f: string) => blankComments(readFileSync(resolve(__dirname, "..", "..", f), "utf8"));
const ph = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();
const saved = {
  name: "Everything in Jobs", section: "jobs", query: "", category: null, min_budget: null, max_budget: 400, radius_miles: 25,
  notify_enabled: false, notify_email: false, free_only: false, porch_only: false, drops_only: false, conditions: [],
} as unknown as SavedSearch;

describe("audit 12-1 #46 (part): account screens in Spanish", () => {
  afterEach(() => {
    cleanup();
    __resetLangForTests();
  });

  it("every new word has a Spanish twin with the same blanks", () => {
    const keys = Object.keys(enAccount).filter((k) => /^ss\.|^acct\.(mb|help)\.|^acct\.bigger/.test(k));
    expect(keys.length).toBeGreaterThan(17);
    for (const k of keys) {
      const w = (esAccount as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe((enAccount as Record<string, string>)[k]);
      expect(ph(w), k).toEqual(ph((enAccount as Record<string, string>)[k]));
    }
  });

  it("English: the saved search line reads the old words", () => {
    expect(rowSummary(saved)).toBe("Alerts off · within 25 mi · under $400");
  });

  it("Spanish: the saved search line and the membership page", async () => {
    setLang("es");
    await ensureLangLoaded();
    expect(rowSummary(saved)).toBe("Alertas apagadas · a menos de 25 mi · menos de $400");
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MembershipsUnavailable onBack={() => {}} /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByRole("heading", { name: "Membresía" })).toBeTruthy();
    expect(screen.getByText("No necesita una membresía para usar Louisiana Helpr. Nada en esta página le va a cobrar.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Volver a mi cuenta" })).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Memberships aren't|Back to You|No membership needed|Back to my account/);
  });

  it("the bigger-text row and Help's links go through the dictionary", () => {
    const a11y = src("src/components/profile/AccessibilityTab.tsx");
    expect(a11y).toContain('wordInLang("acct.bigger", BIGGER_TEXT_LABEL)');
    expect(a11y).toContain('wordInLang("acct.biggerSub", BIGGER_TEXT_SUB)');
    const help = src("src/components/profile/SupportInline.tsx");
    for (const k of ["acct.help.quick", "acct.help.browse", "acct.help.tour"]) expect(help, k).toContain(`wordInLang("${k}"`);
  });
});
