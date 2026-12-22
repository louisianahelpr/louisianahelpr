/**
 * BOARD 52, You › Settings (spec v2 §9.17): Look (color mode, bigger text and
 * buttons), Your sections (a switch per OPEN section; a closed section says
 * "Coming soon" and shows "Soon" instead of a switch, §1.8), Updates (Notifications, Saved searches), Your
 * account, then Log out. Reached from the You tab's Settings row, and a tab
 * opened from here backs out to Settings, not to the landing.
 *
 * @mutate src/components/profile/SettingsTab.tsx |                 on ? ( |                 true ? (
 * @mutate src/components/profile/SettingsTab.tsx |       <Group title="Look and language"> |       <Group title="Display">
 * @mutate src/pages/profile/types.ts |   security: "Account and security", |   security: "Account Security",
 * @mutate src/pages/profile/useProfileTabNav.ts | { returnTo.current = "settings"; setTab | { returnTo.current = null; setTab
 * @mutate src/components/profile/SettingsTab.tsx | onClick={() => onSelectTab("blocked")} | onClick={() => onSelectTab("security")}
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";

const setHidden = vi.hoisted(() => vi.fn(() => true));
// Settings › Privacy's Saved address row (design audit area 09 M14) reads the member's own jobs; none here.
vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, isAdmin: false }) }));
// The "Preview" mark's read (useSectionTabs) stubbed as not loaded: no section is marked here (src/test/previewMark.test.tsx owns it).
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
const sw = vi.hoisted(() => ({ on: new Set(["declutter"]) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => sw.on.has(k) }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, setHidden }) };
});

import { SettingsTab } from "@/components/profile/SettingsTab";
import { TAB_TITLES } from "@/pages/profile/types";

afterEach(() => { cleanup(); sw.on = new Set(["declutter"]); });

function renderSettings(onSelectTab = vi.fn(), onRequestLogout = vi.fn()) {
  render(
    <MemoryRouter>
      <SettingsTab profile={null} onSelectTab={onSelectTab} onRequestLogout={onRequestLogout} onBack={() => {}} />
    </MemoryRouter>,
  );
  return { onSelectTab, onRequestLogout };
}

describe("You › Settings, board 52", () => {
  it("is a Profile tab named Settings", () => {
    expect(TAB_TITLES.settings).toBe("Settings");
  });

  it("groups in the board's order, then Log out", () => {
    renderSettings();
    const groups = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(groups.slice(0, 4)).toEqual(["Look and language", "Your sections", "Alerts", "Your account"]);
    expect(screen.getByText("Log out")).toBeTruthy();
  });

  it("open sections get a switch; closed Shops and Homes are not listed (M8/M9, owner 11-16)", () => {
    renderSettings();
    const sections = screen.getByRole("region", { name: "Your sections" });
    const jobs = within(sections).getByText("Jobs").closest("[data-settings-row]") as HTMLElement;
    expect(within(jobs).getByRole("switch")).toBeTruthy();
    expect(within(sections).queryByText("Shops")).toBeNull();
    expect(within(sections).queryByText("Homes")).toBeNull();
    fireEvent.click(within(sections).getByRole("switch", { name: "Show Declutter" }));
    expect(setHidden).toHaveBeenCalledWith("declutter", true, ["jobs", "declutter"]);
  });

  it("Declutter, while its switch read is out, says Coming soon with no switch", () => {
    sw.on = new Set();
    renderSettings();
    const sections = screen.getByRole("region", { name: "Your sections" });
    const declutter = within(sections).getByText("Declutter").closest("[data-settings-row]") as HTMLElement;
    expect(within(declutter).queryByRole("switch")).toBeNull();
    expect(declutter.textContent).toContain("Coming soon");
  });

  it("rows open their tabs and Log out asks to log out", () => {
    const { onSelectTab, onRequestLogout } = renderSettings();
    fireEvent.click(screen.getByText(TAB_TITLES.notifications)); // "Notification settings" since FTU-0604
    fireEvent.click(screen.getByText("Account and security"));
    // A3-C16: Your account › Blocked people opens the list of people you blocked.
    fireEvent.click(screen.getByText("Blocked people"));
    fireEvent.click(screen.getByText("Log out"));
    expect(onSelectTab.mock.calls.map((c) => c[0])).toEqual(["notifications", "security", "blocked"]);
    expect(onRequestLogout).toHaveBeenCalledTimes(1);
  });

  it("each row is named what the screen it opens is titled (one source, sentence case)", () => {
    renderSettings();
    const keys = ["notifications", "profile", "security", "warnings"] as const;
    expect(keys.length).toBe(4); // vacuity floor (#2894)
    for (const key of keys) {
      expect(screen.getByText(TAB_TITLES[key])).toBeTruthy();
    }
    expect([TAB_TITLES.profile, TAB_TITLES.security, TAB_TITLES.warnings, TAB_TITLES.support]).toEqual([
      "Edit profile", "Account and security", "Account standing", "Contact support",
    ]);
  });

  it("Download my data downloads in place, not via the Privacy policy (A3-I4; behaviour in settingsDownloadsDataDirectly)", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../components/profile/SettingsTab.tsx"), "utf8"));
    expect(src).toContain('label="Download my data"');
    expect(src).toContain("onClick={() => void dataExport.startExport()}");
    expect(src).not.toContain("navigate(dataRightsTarget(true))");
  });

  it("a tab opened from Settings backs out to Settings", () => {
    const nav = blankComments(readFileSync(resolve(__dirname, "../pages/profile/useProfileTabNav.ts"), "utf8"));
    expect(nav).toMatch(/const openFromSettings = useCallback\(\(key: string\) => \{\s*returnTo\.current = "settings";/);
    const page = blankComments(readFileSync(resolve(__dirname, "../pages/profile/Profile.tsx"), "utf8"));
    expect(page).toContain("onSelectTab={openFromSettings}");
  });
});
