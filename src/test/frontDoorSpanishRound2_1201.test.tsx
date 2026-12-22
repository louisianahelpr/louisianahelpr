/**
 * Audit 11-30 round 2, front door (12-01): Spanish must be complete wherever the app is in Spanish (owner rule). Round 1
 * (frontDoorSpanish1130) moved Help, Support, Reset, Check your email and the policy chrome; four front-door screens
 * still drew English in Spanish mode:
 *   - the confirm-link step of Check your email (ConfirmLinkPanel: "Confirm my email", the expired-link fold),
 *   - the security check under Sign up / Log in / Contact support (TurnstileField: "Tick the box", "didn't load", Retry),
 *   - the under-13 block (Under13Blocked),
 *   - the first Apple / Google sign-in question (AccountChoiceDialog: "Is this your first time here?").
 * English stays inline (wl), so an English reader sees the same words as before.
 *
 * @mutate src/pages/auth/signupPending/ConfirmLinkPanel.tsx | {wl("fd.confirm.oneMoreTap", "Tap the button to finish confirming your email.")} | Tap the button to finish confirming your email.
 * @mutate src/pages/auth/signupPending/ConfirmLinkPanel.tsx | {wl("fd.confirm.expired", "This link has expired or was already used.")} | This link has expired or was already used.
 * @mutate src/components/auth/Under13Blocked.tsx | {wordInLang("fd.u13.title", UNDER_13_MESSAGE)} | {UNDER_13_MESSAGE}
 * @mutate src/components/auth/AccountChoiceDialog.tsx | title={wl("fd.choice.title", "Is this your first time here?")} | title="Is this your first time here?"
 * @mutate src/pages/auth/Unsubscribe.tsx |   const say = (field: keyof typeof base, english: string) => wl(`fd.unsub.${list}.${field}`, english, { who }); |   const say = (_field: keyof typeof base, english: string) => english;
 * @mutate src/pages/auth/AccountBanned.tsx | {wordInLang("fd.ban.guestTitle", "This account is restricted.")} | This account is restricted.
 * @mutate src/components/auth/TurnstileField.tsx | {wl("fd.turnstile.failed", "The security check didn’t load.")} | The security check didn’t load.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { es } from "@/lib/i18n/es";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { verifyOtp: async () => ({ error: null }) } } }));
vi.mock("@/hooks/useSignOutAction", () => ({ useSignOutAction: () => ({ signingOut: false, signOut: vi.fn() }) }));
vi.mock("@/components/auth/AuthShell", () => ({ default: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/lib/socialAuth", () => ({ continueAsNewAccount: vi.fn() }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, isLoading: false }) }));
vi.mock("@/hooks/useDeleteAccount", () => ({ useDeleteAccount: () => ({ isOpen: false, requestDelete: vi.fn(), dialogProps: {} }) }));

import { ConfirmLinkPanel } from "@/pages/auth/signupPending/ConfirmLinkPanel";
import { Under13Blocked } from "@/components/auth/Under13Blocked";
import { AccountChoiceDialog } from "@/components/auth/AccountChoiceDialog";
import type { AccountChoice } from "@/lib/socialAuth";
import Unsubscribe from "@/pages/auth/Unsubscribe";
import AccountBanned from "@/pages/auth/AccountBanned";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const UNSUB_LISTS = ["promotions", "job_matches", "gift_price_alerts", "gift_price_confirm"] as const;

const ROOT = resolve(__dirname, "../..");
const code = (f: string) => blankComments(readFileSync(resolve(ROOT, f), "utf8"));
const at = (ui: ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
const noop = () => {};

beforeEach(async () => {
  setLang("es");
  await ensureLangLoaded();
});
afterEach(() => setLang("en"));

describe("front door in Spanish, round 2 (12-01)", () => {
  it("every new front-door key has its own Spanish", () => {
    const keys = Object.keys(enFrontDoor).filter((k) => /^fd\.(confirm|turnstile|u13|choice|unsub|ban)\./.test(k)) as (keyof typeof enFrontDoor)[];
    expect(keys.length).toBeGreaterThan(80);
    for (const k of keys) {
      expect(es[k], k).toBeTruthy();
      expect(es[k], `${k} stayed English`).not.toBe(enFrontDoor[k]);
    }
  });

  it("the confirm-link step and its expired fold are Spanish", () => {
    const ready = at(<ConfirmLinkPanel token={{ tokenHash: "x", type: "signup" }} email="a@b.co" setEmail={noop} onConfirmed={noop} onResend={noop} resending={false} resendCooldown={0} />);
    expect(ready.container.textContent).toContain(es["fd.confirm.oneMoreTap"]);
    expect(ready.container.textContent).toContain(es["fd.confirm.button"]);
    for (const english of ["Tap the button to finish confirming", "Confirm my email"]) expect(ready.container.textContent).not.toContain(english);
    ready.unmount();

    const expired = at(<ConfirmLinkPanel token={null} email="a@b.co" setEmail={noop} onConfirmed={noop} onResend={noop} resending={false} resendCooldown={12} />);
    const text = expired.container.textContent ?? "";
    for (const k of ["fd.confirm.expired", "fd.confirm.expiredBody", "fd.confirm.logIn"] as const) expect(text, k).toContain(es[k]);
    expect(text).toContain("Enviar un enlace nuevo (12 s)");
    for (const english of ["This link has expired", "Already confirmed?", "Send a new link", "Log in"]) expect(text, english).not.toContain(english);
  });

  it("the under-13 block is Spanish", () => {
    const { container } = at(<Under13Blocked />);
    expect(container.querySelector("h1")?.textContent).toBe(`${es["fd.u13.title"]}.`);
    for (const english of ["You must be 13", "being deleted", "Log out"]) expect(container.textContent).not.toContain(english);
  });

  it("the first Apple / Google sign-in question is Spanish", () => {
    const choice = { provider: "apple", relay: true } as unknown as AccountChoice;
    at(<AccountChoiceDialog choice={choice} onDone={noop} onChoice={noop} />);
    const text = document.body.textContent ?? "";
    expect(text).toContain(es["fd.choice.title"]);
    expect(text).toContain(es["fd.choice.noAccount"].replace("{name}", "Apple"));
    expect(text).toContain(es["fd.choice.relay"]);
    expect(text).toContain(es["fd.choice.new"]);
    expect(text).toContain(es["fd.choice.existing"]);
    for (const english of ["first time here", "We didn't find", "Hide My Email, so", "I'm new here", "I already have an account"]) {
      expect(text, english).not.toContain(english);
    }
  });

  it("Unsubscribe (an email's link, signed out) is Spanish: a good link for each list, and a bad link", () => {
    expect(UNSUB_LISTS.length).toBeGreaterThan(2);
    for (const list of UNSUB_LISTS) {
      const { container, unmount } = render(<MemoryRouter initialEntries={[`/unsubscribe?e=${btoa("a@b.co")}&sig=s${list === "gift_price_confirm" ? "&list=gift_price_alerts&confirm=1" : `&list=${list}`}`]}><Unsubscribe /></MemoryRouter>);
      const text = container.textContent ?? "";
      expect(container.querySelector("h1")?.textContent, list).toBe(es[`fd.unsub.${list}.ask` as keyof typeof es]);
      expect(text, list).toContain(es[`fd.unsub.${list}.askBody` as keyof typeof es].replace("{who}", "a@b.co"));
      expect(text, list).toContain(es[`fd.unsub.${list}.confirm` as keyof typeof es]);
      expect(text, list).toContain(es["fd.unsub.manageLead"]);
      for (const english of ["We’ll stop", "Manage every kind", "Turn off", "Stop price alerts", "Unsubscribe from"]) expect(text, `${list}: ${english}`).not.toContain(english);
      unmount();
    }
    const bad = at(<Unsubscribe />);
    const text = bad.container.textContent ?? "";
    for (const k of ["fd.unsub.badTitle", "fd.unsub.badBodyStop", "fd.unsub.logInChoose", "fd.unsub.stopAll"] as const) expect(text, k).toContain(es[k]);
    for (const english of ["This link isn’t valid", "Log in to manage", "Ask us to stop"]) expect(text, english).not.toContain(english);
  });

  it("the restricted-account screen is Spanish: the signed-out card renders it, and every member-card word is routed", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={qc}><MemoryRouter><AccountBanned /></MemoryRouter></QueryClientProvider>);
    const text = container.textContent ?? "";
    for (const k of ["fd.ban.guestTitle", "fd.ban.guestBody", "fd.ban.contactSupport", "fd.ban.logIn"] as const) expect(text, k).toContain(es[k]);
    for (const english of ["This account is restricted", "Log in to see why", "Contact support", "Log in"]) expect(text, english).not.toContain(english);
    // The member card needs a banned session; each of its words goes through wordInLang with its own key.
    const src = code("src/pages/auth/AccountBanned.tsx");
    const keys = Object.keys(enFrontDoor).filter((k) => k.startsWith("fd.ban."));
    expect(keys.length).toBeGreaterThan(18);
    for (const k of keys) expect(src, k).toContain(`wordInLang("${k}"`);
    expect(src).toMatch(/toLocaleString\(lang === "es" \? "es-US" : "en-US"/);
  });

  it("the security check's words come from the dictionary (code, not comments)", () => {
    const src = code("src/components/auth/TurnstileField.tsx");
    for (const k of ["fd.turnstile.tick", "fd.turnstile.failed", "fd.turnstile.retry"]) expect(src, k).toContain(`wl("${k}"`);
    expect(src).not.toMatch(/>\s*(Tick the box to finish\.|Retry)\s*</);
    expect(src).not.toMatch(/<span>The security check/);
  });
});
