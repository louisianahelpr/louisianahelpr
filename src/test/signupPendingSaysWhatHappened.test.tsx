/**
 * Audit 12-27, sign-up's last screens said things nobody could read, or nothing at all:
 *  HSU-05 "Email confirmed" was a toast.success, which toastPolicy.ts silences.
 *  HSU-06 a second sign-up with the same email was told so by a toast.info, silenced too.
 *  HSU-11 an address that bounced kept reading "we've sent a link".
 *  HSU-21 a new tab knew no address and offered no way to get another email.
 * Class: no toast.success / toast.info without a button in the sign-up and log-in pages, read from source.
 *
 * @mutate src/pages/auth/SignupPending.tsx | const sayConfirmedHere = () => confirmConsequential( | const sayConfirmedHere = () => toast.success(
 * @mutate src/pages/auth/SignupPending.tsx | {note && <PendingNote kind={note} email={prefillEmail} />} | {null}
 * @mutate src/pages/auth/SignupPending.tsx | sessionStorage.getItem(PENDING_EMAIL_KEY) \|\| waiting?.email \|\| "" | sessionStorage.getItem(PENDING_EMAIL_KEY) \|\| ""
 * @mutate src/pages/auth/SignupPending.tsx | shown === waiting?.email.toLowerCase() ? waiting.userId | waiting ? waiting.userId
 * @mutate src/pages/auth/signupPending/useSignupBounced.ts | } else if (data === true && !done) { | } else if (false) {
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { applyToastPolicy } from "@/lib/toastPolicy";
import { ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { rememberPendingSignup } from "@/lib/pendingSignup";
import { blankComments } from "./helpers/blankNonCode";
import { readSource, walkSource } from "./helpers/walkSource";

const h = vi.hoisted(() => ({ rpc: vi.fn(), resend: vi.fn(), shown: [] as string[] }));
vi.mock("sonner", () => {
  const show = (m: unknown) => { h.shown.push(String(m)); return ""; };
  return { toast: Object.assign(vi.fn(show), { success: show, info: show, message: show, error: show, warning: show, dismiss: () => {} }) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    auth: {
      resend: (...a: unknown[]) => h.resend(...a),
      getSession: async () => ({ data: { session: null }, error: null }),
      refreshSession: async () => ({ data: {}, error: null }),
      verifyOtp: async () => ({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/components/auth/TurnstileField", () => ({ TurnstileField: () => null }));

import SignupPending from "@/pages/auth/SignupPending";

const EMAIL = "ann@example.com";
const open = (path: string, state?: unknown) =>
  render(<MemoryRouter initialEntries={[{ pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", state }]}><SignupPending /></MemoryRouter>);

const WORDS = {
  en: { confirm: "Confirm my email", confirmed: /^Email confirmed\. You’re logged in here\./, resumed: /still the one you picked the first time/, bounced: "Our email didn’t reach you", fix: "Fix my email address", resend: "Resend", ask: "Your email", send: "Send a new link" },
  es: { confirm: "Confirmar mi correo", confirmed: /^Correo confirmado\. Ya inició sesión aquí\./, resumed: /sigue siendo la que eligió la primera vez/, bounced: "Nuestro correo no le llegó", fix: "Corregir mi correo", resend: "Reenviar", ask: "Su correo", send: "Enviar un enlace nuevo" },
} as const;

applyToastPolicy(); // the real app's rule, on the mock

describe.each(["en", "es"] as const)("Check your email says what happened (%s)", (lang) => {
  const w = WORDS[lang];
  beforeEach(async () => {
    h.shown.length = 0;
    h.rpc.mockReset().mockResolvedValue({ data: false, error: null });
    h.resend.mockReset().mockResolvedValue({ error: null });
    localStorage.clear();
    sessionStorage.clear();
    setLang(lang);
    await ensureLangLoaded();
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("HSU-05: confirming the email says so, through the app's real toast rule", async () => {
    open("/signup-pending?token_hash=abcdefgh1234&type=signup");
    fireEvent.click(await screen.findByRole("button", { name: w.confirm }));
    await waitFor(() => expect(h.shown.some((m) => w.confirmed.test(m))).toBe(true));
  });

  it("HSU-06: a second sign-up is told which password works, on the page, with a way to reset it", () => {
    const { container } = open("/signup-pending", { email: EMAIL, note: "resumed" });
    expect(container.querySelector("[data-pending-note='resumed']")?.textContent).toMatch(w.resumed);
    expect(container.querySelector("[data-pending-note] a[href='/forgot-password']")).not.toBeNull();
    cleanup();
    expect(open("/signup-pending", { email: EMAIL }).container.querySelector("[data-pending-note]")).toBeNull();
  });

  it("HSU-11: a bounced address says so and leads to fixing it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.rpc.mockResolvedValue({ data: true, error: null });
    const { container } = open("/signup-pending", { email: EMAIL, userId: "u-1" });
    expect(container.querySelector("[data-pending-bounced]")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(6_500); });
    expect(h.rpc).toHaveBeenCalledWith("signup_email_bounced", { p_user_id: "u-1" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(w.bounced);
    expect(container.querySelector("[data-pending-bounced]")?.textContent).toContain(EMAIL);
    expect(screen.getByRole("link", { name: w.fix }).getAttribute("href")).toBe("/signup");
    // Nothing on the page still says to open an email that never arrived, or sends another to the same address.
    expect(container.querySelector("[data-pending-step]")).toBeNull();
    expect(screen.queryByRole("button", { name: w.resend })).toBeNull();
  });

  it("HSU-11: a bounce is asked only about the address on screen, never another sign-up on this device", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.rpc.mockResolvedValue({ data: true, error: null });
    rememberPendingSignup("other@example.com", Date.now(), "u-other");
    const { container } = open("/signup-pending", { email: EMAIL });
    await act(async () => { await vi.advanceTimersByTimeAsync(130_000); });
    expect(h.rpc).not.toHaveBeenCalled();
    expect(container.querySelector("[data-pending-bounced]")).toBeNull();
    cleanup();
    sessionStorage.clear();
    rememberPendingSignup(EMAIL, Date.now(), "u-1");
    open("/signup-pending");
    await act(async () => { await vi.advanceTimersByTimeAsync(6_500); });
    expect(h.rpc).toHaveBeenCalledWith("signup_email_bounced", { p_user_id: "u-1" });
  });

  it("HSU-11: a question that fails, or an account that is not new, leaves the page alone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    const { container } = open("/signup-pending", { email: EMAIL, userId: "u-1" });
    await act(async () => { await vi.advanceTimersByTimeAsync(130_000); });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-pending-bounced]")).toBeNull();
    cleanup();
    h.rpc.mockClear();
    open("/signup-pending", { email: EMAIL });
    await act(async () => { await vi.advanceTimersByTimeAsync(130_000); });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("HSU-21: a new tab knows the address this device is waiting on, and offers Resend", () => {
    rememberPendingSignup(EMAIL);
    const { container } = open("/signup-pending");
    expect(container.textContent).toContain(EMAIL);
    expect(screen.getByRole("button", { name: w.resend })).toBeTruthy();
  });

  it("HSU-21: with no address anywhere it asks for one and sends to it", async () => {
    open("/signup-pending");
    fireEvent.change(screen.getByLabelText(w.ask), { target: { value: EMAIL } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: w.send })); });
    expect(h.resend).toHaveBeenCalledWith(expect.objectContaining({ type: "signup", email: EMAIL }));
  });
});

describe("a message in the sign-up and log-in pages is one people can read", () => {
  it("no toast.success / toast.info / toast.message without a button", () => {
    expect(typeof toast.success).toBe("function");
    const files = walkSource(["src/pages/auth", "src/components/auth"]).filter((f) => !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(30); // 40-odd on 2026-12-28
    const hits: string[] = [];
    for (const f of files) {
      const code = blankComments(readSource(f) ?? "");
      for (const m of code.matchAll(/toast(?:\.(?:success|info|message)\b|\[)/g)) {
        if (!/\baction\s*:/.test(code.slice(m.index, m.index + 400))) hits.push(`${f}: ${code.slice(m.index, m.index + 60)}`);
      }
    }
    expect(hits, "toastPolicy.ts silences these: use confirmConsequential, or say it on the page").toEqual([]);
  });
});
