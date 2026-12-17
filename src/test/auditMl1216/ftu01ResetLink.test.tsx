/**
 * FTU-0017 (audit 12-16 lane ftu-01): password-reset links are scanner-safe like the sign-up link. The recovery
 * email opens /reset-password?token_hash=...&type=recovery, a GET only draws "Continue", and the member's tap
 * spends the token (verifyOtp). An already signed-in browser never unlocks the form before that tap.
 *
 * @mutate supabase/functions/auth-email-hook/index.ts |     : emailType === 'recovery' && !!emailData.token_hash |     : false
 * @mutate src/pages/auth/ResetPassword.tsx |       if (session && !claimPendingRef.current) { |       if (session) {
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { blankComments } from "../helpers/blankNonCode";

const verifyOtp = vi.fn();
let existingSession: unknown = null;
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: existingSession }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      verifyOtp: (...a: unknown[]) => verifyOtp(...a),
    },
  },
}));

import ResetPassword from "@/pages/auth/ResetPassword";
import { recoveryTokenHash } from "@/lib/recoveryLink";
import { resetLinkUrl } from "../../../supabase/functions/_shared/confirmLink";
import { setLang } from "@/lib/i18n/language";

const open = (search: string) => {
  window.history.replaceState(null, "", `/reset-password${search}`);
  return render(<MemoryRouter initialEntries={[`/reset-password${search}`]}><ResetPassword /></MemoryRouter>);
};

beforeEach(() => {
  verifyOtp.mockReset();
  existingSession = null;
  setLang("en");
});

describe("FTU-0017 scanner-safe reset link", () => {
  it("the hook mails the app's reset page with the token as data, and the page reads it back", () => {
    const url = resetLinkUrl("https://www.louisianahelpr.com", "abc123def456");
    expect(url).toBe("https://www.louisianahelpr.com/reset-password?token_hash=abc123def456&type=recovery");
    expect(recoveryTokenHash(new URL(url).search)).toBe("abc123def456");
    expect(recoveryTokenHash("?token_hash=abc123def456&type=signup")).toBeNull();
    const hook = blankComments(readFileSync("supabase/functions/auth-email-hook/index.ts", "utf8"));
    expect(hook).toMatch(/emailType === 'recovery' && !!emailData\.token_hash\s*\?\s*resetLinkUrl\(getAppUrl\(\), emailData\.token_hash\)/);
  });

  it("opening the link spends nothing; the tap does, then the form shows", async () => {
    verifyOtp.mockResolvedValue({ data: { session: { user: { email: "a@example.com" } } }, error: null });
    open("?token_hash=abc123def456&type=recovery");
    const btn = await screen.findByRole("button", { name: "Continue to set a new password" });
    expect(verifyOtp).not.toHaveBeenCalled();
    fireEvent.click(btn);
    await waitFor(() => expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "abc123def456", type: "recovery" }));
    expect(await screen.findByLabelText("New password")).toBeTruthy();
  });

  it("a signed-in browser still has to tap; the existing session never unlocks the form", async () => {
    existingSession = { user: { email: "someone-else@example.com" } };
    open("?token_hash=abc123def456&type=recovery");
    await screen.findByRole("button", { name: "Continue to set a new password" });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByLabelText("New password")).toBeNull();
  });

  it("a dead token shows the expired panel", async () => {
    verifyOtp.mockResolvedValue({ data: { session: null }, error: { message: "Email link is invalid or has expired" } });
    open("?token_hash=abc123def456&type=recovery");
    fireEvent.click(await screen.findByRole("button", { name: "Continue to set a new password" }));
    expect(await screen.findByText(/This password-reset link has expired/)).toBeTruthy();
  });
});
