/**
 * Whole-app walk 12-1 #74 (gap walk 2): in Español the one-time dialogs and the Apple/Google sign-in refusals were
 * English: the Terms re-consent dialog, the birthday greeting, the SMS ask, and every /login refusal notice.
 * (AccountChoiceDialog was already Spanish on main.)
 *
 * @mutate src/components/TermsReconsentDialog.tsx |           title={wl("fd.terms.title", "Our Terms have changed")} |           title="Our Terms have changed"
 * @mutate src/components/TermsReconsentDialog.tsx | {submitting ? wl("fd.terms.saving", "Saving…") : wl("fd.terms.agree", "I agree")} | {submitting ? "Saving…" : "I agree"}
 * @mutate src/components/BirthdayPopup.tsx | <DialogHero title={firstName ? wl("fd.bday.title", `Happy birthday, ${firstName}`, { name: firstName }) : wl("fd.bday.titleNoName", "Happy birthday")} /> | <DialogHero title={firstName ? `Happy birthday, ${firstName}` : "Happy birthday"} />
 * @mutate src/components/notificationPreferences/SmsPhonePromptDialog.tsx | {!allSet && <p>{wl("fd.sms.line", SMS_PROMPT_LINE)}</p>} | {!allSet && <p>{SMS_PROMPT_LINE}</p>}
 * @mutate src/pages/auth/loginNotice.ts |       ? oauthNoticeInLang(o.oauthError) |       ? o.oauthError.message
 * @mutate src/pages/auth/loginNotice.ts |   if (key) return wordInLang(key, e.message, v); |   if (key) return e.message;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { es } from "@/lib/i18n/es";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

vi.mock("@/integrations/supabase/client", () => {
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "update"]) b[m] = () => b;
  b.maybeSingle = async () => ({ data: { terms_version_accepted: "Jun 2026" }, error: null });
  b.then = (res: (v: unknown) => void) => res({ data: [], error: null });
  return { supabase: { from: () => b, rpc: async () => ({ data: null, error: null }) } };
});
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-1", email_confirmed_at: "2026-09-01T00:00:00Z" }, profile: { ban_status: "active", phone: "+15555550100" }, refresh: async () => {} }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/haptics", () => ({ hapticSuccess: vi.fn(), hapticError: vi.fn() }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
// The dialog's Log out (FTU-0116): the real one builds the query client this file replaces.
vi.mock("@/lib/authSignOut", () => ({ signOutWithPushCleanup: vi.fn(async () => {}) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueriesData: vi.fn() }) }));
vi.mock("@/lib/pushPermissionNudge", () => ({ waitForNoModal: async () => true }));
vi.mock("@/components/notificationPreferences/SmsAlertsCard", () => ({ default: () => <div data-sms-card="" /> }));

import { TermsReconsentDialog } from "@/components/TermsReconsentDialog";
import BirthdayPopup from "@/components/BirthdayPopup";
import SmsPhonePromptDialog from "@/components/notificationPreferences/SmsPhonePromptDialog";
import { SMS_PROMPT_LINE, SMS_TEXTS_PROMPT_TITLE } from "@/components/notificationPreferences/SmsPhonePrompt";
import { oauthNoticeInLang } from "@/pages/auth/loginNotice";
import { socialAuthErrorCopy } from "@/lib/oauthRedirectError";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

async function spanish() {
  await act(async () => {
    setLang("es");
    await ensureLangLoaded();
  });
}

const today = () => {
  const d = new Date();
  return `1990-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const CODES = [
  "provider_email_needs_verification", "user_banned", "signup_disabled", "provider_disabled", "flow_state_expired",
  "identity_already_exists", "manual_linking_disabled", "multiple_accounts",
];

describe("walk 12-1 #74: one-time dialogs and sign-in refusals in Spanish", () => {
  it("the Terms re-consent dialog", async () => {
    render(<MemoryRouter><TermsReconsentDialog /></MemoryRouter>);
    await screen.findByText(/Our Terms have changed/);
    await spanish();
    expect(screen.getByText(es["fd.terms.title"])).toBeTruthy();
    expect(screen.getByRole("button", { name: es["fd.terms.agree"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: es["fd.terms.logOut"] })).toBeTruthy();
    expect(screen.getByRole("link", { name: es["fd.terms.tos"] })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Our Terms have changed|I agree|We changed our/);
  });

  it("the birthday greeting", async () => {
    render(<BirthdayPopup dateOfBirth={today()} firstName="Hallie" />);
    await screen.findByText("Happy birthday, Hallie");
    await spanish();
    expect(screen.getByText("Feliz cumpleaños, Hallie")).toBeTruthy();
    expect(screen.getByRole("button", { name: es["fd.bday.thanks"] })).toBeTruthy();
    expect(screen.queryByText("Thank you")).toBeNull();
  });

  it("the SMS ask (has a phone)", async () => {
    render(<SmsPhonePromptDialog moment="has_phone" />);
    await screen.findByText(SMS_TEXTS_PROMPT_TITLE);
    await spanish();
    expect(screen.getByText(es["fd.sms.textsTitle"])).toBeTruthy();
    expect(screen.getByText(es["fd.sms.line"])).toBeTruthy();
    expect(screen.getByRole("button", { name: es["fd.sms.notNow"] })).toBeTruthy();
    expect(document.body.textContent).not.toContain(SMS_PROMPT_LINE);
  });

  it("every Apple/Google refusal notice, with and without the provider; English readers keep the boot copy", async () => {
    const english: string[] = [];
    for (const provider of ["google", "apple", null] as const) {
      for (const code of CODES) {
        const message = socialAuthErrorCopy(provider, code, code === "multiple_accounts" ? "Multiple accounts with the same email" : null)!;
        expect(message, code).toBeTruthy();
        expect(oauthNoticeInLang({ provider, code: code === "multiple_accounts" ? "server_error" : code, message })).toBe(message);
        english.push(message);
      }
    }
    expect(english.length).toBeGreaterThan(20);
    await spanish();
    let i = 0;
    for (const provider of ["google", "apple", null] as const) {
      for (const code of CODES) {
        const message = english[i++];
        const out = oauthNoticeInLang({ provider, code: code === "multiple_accounts" ? "server_error" : code, message });
        expect(out, `${provider}/${code}`).not.toBe(message);
        expect(out, `${provider}/${code}`).not.toMatch(/\{|sign-in|Sign out|Log in|try again|isn't|can't/);
      }
    }
    expect(oauthNoticeInLang({ provider: "google", code: "provider_email_needs_verification", message: english[0] })).toContain("Google indica");
    expect(oauthNoticeInLang({ provider: "apple", code: "weird", message: "Apple sign-in didn't work — give it another try?" })).toBe(es["fd.oauth.failed"].replace("{p}", "Apple"));
  });
});
