/**
 * Q5-152 (Fix queue 1203, emails): the email-change waiting line can send again, and four emails say what they mean.
 *
 * @mutate src/components/profile/EmailChangeWaiting.tsx |     const { error } = await supabase.auth.updateUser({ email: waitingFor }, { emailRedirectTo: getPublicSiteUrl() }); |     const error = null;
 * @mutate src/components/profile/EmailChangeWaiting.tsx |         disabled={sending \|\| resting} |         disabled={sending}
 * @mutate supabase/functions/engagement-automations/index.ts |             dashboardUrl: `${getAppUrl()}/jobs`, |             dashboardUrl: `${getAppUrl()}/home`,
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { blankComments } from "../helpers/blankNonCode";
import { MAGIC_LINK_WORDS } from "../../../supabase/functions/_shared/email-templates/authEmailWords";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const updateUser = vi.fn(async (_attrs: { email: string }, _opts?: unknown) => ({ error: null as Error | null }));
const confirmConsequential = vi.fn();
const toastError = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { updateUser: (a: { email: string }, o?: unknown) => updateUser(a, o), getUser: vi.fn() } },
}));
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: (m: string) => confirmConsequential(m) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => toastError(m) }) }));

import { EMAIL_RESEND_COOLDOWN_MS, EmailWaitingLine } from "@/components/profile/EmailChangeWaiting";

const ROOT = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));
const component = (file: string, name: string) => {
  const start = file.indexOf(`export const ${name}`);
  const next = file.indexOf("export const", start + 10);
  return file.slice(start, next === -1 ? undefined : next);
};

describe("Q5-152 emails", () => {
  beforeEach(() => {
    updateUser.mockClear();
    confirmConsequential.mockClear();
    toastError.mockClear();
  });

  it("FTU-0623 / FTU-1425: the waiting line has a Send again that repeats the change for the same address, then rests", async () => {
    vi.useFakeTimers();
    try {
      render(<EmailWaitingLine waitingFor="new@example.com" email="old@example.com" />);
      const btn = screen.getByRole("button", { name: "Send again" });
      await act(async () => {
        fireEvent.click(btn);
      });
      expect(updateUser).toHaveBeenCalledTimes(1);
      expect(updateUser.mock.calls[0][0]).toEqual({ email: "new@example.com" });
      expect(confirmConsequential).toHaveBeenCalledWith("Check new@example.com to confirm your new address.");
      expect(btn).toBeDisabled();
      await act(async () => {
        fireEvent.click(btn);
      });
      expect(updateUser).toHaveBeenCalledTimes(1);
      await act(async () => {
        vi.advanceTimersByTime(EMAIL_RESEND_COOLDOWN_MS + 1);
      });
      expect(btn).not.toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
    expect(enAccount["sec.sendAgain"]).toBe("Send again");
    expect(esAccount["sec.sendAgain"]).toBe("Enviar de nuevo");
  });

  it("FTU-0623: a failed resend says so and leaves the link usable; no link when nothing waits", async () => {
    updateUser.mockResolvedValueOnce({ error: new Error("rate limit") });
    const { unmount } = render(<EmailWaitingLine waitingFor="new@example.com" email="old@example.com" />);
    const btn = screen.getByRole("button", { name: "Send again" });
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(confirmConsequential).not.toHaveBeenCalled();
    expect(btn).not.toBeDisabled();
    unmount();
    render(<EmailWaitingLine waitingFor="old@example.com" email="OLD@example.com" />);
    expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  });

  it("FTU-0028: the code email says it confirms deleting the account, and never says 'in the app'", () => {
    expect(MAGIC_LINK_WORDS.en.body).toBe("Enter this code to confirm you want to delete your Louisiana Helpr account:");
    expect(MAGIC_LINK_WORDS.en.footer).toContain("Didn't ask to delete your account? Ignore this email; nothing changes without the code.");
    expect(MAGIC_LINK_WORDS.es.body).toContain("borrar su cuenta de Louisiana Helpr");
    expect(MAGIC_LINK_WORDS.es.footer).toContain("¿No pidió borrar su cuenta?");
    for (const w of [MAGIC_LINK_WORDS.en.body, MAGIC_LINK_WORDS.es.body]) expect(w).not.toMatch(/in the app|en la app/);
  });

  it("FTU-0131, FTU-0132, FTU-0133: day 7 claims no neighbor tips, win-back's button opens Jobs and names buying, the lead reminder promises nothing it can't keep", () => {
    const drip = src("supabase/functions/_shared/email-templates/drip.tsx");
    const fn = src("supabase/functions/engagement-automations/index.ts");
    // FTU-0131
    const day7 = component(drip, "WelcomeDripStep3Email");
    expect(day7).toContain("Four tips for your first job or sale");
    expect(day7).not.toContain("Tips from the community");
    expect(day7).toContain("Questions? Write to us at admin@louisianahelpr.com. - Louisiana Helpr");
    expect(fn).toContain("subject: 'Four tips for your first job or sale',");
    expect(fn).not.toContain("neighbors who use Helpr");
    // FTU-0132
    const winBack = component(drip, "ReEngagementEmail");
    expect(winBack).toContain('label="See open jobs"');
    expect(winBack.replace(/\s+/g, " ")).toContain("there's work to pick up, help to hire, and things to buy or sell near you on Louisiana Helpr.");
    expect(winBack).not.toMatch(/whether you/i);
    const reEngage = fn.slice(fn.indexOf("React.createElement(user.language === 'es' ? WinBackEmailEs : ReEngagementEmail"), fn.indexOf("'re_engagement',"));
    expect(reEngage).toContain("dashboardUrl: `${getAppUrl()}/jobs`,");
    // FTU-0133
    const lead = component(drip, "SignupLeadReminderEmail").replace(/\s+/g, " ");
    expect(lead).not.toContain("pick up where you left off");
    expect(lead).toContain("It only takes a minute to finish. Then you can hire help, find work, or buy and sell with neighbors.");
  });
});
