/**
 * Fix queue 1203 Q3-35 review: FTU-1227 / FTU-0874, the guest's kept listing when the confirm email opens in a
 * different browser (Facebook's own browser, then Safari). The way back for a listing is the FTU-0141 chain
 * (packet Q1-14), named `?resume=sell` rather than the finding's `?sell=1`:
 *   1. the stored redirect GUEST_SELL_RESUME_PATH makes the sign-up's confirm redirect carry ?resume=sell;
 *   2. the auth email hook copies it into the confirm link (as it copies job and item);
 *   3. /signup-pending, confirmed with ?resume=sell and nothing stored, opens /declutter/sell?resume=draft;
 *   4. /signup-pending, in the browser that holds the listing, says to come back to this page;
 *   5. the sell screen at ?resume=draft with nothing kept says the listing isn't in this browser (rendered in
 *      src/test/guestSellDraftSurvivesSignup.test.tsx, "FTU-0141: back signed in, in a browser with no kept listing").
 * This file proves 1 to 4 for the listing (Q1-14's tests prove them mostly for the job post).
 *
 * @mutate src/lib/signupResume.ts |   if (safe === CONFIRM_LINK_RESUME_PATHS.sell) return "sell"; |
 * @mutate src/pages/auth/SignupPending.tsx |     return resume ? CONFIRM_LINK_RESUME_PATHS[resume] : "/home"; |     return "/home";
 * @mutate src/pages/auth/SignupPending.tsx |               {keptHere && ( |               {false && (
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { GUEST_SELL_RESUME_PATH } from "@/lib/guestSellDraft";
import { rememberSignupRedirect } from "@/lib/jobIntent";
import { peekSignupResume } from "@/lib/signupResume";
import { getSignupConfirmRedirect } from "@/lib/authRedirects";
import { enVerify } from "@/lib/i18n/enVerify";
import { esVerify } from "@/lib/i18n/esVerify";
import {
  CONFIRM_LINK_RESUME_PATHS, confirmLinkResume, confirmLinkResumeFromRedirect, confirmLinkUrl, withConfirmLinkResume,
} from "../../../supabase/functions/_shared/confirmLink";

const getSessionMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      resend: async () => ({ error: null }),
      getSession: (...args: unknown[]) => getSessionMock(...args),
      refreshSession: async () => ({ data: {}, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  navigateMock.mockReset();
  getSessionMock.mockReset().mockResolvedValue({ data: { session: null }, error: null });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

async function openPending(path: string) {
  const { default: SignupPending } = await import("@/pages/auth/SignupPending");
  render(<MemoryRouter initialEntries={[{ pathname: "/signup-pending", search: path.split("?")[1] ? `?${path.split("?")[1]}` : "", state: { email: "guest@example.com" } }]}><SignupPending /></MemoryRouter>);
}

describe("Q3-35 FTU-1227 / FTU-0874: a guest's listing when the email opens in another browser", () => {
  it("FTU-1227: a guest sell sign-up's confirm redirect carries ?resume=sell, and the email link keeps it", () => {
    expect(CONFIRM_LINK_RESUME_PATHS.sell).toBe(GUEST_SELL_RESUME_PATH);
    rememberSignupRedirect(GUEST_SELL_RESUME_PATH);
    expect(peekSignupResume()).toBe("sell");
    const redirectTo = getSignupConfirmRedirect(null, null, peekSignupResume());
    expect(new URL(redirectTo).searchParams.get("resume")).toBe("sell");
    expect(confirmLinkResumeFromRedirect(redirectTo)).toBe("sell");
    const link = withConfirmLinkResume(confirmLinkUrl("https://app.example", "tokenhash123", "signup"), confirmLinkResumeFromRedirect(redirectTo));
    expect(confirmLinkResume(new URL(link).search)).toBe("sell");
    // The hook builds the signup link from the redirect's resume, as it does the job and item.
    expect(read("supabase/functions/auth-email-hook/index.ts")).toContain("confirmLinkResumeFromRedirect(emailData.redirect_to)");
    // Control: an ordinary redirect adds nothing.
    rememberSignupRedirect("/declutter");
    expect(peekSignupResume()).toBeNull();
    expect(new URL(getSignupConfirmRedirect(null, null, peekSignupResume())).searchParams.get("resume")).toBeNull();
  });

  it("FTU-1227: confirmed in another browser (nothing stored) with ?resume=sell, the page opens the sell screen's resume", async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { email: "guest@example.com", email_confirmed_at: "2026-12-07T12:00:00Z" } } }, error: null });
    await openPending("/signup-pending?resume=sell");
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(GUEST_SELL_RESUME_PATH, { replace: true }));
  });

  it("FTU-1227 control: the same confirmed link with no ?resume goes Home", async () => {
    getSessionMock.mockResolvedValue({ data: { session: { user: { email: "guest@example.com", email_confirmed_at: "2026-12-07T12:00:00Z" } } }, error: null });
    await openPending("/signup-pending");
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/home", { replace: true }));
  });

  it("FTU-0874: in the browser that holds the listing, the waiting page says to come back here after tapping the link", async () => {
    rememberSignupRedirect(GUEST_SELL_RESUME_PATH);
    await openPending("/signup-pending");
    const line = await screen.findByTestId("pending-kept-here");
    expect(line.textContent).toBe(enVerify["verify.keptListingHere"]);
    expect(line.textContent).toMatch(/saved in this browser/);
    expect(line.textContent).toMatch(/come back to this page/);
    expect(esVerify["verify.keptListingHere"]).toMatch(/vuelva a esta página/);
    for (const v of [enVerify["verify.keptListingHere"], esVerify["verify.keptListingHere"]]) expect(v).not.toMatch(/—/);
  });

  it("FTU-0874 control: a browser holding nothing shows no kept line", async () => {
    await openPending("/signup-pending");
    await screen.findByText("guest@example.com");
    expect(screen.queryByTestId("pending-kept-here")).toBeNull();
  });
});
