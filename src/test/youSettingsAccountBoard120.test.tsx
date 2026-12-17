/**
 * BOARD 120, left screen (You › Settings › Your account): the account row
 * shows what is true now (your email and how you sign in), ID shows only when
 * verified (no flow starts an ID check any more), and Delete account (since fix queue 1203 V-320, the last row on
 * the page, below Log out) is in --alert text, opening the existing delete dialog.
 * No "Pause my account": it does not exist (lead 2026-10-21).
 *
 * @mutate src/components/profile/SettingsTab.tsx | <Row testId="delete-account" label="Delete account" sub="Permanent" danger onClick={onRequestDelete} /> | {null}
 * @mutate src/components/profile/SettingsTab.tsx |   const NAMES: Record<string, string> = { email: wordInLang("settings.passwordMethod", "password"), google: "Google", apple: "Apple" }; |   const NAMES: Record<string, string> = {};
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const user = vi.hoisted(() => ({ current: { id: "u1", email: "lexi@example.com", identities: [{ provider: "email" }, { provider: "google" }] } as unknown }));
// Settings › Privacy's Saved address row (design audit area 09 M14) reads the member's own jobs; none here.
vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: user.current, profile: null, isAdmin: false }) }));
// The "Preview" mark's read (useSectionTabs) stubbed as not loaded: no section is marked here (src/test/previewMark.test.tsx owns it).
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, setHidden: vi.fn() }) };
});

import { SettingsTab, accountLines } from "@/components/profile/SettingsTab";
import type { Profile } from "@/components/profile/profileLanding/types";

// These cases test the ID check while it is ON. The owner switched it off on
// 2026-10-23 (switch `identity_check`); src/test/identityCheckOffEntryPoints.test.ts
// covers the off state.
vi.mock("@/hooks/useIdentityCheckOn", () => ({ useIdentityCheckOn: () => true, useIdentityCheckStatus: () => ({ on: true, settled: true }) }));
beforeEach(() => setIdentityCheckOn(true));
afterEach(() => setIdentityCheckOn(false));

afterEach(cleanup);

const renderIt = (profile: Partial<Profile> | null, onRequestDelete = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <SettingsTab profile={profile as Profile | null} onSelectTab={vi.fn()} onRequestLogout={vi.fn()} onRequestDelete={onRequestDelete} onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onRequestDelete;
};

describe("You › Settings › Your account, board 120", () => {
  it("the account line is the real email and sign-in methods, each only when known", () => {
    // Design audit area 09 L7: two lines, the email on its own (it wrapped mid-word beside the methods).
    expect(accountLines("lexi@example.com", [{ provider: "email" }, { provider: "google" }])).toEqual(["lexi@example.com", "Log in with password, Google"]);
    expect(accountLines(null, [{ provider: "apple" }])).toEqual(["Log in with Apple"]);
    expect(accountLines(undefined, [])).toBeNull();
  });

  it("renders the line, no ID row when unverified, and Delete account opens the delete dialog", () => {
    const onDelete = renderIt(null);
    const email = screen.getByText("lexi@example.com");
    expect(email.className).toContain("truncate");
    expect(screen.getByText("Log in with password, Google")).toBeTruthy();
    expect(screen.queryByText("ID")).toBeNull();
    const del = screen.getByText("Delete account");
    expect(del.getAttribute("style")).toContain("--alert-ink");
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/pause/i)).toBeNull();
  });

  it("shows ID · Verified only for a Stripe Identity verified member", () => {
    renderIt({ user_id: "u1", idv_status: "verified" } as Partial<Profile>);
    expect(screen.getByText("ID check")).toBeTruthy();
    expect(screen.getByText("Verified")).toBeTruthy();
  });

  it("payout setup alone does not show ID · Verified (owner 2026-10-21)", () => {
    renderIt({ user_id: "u1", stripe_identity_verified: true, idv_status: "not_started" } as Partial<Profile>);
    expect(screen.queryByText("Verified")).toBeNull();
  });
});
