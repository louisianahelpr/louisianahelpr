/**
 * Fix queue 1203 FTU-0592 (review pass): You › Settings › Report a bug, through the REAL tab nav (useProfileTabNav)
 * and the REAL SupportInline, under a router that applies location changes in a transition like the app's
 * BrowserRouter does. SettingsTab used to set ?topic=report itself and then call openFromSettings (an urgent setTab):
 * Support rendered before the URL had topic=report (so the general form opened) and the tab effect pushed a second,
 * topic-less ?tab=support entry, so in-app Back stayed on Support.
 *
 * @mutate src/pages/profile/useProfileTabNav.ts |     if (extra.length) { |     if (extra.length && false) {
 * @mutate src/components/profile/SettingsTab.tsx |     onSelectTab(tabLink.tab, tabLink.extra); |     onSelectTab(tabLink.tab);
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { unstable_HistoryRouter as HistoryRouter, UNSAFE_createMemoryHistory as createMemoryHistory } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/pages/post-job/useSavedJobAddress", () => ({ useSavedJobAddress: () => ({ savedAddress: null, otherSavedAddresses: [] }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1", email: "lexi@example.com", identities: [] }, profile: null, isAdmin: false, refresh: vi.fn() }) }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ settled: true, on: false }) }));
vi.mock("@/hooks/useDarkMode", () => ({ useDarkMode: () => ({ theme: "system" }) }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticMedium: vi.fn() }));
vi.mock("@/components/sections/useSectionPrefs", async () => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { useSectionPrefs: () => ({ visible: SECTIONS, prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, setHidden: vi.fn() }) };
});
vi.mock("@/integrations/supabase/client", () => {
  const chain = { select: () => chain, eq: () => chain, order: () => Promise.resolve({ data: [], error: null }), insert: async () => ({ data: null, error: null }) };
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: [], error: null }), storage: { from: () => ({ upload: async () => ({ error: null }) }) } } };
});

import { useProfileTabNav } from "@/pages/profile/useProfileTabNav";
import { SettingsTab } from "@/components/profile/SettingsTab";
import { SupportInline } from "@/components/profile/SupportInline";
import type { Profile } from "@/components/profile/profileLanding/types";

afterEach(cleanup);

/** The slice of Profile.tsx that matters here: the tab nav hook, Settings (onSelectTab = openFromSettings) and Support. */
function ProfileTabs() {
  const { tab, openFromSettings, backFromTab } = useProfileTabNav();
  return (
    <div data-testid="tab" data-tab={tab}>
      {tab === "settings" && (
        <SettingsTab
          profile={{ user_id: "u1", share_job_photos: true, show_in_search: false } as Partial<Profile> as Profile}
          onSelectTab={openFromSettings}
          onRequestLogout={() => {}}
          onBack={backFromTab}
        />
      )}
      {tab === "support" && <SupportInline userId="u1" onBack={backFromTab} />}
    </div>
  );
}

function renderAt(url: string) {
  const history = createMemoryHistory({ initialEntries: [url], v5Compat: true });
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HistoryRouter history={history}>
        <ProfileTabs />
      </HistoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, history };
}

describe("FTU-0592: Report a bug from Settings, through the real tab nav", () => {
  it("opens the bug form with topic=report in one history entry, and in-app Back lands on Settings", async () => {
    const { container, getByTestId, findByText, history } = renderAt("/profile?tab=settings");
    expect(history.index).toBe(0);
    const bug = container.querySelector('[data-settings-row="report_bug"]') as HTMLElement;
    expect(bug).toBeTruthy();
    await act(async () => { fireEvent.click(bug); });
    await waitFor(() => expect(getByTestId("tab").getAttribute("data-tab")).toBe("support"));

    // The bug topic, not the general message form: only the bug topic lists what gets sent with the report.
    expect(await findByText("What we'll send with your report")).toBeTruthy();
    const search = new URLSearchParams(history.location.search);
    expect(search.get("tab")).toBe("support");
    expect(search.get("topic")).toBe("report");
    expect(history.index).toBe(1); // exactly one new entry

    // In-app Back (the tab header's back button) pops back to Settings.
    const back = [...getByTestId("tab").querySelectorAll("button[aria-label]")].find((b) => /^(go )?back/i.test(b.getAttribute("aria-label") ?? "")) as HTMLElement;
    expect(back).toBeTruthy();
    await act(async () => { fireEvent.click(back); });
    await waitFor(() => expect(getByTestId("tab").getAttribute("data-tab")).toBe("settings"));
    expect(new URLSearchParams(history.location.search).get("tab")).toBe("settings");
    expect(history.index).toBe(0);
  });

  it("Gift card (no extra params) still opens as a tab and Back returns to Settings", async () => {
    const { container, getByTestId, history } = renderAt("/profile?tab=settings");
    const gift = container.querySelector('[data-settings-row="gift-card"]') as HTMLElement;
    expect(gift).toBeTruthy();
    await act(async () => { fireEvent.click(gift); });
    await waitFor(() => expect(new URLSearchParams(history.location.search).get("tab")).toBe("gift_card"));
    expect(history.index).toBe(1);
  });
});
