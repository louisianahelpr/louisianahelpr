/**
 * Fix queue 1203, Q5-122 + Q5-119 (quick wins): small copy, style and behaviour fixes on the front door, the guest job
 * page, the desktop rail and the You hub. One test per finding (copy/style findings share one), each named for its id.
 *
 * @mutate src/components/landing/LandingBrowseShell.tsx |   line: "Jobs your neighbors posted. Apply, get picked, and get paid when it’s done.", |   line: "You pick who helps. Paid only when it’s done.",
 * @mutate src/components/landing/SectionsShowcase.tsx |   const shown = labels.map((l) => LATER_DETAIL[l] ?? l); |   const shown = labels;
 * @mutate src/components/landing/FreshDeclutterSection.tsx | export const FRESH_TOWN = "text-ds-13 leading-snug"; | export const FRESH_TOWN = "text-ds-11 leading-snug";
 * @mutate src/components/dashboard/GuestJobPage.tsx | {wordInLang("pub.job.report", "Report this job")} | {null}
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |         {wordInLang("pub.empty.notify", "Notify me when work lands")} |         Notify me when work lands
 * @mutate src/pages/profile/types.ts |   gift_card: "Gift cards", |   gift_card: "Gift card",
 * @mutate src/components/profile/ProfilePageSkeleton.tsx |   const tileCount = useOpenActivitySections().open.length * TILES_PER_SECTION; |   const tileCount = 8;
 * @mutate src/components/profile/ProfilePageSkeleton.tsx | {tr("yp.you.activity")} | Your activity
 * @mutate src/components/profile/SavedHelpersTab.tsx |   const skillOnlyMiss = !!categoryFilter && !search.trim(); |   const skillOnlyMiss = false;
 * @mutate src/components/profile/SecurityTab.tsx | const isThisDevice = group.fingerprint === thisDeviceFingerprint(sessionGroups, parseUserAgent(navigator.userAgent).label); | const isThisDevice = group.label === parseUserAgent(navigator.userAgent).label;
 * @mutate src/components/profile/securitySessions.ts |     if (!best \|\| Date.parse(g.lastSeenAt) > Date.parse(best.lastSeenAt)) best = g; |     best = g;
 * @mutate src/components/DesktopSidebarNav.tsx |   const isActive = (path: string) => path === currentPath; |   const isActive = (path: string) => path === exploreItem.path || path === currentPath;
 * @mutate src/pages/helprs/FindHelprs.tsx |                       {w("pub.helprs.offerJob", "Offer a job")} |                       Offer a job
 * @mutate src/components/profile/SavedHelpersTab.tsx |                     {wordInLang("sh.saved.showAll", "Show all Helprs")} |                     Show all Helprs
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({}) } }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("@/components/jobs/ShareJobButton", () => ({ ShareJobButton: () => <button type="button">Share</button> }));
vi.mock("@/components/sections/AppTopBar", () => ({
  AppTopBar: ({ title }: { title?: string }) => <header><h1>{title}</h1></header>,
}));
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

import { DECLUTTER_SHELL, JOBS_SHELL } from "@/components/landing/LandingBrowseShell";
import { onTheWayLine } from "@/components/landing/SectionsShowcase";
import { FRESH_TOWN } from "@/components/landing/FreshDeclutterSection";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enSettings } from "@/lib/i18n/enSettings";
import { TAB_TITLES } from "@/pages/profile/types";
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { getPublicOrigin } from "@/lib/authRedirects";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
import { ProfilePageSkeleton } from "@/components/profile/ProfilePageSkeleton";
import SavedHelpersTab from "@/components/profile/SavedHelpersTab";
import { thisDeviceFingerprint } from "@/components/profile/securitySessions";
import { setLang, ensureLangLoaded } from "@/lib/i18n/language";

afterEach(cleanup);

const ROOT = resolve(__dirname, "..", "..", "..");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

describe("Q5-119 front door copy and style", () => {
  it("V-055 FTU-0052 FTU-0053 FTU-0063 V-056 FTU-0062 V-057 FTU-0057: plain landing words, readable town and placeholder", () => {
    // V-055 / FTU-0052: the jobs line talks to the person looking for work, and says who gets paid.
    expect(JOBS_SHELL.line).toBe("Jobs your neighbors posted. Apply, get picked, and get paid when it’s done.");
    expect(enLanding["landing.shell.jobsLine"]).toBe(JOBS_SHELL.line);
    expect(enLanding["landing.shell.jobsLineId"]).not.toMatch(/Paid only when/);
    expect(src("src/components/landing/LandingProof.tsx")).not.toMatch(/Paid only when/);
    // FTU-0053: the grid is not ordered by popularity, so it is not called popular.
    expect(DECLUTTER_SHELL.title).toBe("Finds on Declutter");
    expect(enLanding["landing.shell.declutterTitle"]).toBe("Finds on Declutter");
    expect(esLanding["landing.shell.declutterTitle"]).toBe("Hallazgos en Declutter");
    // FTU-0063: the sections heading does not repeat the hero subhead.
    expect(enLanding["landing.sectionsHeading"]).toBe("What you can do on Helpr today");
    expect(src("src/components/landing/SectionsShowcase.tsx")).toContain('w("landing.sectionsHeading", "What you can do on Helpr today")');
    // V-056 / FTU-0062: Shops and Homes say what they are.
    expect(onTheWayLine(["Shops", "Homes"])).toBe("Shops (from Louisiana makers) and Homes (rentals from local owners) are on the way.");
    expect(esLanding["landing.nameLong.homes"]).toBe("Casas (alquileres de dueños locales)");
    // V-057: the item town is 13px, not 11px.
    expect(FRESH_TOWN.split(/\s+/)).toContain("text-ds-13");
    expect(FRESH_TOWN).not.toMatch(/text-ds-11/);
    // FTU-0057: the hero search placeholder is not faded (React's hero and the HTML shell drawn from it).
    expect(src("src/components/landing/HeroSection.tsx")).toContain("placeholder:text-[color:var(--lp-muted)]");
    expect(src("src/components/landing/HeroSection.tsx")).not.toMatch(/placeholder:opacity-70/);
    expect(readFileSync(resolve(ROOT, "index.html"), "utf8")).not.toMatch(/placeholder:opacity-70/);
  });

  it("FTU-0159: a guest on a shared job page can report it without signing up", () => {
    render(
      <MemoryRouter>
        <GuestJobPage job={{ id: "11111111-2222-3333-4444-555555555555", title: "Move a couch", category: null, budget: 80, location: "Lafayette, LA" }} onSignUp={() => {}} onBrowse={() => {}} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Report this job" });
    const href = new URL(link.getAttribute("href")!, "https://x.test");
    expect(href.pathname).toBe("/support");
    expect(href.searchParams.get("topic")).toBe("report_someone");
    expect(href.searchParams.get("subject")).toBe(`Report job: ${getPublicOrigin()}/jobs/11111111-2222-3333-4444-555555555555`);
    expect(href.searchParams.get("subject")).toMatch(/^Report job: https?:\/\//);
    expect(enPublic["pub.job.report"]).toBe("Report this job");
    expect(esPublic["pub.job.report"]).toBe("Reportar este trabajo");
  });

  it("FTU-0162: the guest empty-state ways forward read Spanish for a Spanish reader", async () => {
    setLang("es");
    await ensureLangLoaded();
    try {
      const { unmount } = render(<GuestEmptyStateActions hasFilters={false} nearbyActive={false} nextMiles={25} onWiden={() => {}} onShowAllLocations={() => {}} onClearFilters={() => {}} onNotify={() => {}} onDeclutter={() => {}} />);
      expect(screen.getByText("Avíseme cuando haya trabajo")).toBeTruthy();
      expect(screen.getByText("Vea Declutter mientras espera")).toBeTruthy();
      unmount();
      render(<GuestEmptyStateActions hasFilters nearbyActive nextMiles={25} onWiden={() => {}} onShowAllLocations={() => {}} onClearFilters={() => {}} onNotify={() => {}} />);
      expect(screen.getByText("Ampliar a 25 mi")).toBeTruthy();
      expect(screen.getByText("Mostrar todas las zonas")).toBeTruthy();
    } finally {
      setLang("en");
    }
    // Every new guest key has its Spanish twin, and the other screens draw through it.
    const keys = Object.keys(enPublic).filter((k) => /^pub\.(empty|seller|loadingJobs|helprs\.(townPh|search|new|moreSkills)|job\.(offlineBody|signedOut|loadFail))/.test(k));
    expect(keys.length).toBeGreaterThan(14);
    for (const k of keys) expect(esPublic[k as keyof typeof esPublic], k).toBeTruthy();
    expect(src("src/pages/jobs/JobDetail.tsx")).toContain('w("pub.job.signedOutTitle", "You’ve been signed out.")');
    expect(src("src/components/declutter/DeclutterGuest.tsx")).toContain('wordInLang("pub.seller.soldBy", "Sold by")');
    expect(src("src/pages/helprs/FindHelprs.tsx")).toContain('w("pub.helprs.townPh", "e.g. Lafayette")');
    expect(src("src/pages/helprs/FindHelprs.tsx")).toContain('{w("pub.helprs.offerJob", "Offer a job")}');
    expect(src("src/pages/helprs/FindHelprs.tsx")).not.toMatch(/^\s*Offer a job\s*$/m);
    expect(enPublic["pub.helprs.offerJob"]).toBe("Offer a job");
    expect(esPublic["pub.helprs.offerJob"]).toBe("Ofrecer un trabajo");
    expect(src("src/components/GuestBrowseSkeleton.tsx")).not.toMatch(/>Loading jobs…</);
    expect(src("src/pages/home/DashboardGuest.tsx")).not.toMatch(/>Loading jobs…</);
  });
});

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
    render(<MemoryRouter><SavedHelpersTab /></MemoryRouter>);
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
      render(<MemoryRouter><SavedHelpersTab /></MemoryRouter>);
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
