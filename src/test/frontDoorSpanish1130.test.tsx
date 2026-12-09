/**
 * Audit 11-30 High #1 (front door in Spanish): these screens stayed English in Español: the Help center (100%),
 * Contact support and its topics, Reset password (with no language switch), Check your email, the policy pages' short
 * version, section heads and footer (and Privacy had no Spanish summary card), /browse's category names, the landing's
 * "Continue with Apple", the header's "Gift guides" and the keyboard "Skip to content".
 *
 * Held here, rendered in Spanish (the real es dictionary): each screen shows its Spanish words and none of the English
 * ones it showed; the English render is unchanged (English stays inline, the Spanish comes from enFrontDoor/esFrontDoor).
 * Inventory: every top-level PolicySection title in the three policy files has a Spanish head (legalHeadsEs.ts), and
 * every support topic has Spanish for all five shown fields.
 *
 * @mutate src/pages/info/HelpCenter.tsx | title={wl("fd.help.title", "Help center")} | title="Help center"
 * @mutate src/pages/info/HelpCenter.tsx |     if (lang !== "es" \|\| mod) return; |     return;
 * @mutate src/pages/auth/ResetPassword.tsx |         <LanguageToggle />\n | \n
 * @mutate src/pages/auth/ResetPassword.tsx | : wl("fd.reset.openLink", "Open the reset link from your email, or request a new one.")} | : "Open the reset link from your email, or request a new one."}
 * @mutate src/pages/auth/SignupPending.tsx | data-pending-step="1">{wl("fd.pend.step1From", "Open the email from Louisiana Helpr.")}</p> | data-pending-step="1">Open the email from Louisiana Helpr.</p>
 * @mutate src/lib/supportTopics.ts |   return wordInLang(`fd.sup.t.${topic.key}.${TOPIC_FIELD_KEY[field]}`, topic[field]); |   return topic[field];
 * @mutate src/components/policy/CollapsedPolicy.tsx |   const shownTitle = headEs?.[0] ?? title; |   const shownTitle = title;
 * @mutate src/pages/info/legal/PrivacySection.tsx |     <PrivacySpanishSummary />\n | \n
 * @mutate src/pages/info/legal/LegalChrome.tsx |         {wl("fd.legal.short", "The short version")} |         The short version
 * @mutate src/components/job/JobCategoryTab.tsx |   useLanguage();\n | \n
 * @mutate src/components/Navbar.tsx | <span className="sr-only">{wordInLang("pub.giftGuides", "Gift guides")}</span> | <span className="sr-only">Gift guides</span>
 * @mutate src/components/landing/SectionsShowcase.tsx | <LandingAppleButton label={appleLabel} /> | <LandingAppleButton />
 */
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { es } from "@/lib/i18n/es";
import { en } from "@/lib/i18n/en";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { SUPPORT_TOPICS, topicWords } from "@/lib/supportTopics";
import { LEGAL_HEADS_ES } from "@/pages/info/legal/legalHeadsEs";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: null, isLoading: false }) }));
vi.mock("@/hooks/useOnboardingFee", async (orig) => ({ ...(await orig<typeof import("@/hooks/useOnboardingFee")>()), useOnboardingFeeCents: () => 200 }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children, title }: { children: ReactNode; title: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      refreshSession: async () => ({ data: {}, error: null }),
      resend: async () => ({ error: null }),
      updateUser: async () => ({ error: null }),
      signOut: async () => ({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));

import HelpCenter from "@/pages/info/HelpCenter";
import Support from "@/pages/info/Support";
import ResetPassword from "@/pages/auth/ResetPassword";
import SignupPending from "@/pages/auth/SignupPending";
import { PrivacyContent } from "@/pages/info/legal/PrivacySection";
import { JobCategoryTab } from "@/components/job/JobCategoryTab";
import LandingAppleButton from "@/components/landing/LandingAppleButton";

const at = (ui: ReactNode, path = "/") => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);
const ROOT = resolve(__dirname, "../..");
const read = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));

beforeEach(async () => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  setLang("es");
  await ensureLangLoaded();
});
afterEach(() => setLang("en"));

describe("front door in Spanish (audit 11-30 High #1)", () => {
  it("Help center: its words, its topics and its common problems are Spanish", async () => {
    const { container } = at(<HelpCenter />, "/help");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(es["fd.help.title"]);
    // The Spanish questions arrive on their own chunk.
    await waitFor(() => expect(container.textContent).toContain("Problemas comunes"));
    await waitFor(() => expect(container.textContent).toContain("Confianza y seguridad"));
    for (const english of ["Help center", "Common problems", "Cancel a job", "Trust & safety", "questions", "Report a bug", "Still stuck?"]) {
      expect(container.textContent, english).not.toContain(english);
    }
  });

  it("Contact support: labels, topics and the reply line are Spanish", async () => {
    const { container } = at(<Support />, "/support?topic=report");
    const text = () => container.textContent ?? "";
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(es["fd.sup.title"]);
    for (const k of ["fd.sup.realPerson", "fd.sup.name", "fd.sup.email", "fd.sup.about", "fd.sup.subject", "fd.sup.replyByEmail"] as const) {
      expect(text(), k).toContain(es[k]);
    }
    expect(text()).toContain(es["fd.sup.t.report.desc"]);
    for (const english of ["Contact support", "A real person reads every message", "Your name", "Subject", "We reply by email", "Send report", "send with your report"]) {
      expect(text(), english).not.toContain(english);
    }
  });

  it("every support topic has Spanish for every shown field", () => {
    expect(SUPPORT_TOPICS.length).toBeGreaterThan(8);
    for (const topic of SUPPORT_TOPICS) {
      for (const field of ["label", "description", "messagePlaceholder", "messageLabel", "submitLabel"] as const) {
        const w = topicWords(topic, field);
        expect(w, `${topic.key}.${field}`).toBeTruthy();
        if (topic[field] !== "Declutter") expect(w, `${topic.key}.${field} stayed English`).not.toBe(topic[field]);
      }
    }
  });

  it("Reset password: Spanish, with the language switch", async () => {
    // V-075: a bare visit draws Forgot password; an address with a fragment that is not a session draws this panel.
    window.location.hash = "#x";
    const { container } = at(<ResetPassword />, "/reset-password");
    await waitFor(() => expect(container.textContent).toContain(es["fd.reset.openLink"]));
    expect(container.textContent).toContain(es["fd.reset.title"]);
    expect(container.textContent).toContain(es["fd.reset.back"]);
    expect(container.querySelector("[data-reset-language]")).not.toBeNull();
    for (const english of ["Reset your password", "Open the reset link", "Back to log in"]) expect(container.textContent).not.toContain(english);
    window.history.replaceState(null, "", "/");
  });

  it("Check your email: Spanish", async () => {
    const { container } = at(<SignupPending />, "/signup-pending");
    for (const k of ["fd.pend.title", "fd.pend.step1From", "fd.pend.step2", "fd.pend.step3Then", "fd.pend.wrongAddress", "fd.pend.confirmedQ"] as const) {
      expect(container.textContent, k).toContain(es[k]);
    }
    for (const english of ["Check your email", "Open the email from", "Click it", "Wrong address?", "Confirmed?"]) expect(container.textContent).not.toContain(english);
  });

  it("Privacy: Spanish short version head, Spanish section heads, the Spanish summary card open, Spanish footer", () => {
    const { container } = at(<PrivacyContent />, "/privacy");
    expect(container.querySelector("[data-tldr-heading]")!.textContent).toBe(es["fd.legal.short"]);
    expect(container.textContent).toContain("Información que recopilamos");
    const card = container.querySelector("[data-privacy-summary-es]") as HTMLDetailsElement;
    expect(card, "no Spanish summary on Privacy").not.toBeNull();
    expect(card.open).toBe(true);
    expect(container.textContent).toContain(es["fd.legal.neverSell"]);
    expect(container.textContent).toContain(es["fd.legal.questions"]);
    for (const english of ["The short version", "Information we collect", "We never sell your data", "Questions?"]) expect(container.textContent).not.toContain(english);
  });

  it("every top-level policy section has a Spanish head (inventory from the three policy files)", () => {
    const titles = ["TermsSection", "PrivacySection", "CommunitySection"].flatMap((f) =>
      [...read(`src/pages/info/legal/${f}.tsx`).matchAll(/<PolicySection\s+icon=\{\w+\}\s+title="([^"]+)"/g)].map((m) => m[1]),
    );
    expect(titles.length).toBeGreaterThan(15);
    for (const title of titles) expect(LEGAL_HEADS_ES[title], `no Spanish head for "${title}"`).toBeTruthy();
  });

  it("a category name drawn before the Spanish arrived re-renders in Spanish", async () => {
    setLang("en");
    const { container } = render(<JobCategoryTab category="moving" icon={false} />);
    expect(container.textContent).toBe("Moving");
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    expect(container.textContent).toBe(es["jc.moving" as keyof typeof es]);
  });

  it("the landing's Apple button and the header's gift guides link take the Spanish words", () => {
    const { container } = render(<LandingAppleButton label="Continuar con Apple" />);
    expect(container.textContent).toBe("Continuar con Apple");
    expect(read("src/components/landing/SectionsShowcase.tsx")).toContain('w("landing.apple", "Continue with Apple")');
    expect(es["landing.apple"]).toBe("Continuar con Apple");
    expect(read("src/components/landing/SectionsShowcase.tsx")).toContain("<LandingAppleButton label={appleLabel} />");
    expect(es["auth.continueWith"].replace("{provider}", "Apple")).toBe("Continuar con Apple");
    const nav = read("src/components/Navbar.tsx");
    expect(nav).toContain('wordInLang("pub.giftGuides", "Gift guides")');
    expect(nav).toContain('wordInLang("g.guidesShort", "Guides")');
    expect(nav).not.toMatch(/>\s*Holiday gift guides\s*</);
    expect(es["pub.giftGuides"]).toBe("Guías de regalos");
    expect(read("src/App.tsx")).toContain("<SkipToContent />");
    expect(read("src/components/SkipToContent.tsx")).toContain('t("core.skipToContent")');
    expect(es["core.skipToContent"]).toBe("Ir al contenido");
  });

  it("the English twins equal the inline English (one wording per screen)", () => {
    expect(en["fd.pend.step1From"]).toBe("Open the email from Louisiana Helpr.");
    expect(read("src/pages/auth/SignupPending.tsx")).toContain('wl("fd.pend.step1From", "Open the email from Louisiana Helpr.")');
    expect(read("src/pages/info/HelpCenter.tsx")).toContain('wl("fd.help.title", "Help center")');
  });
});
