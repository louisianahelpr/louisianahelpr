/**
 * Fix queue 1203, Q5-122: small fixes on the desktop rail and the You hub (gift guides row, gift cards, You
 * skeleton, Saved Helprs skill filter, "This device"). One test per finding, each named for its id.
 *
 * @mutate src/pages/profile/types.ts |   gift_card: "Gift cards", |   gift_card: "Gift card",
 * @mutate src/components/profile/ProfilePageSkeleton.tsx |   const tileCount = useOpenActivitySections().open.length * TILES_PER_SECTION; |   const tileCount = 8;
 * @mutate src/components/profile/ProfilePageSkeleton.tsx | {tr("yp.you.activity")} | Your activity
 * @mutate src/components/profile/SavedHelpersTab.tsx |   const skillOnlyMiss = !!categoryFilter && !search.trim(); |   const skillOnlyMiss = false;
 * @mutate src/components/profile/SecurityTab.tsx | const isThisDevice = group.fingerprint === thisDeviceFingerprint(sessionGroups, parseUserAgent(navigator.userAgent).label); | const isThisDevice = group.label === parseUserAgent(navigator.userAgent).label;
 * @mutate src/components/profile/securitySessions.ts |     if (!best \|\| Date.parse(g.lastSeenAt) > Date.parse(best.lastSeenAt)) best = g; |     best = g;
 * @mutate src/components/DesktopSidebarNav.tsx |   const isActive = (path: string) => path === currentPath; |   const isActive = (path: string) => path === exploreItem.path \|\| path === currentPath;
 * @mutate src/components/profile/SavedHelpersTab.tsx |                     {wordInLang("sh.saved.showAll", "Show all Helprs")} |                     Show all Helprs
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ isAdmin: false, user: null, profile: null }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" }));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({ ...(await orig<object>()), useOpenToEveryoneAnswer: () => null }));
vi.mock("@/hooks/usePayoutRowState", () => ({ usePayoutRowState: () => "hidden" }));
const saved = vi.hoisted(() => ({ setCategoryFilter: vi.fn(), setSearch: vi.fn(), category: "moving" as string | null, search: "" }));
vi.mock("@/components/profile/savedHelpersTab/useSavedHelpers", () => ({
  useSavedHelpers: () => ({
    helpers: Array.from({ length: 6 }, (_, i) => ({ helper_id: `h${i}` })),
    loading: false, loadError: null, retrying: false, wasOffline: false,
    search: saved.search, setSearch: saved.setSearch, sortBy: "recent", setSortBy: () => {},
    categoryFilter: saved.category, setCategoryFilter: saved.setCategoryFilter,
    editingNoteFor: null, noteDraft: "", setNoteDraft: () => {}, savingNote: false,
    loadSavedHelpers: () => {}, openNoteEditor: () => {}, cancelNoteEditor: () => {}, saveNote: () => {}, handleRemove: () => {},
    filtered: [], activeSortLabel: "Recently saved",
  }),
}));

import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enSettings } from "@/lib/i18n/enSettings";
import { TAB_TITLES } from "@/pages/profile/types";
import { ProfilePageSkeleton } from "@/components/profile/ProfilePageSkeleton";
import SavedHelpersTab from "@/components/profile/SavedHelpersTab";
import { thisDeviceFingerprint } from "@/components/profile/securitySessions";
import { setLang, ensureLangLoaded } from "@/lib/i18n/language";

afterEach(cleanup);

const ROOT = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

describe("Q5-122 mixed small items", () => {
  it("V-037: the rail's gift guides row is short enough for one line, and exactly one row is current", () => {
    expect(enCore["nav.giftGuides"]).toBe("Gift guides");
    expect(es["nav.giftGuides"]).toBe("Guías de regalos");
    const rail = src("src/components/DesktopSidebarNav.tsx");
    expect(rail).toContain("const isActive = (path: string) => path === currentPath;");
    expect(rail).not.toMatch(/visibleSections\.some\(\(sec\) => inSection/);
    // The mounted rail (one current row on /helprs, /shops, /rentals; Explore a heading with no icon) is
    // src/test/fixQueue1203/q5-122-rail.test.tsx.
  });

  it("FTU-1380: the tab is 'Gift cards' and its You row speaks to people who got one too", () => {
    expect(TAB_TITLES.gift_card).toBe("Gift cards");
    expect(enAccount["gc.title"]).toBe("Gift cards");
    expect(esAccount["gc.title"]).toBe("Tarjetas de regalo");
    expect(enSettings["settings.giftCard"]).toBe("Gift cards");
    expect(enSettings["settings.giftCardSub"]).toBe("Send one, or use one you got");
    const derived = src("src/components/profile/profileLanding/useProfileLandingDerived.tsx");
    expect(derived).toContain('label: "Gift cards",');
    expect(derived).toContain('desc: "Send one, or use one you got",');
  });

  it("FTU-1413: the You skeleton draws 4 activity tiles and the page-link card, with the dictionary label", () => {
    // The tile count and the page-link bone are the train's FTU-0601 (tiles counted from the open sections); with
    // Shops and Homes unlisted that is Jobs and Declutter, two tiles each.
    const { container } = render(<MemoryRouter><ProfilePageSkeleton /></MemoryRouter>);
    expect(container.querySelectorAll(".h-\\[62px\\]").length).toBe(4);
    expect(container.querySelector("[data-skeleton-your-page]")).toBeTruthy();
    expect(src("src/components/profile/ProfilePageSkeleton.tsx")).toContain('{tr("yp.you.activity")}');
  });

  it("FTU-0632: a skill filter with no matches names the skill and its button turns the filter off", () => {
    saved.category = "moving";
    saved.search = "";
    saved.setCategoryFilter.mockClear();
    saved.setSearch.mockClear();
    render(<MemoryRouter><SavedHelpersTab onBack={() => {}} /></MemoryRouter>);
    expect(screen.getByText(/^No saved Helprs for /)).toBeTruthy();
    expect(screen.queryByText("Nothing matches that search.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all Helprs" }));
    expect(saved.setCategoryFilter).toHaveBeenCalledWith(null);
  });

  it("FTU-0632: the skill-only empty state reads Spanish for a Spanish reader", async () => {
    expect(enAccount["sh.saved.noneForSkill"]).toBe("No saved Helprs for {skill}");
    expect(esAccount["sh.saved.noneForSkill"]).toBe("No tiene Helprs guardados para {skill}");
    expect(esAccount["sh.saved.noneForSkillBody"]).toBe("Pruebe otra habilidad, o vea a todos los que guardó.");
    expect(esAccount["sh.saved.showAll"]).toBe("Ver todos los Helprs");
    saved.category = "moving";
    saved.search = "";
    setLang("es");
    await ensureLangLoaded();
    try {
      render(<MemoryRouter><SavedHelpersTab onBack={() => {}} /></MemoryRouter>);
      expect(screen.getByText(/^No tiene Helprs guardados para /)).toBeTruthy();
      expect(screen.getByText("Pruebe otra habilidad, o vea a todos los que guardó.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Ver todos los Helprs" })).toBeTruthy();
    } finally {
      setLang("en");
    }
  });

  it("FTU-0617: only the newest group with this device's label is 'This device'", () => {
    const groups = [
      { fingerprint: "iPhone · Safari|1.1.1.1", label: "iPhone · Safari", lastSeenAt: "2026-12-01T10:00:00Z" },
      { fingerprint: "iPhone · Safari|2.2.2.2", label: "iPhone · Safari", lastSeenAt: "2026-12-03T10:00:00Z" },
      { fingerprint: "Mac · Chrome|3.3.3.3", label: "Mac · Chrome", lastSeenAt: "2026-12-04T10:00:00Z" },
    ];
    expect(thisDeviceFingerprint(groups, "iPhone · Safari")).toBe("iPhone · Safari|2.2.2.2");
    // Order does not decide it: the newest same-label group wins wherever it sits in the list.
    expect(thisDeviceFingerprint([groups[1], groups[0], groups[2]], "iPhone · Safari")).toBe("iPhone · Safari|2.2.2.2");
    expect(thisDeviceFingerprint(groups, "iPad · Safari")).toBeNull();
    expect(src("src/components/profile/SecurityTab.tsx")).toContain("const isThisDevice = group.fingerprint === thisDeviceFingerprint(sessionGroups, parseUserAgent(navigator.userAgent).label);");
  });
});
