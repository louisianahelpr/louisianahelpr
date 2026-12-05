/**
 * Fix queue 1203, Q5-119: front door and guest copy and style (landing jobs line, Declutter title, sections
 * heading, Shops/Homes names, town size, hero placeholder, guest report link, guest Spanish). One test per finding
 * (the landing copy/style findings share one), each named for its id.
 *
 * @mutate src/components/landing/LandingBrowseShell.tsx |   line: "Jobs your neighbors posted. Apply, get picked, and get paid when it’s done.", |   line: "You pick who helps. Paid only when it’s done.",
 * @mutate src/components/landing/SectionsShowcase.tsx |   const shown = labels.map((l) => LATER_DETAIL[l] ?? l); |   const shown = labels;
 * @mutate src/components/landing/FreshDeclutterSection.tsx | export const FRESH_TOWN = "text-ds-13 leading-snug"; | export const FRESH_TOWN = "text-ds-11 leading-snug";
 * @mutate src/components/dashboard/GuestJobPage.tsx | {wordInLang("pub.job.report", "Report this job")} | {null}
 * @mutate src/components/dashboard/GuestEmptyStateActions.tsx |         {wordInLang("pub.empty.notify", "Notify me when work lands")} |         Notify me when work lands
 * @mutate src/pages/helprs/FindHelprs.tsx |                       {w("pub.helprs.offerJob", "Offer a job")} |                       Offer a job
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

import { DECLUTTER_SHELL, JOBS_SHELL } from "@/components/landing/LandingBrowseShell";
import { onTheWayLine } from "@/components/landing/SectionsShowcase";
import { FRESH_TOWN } from "@/components/landing/FreshDeclutterSection";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { GuestJobPage } from "@/components/dashboard/GuestJobPage";
import { getPublicOrigin } from "@/lib/authRedirects";
import { GuestEmptyStateActions } from "@/components/dashboard/GuestEmptyStateActions";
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
