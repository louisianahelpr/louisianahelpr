import AppShell from "@/components/AppShell";
import { Skeleton } from "@/components/ui/skeleton";
import { HOME_NEEDS_YOU_MIN_PX } from "@/lib/homeSkeleton";
import { COMPACT_TOP_ROW } from "@/components/sections/browseHeaderSpacing";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useState } from "react";
import { RouteWaitNotice } from "@/components/RouteWaitNotice";
import { isDesktopRailRoute } from "@/lib/desktopNavRoutes";
import { useLanguage } from "@/lib/i18n/language";
import { readHomeWelcome } from "@/pages/home/homeDashboard/homeWelcome";

/**
 * Suspense / auth-pending fallback for the `/home` route, which is the Home
 * DASHBOARD now (owner final decisions, 2026-10-19), not the job feed.
 *
 * It mirrors src/pages/home/HomeDashboard.tsx the way JobsSectionSkeleton
 * mirrors Jobs (Q2214): the same SectionScreen frame (AppShell, the container,
 * the page-measure scroll column), the same top bar on Home (AppTopBar: the
 * search bar on the left, the bell, the profile avatar at the far right; no "+"),
 * then (desktop website only) the greeting line, the Next up card, Coming up and the "Your
 * sections" chips, so a cold /home goes bones -> content with nothing moving. The
 * old version drew the retired feed's title bar (emblem + search, filters,
 * bell), so a cold /home showed one shape and then another.
 *
 * Import-light on purpose so it can paint before the Home chunk: no Supabase,
 * no NotificationPanel, no useCurrentUser (the bell and avatar are bones).
 * Guard: src/test/routeSkeletonMirrorsItsTitleBar.test.ts.
 *
 * Used as the `/home` route's Suspense fallback and ProtectedRoute fallback,
 * and as MarketingRedirect's fallback on `/` and `/browse` (a signed-in visitor
 * there is on the way to Home).
 */
const DashboardRouteSkeleton = () => {
  const desktop = useIsWebDesktop();
  const { t } = useLanguage();
  // Design audit area 02 #1: on `/` (and /browse) the signed-in rail is not mounted (not a rail route), so the desktop
  // bones spanned the whole window and then jumped right when Home arrived with its rail. Off a rail route the bones
  // draw the rail's place too, so the page lands where Home will be.
  const railBones = desktop && typeof window !== "undefined" && !isDesktopRailRoute(window.location.pathname);
  // FTU-0092: a new member's Home opens on the Get started checklist (no Next up, no Coming up), so when Home last
  // settled that way on this device the bones draw the checklist's shape instead.
  const [welcome] = useState(readHomeWelcome);
  return (
  <div role="status" aria-live="polite" aria-busy="true" data-testid="dashboard-route-skeleton" style={railBones ? { paddingLeft: "var(--desktop-sidebar-w)" } : undefined}>
    <span className="sr-only">{t("home.loading")}</span>
    {railBones && (
      <aside aria-hidden data-testid="dashboard-route-skeleton-rail" className="fixed inset-y-0 left-0 z-10 flex flex-col gap-3 border-r border-border/70 bg-background px-4 pt-6" style={{ width: "var(--desktop-sidebar-w)" }}>
        <Skeleton className="h-8 w-32 rounded-ds-md mb-4" />
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-10 w-full rounded-ds-md" />
        ))}
      </aside>
    )}
    {/* FTU-1128 / FTU-0091 (audit 12-03): a quiet "still loading" line at 10 s, the card only at 30 s or when the
        connection is confirmed offline (it used to call an 8 s wait a failure, "our end", while Home was on its way).
        Design audit area 02 #1 still holds: bones that truly stick end in Try again. */}
    <RouteWaitNotice titleKey="home.tooLong" offsetLeft={railBones ? "var(--desktop-sidebar-w)" : undefined} />
    {/* SectionScreen's frame, class for class. */}
    <AppShell scrollable={false} contentClassName="overflow-hidden" className="bg-premium-page pt-safe-top">
      <div className="container mx-auto px-4 lg:px-6 xl:px-6 pb-0 flex-1 min-h-0 flex flex-col overflow-hidden" aria-hidden>
        <div className="page-measure w-[calc(100%+1.5rem)] h-full overflow-hidden px-3 -mx-3 pb-safe-nav">
          {/* AppTopBar on Dashboard (the compact top, owner 11-14; search is just the icon, owner 11-21): ONE row, the H
              emblem (32px tall, 256x220 so 37px wide; flex-1, HelprMark sm emblemOnly), the 44px search icon, then the Inbox icon and the avatar,
              each a 44px control ("+ Create" floats over the page). */}
          <div className={COMPACT_TOP_ROW}>
            <div className="flex min-w-0 flex-1 items-center" data-skeleton-part="logo">
              <Skeleton className="h-8 w-[37px] rounded-ds-md" />
            </div>
            <div className="flex min-w-0 shrink-0 justify-end" data-skeleton-part="search-icon">
              <span className="h-11 w-11 flex items-center justify-center">
                <Skeleton className="h-5 w-5 rounded-full" />
              </span>
            </div>
            <div className="flex items-center shrink-0">
              <span className="h-11 w-11 flex items-center justify-center">
                <Skeleton className="h-6 w-6 rounded-full" />
              </span>
              <span className="h-11 w-11 flex items-center justify-center">
                <Skeleton className="w-9 h-9 rounded-full" />
              </span>
            </div>
          </div>
          <div className="flex min-h-full flex-col gap-4 pt-1 pb-6">
            {/* Design audit r2 #40: the same 10px over the first card as HomeDashboard on a phone. */}
            <div className={`flex flex-col gap-section${desktop ? "" : " pt-2.5"}`}>
              {/* The desktop website's greeting line. A phone has none (owner 11-14, Depop/Vinted audit item 6), so its
                  copy here and in index.html (#lh-home-shell) opens on the Next up card. */}
              {desktop && (
                <div data-skeleton-part="greeting">
                  <Skeleton className="h-[25px] w-56 max-w-full rounded-ds-md" />
                </div>
              )}
              {welcome ? (
                /* Get started (NewMemberHome): its title, then four checklist rows. */
                <div className="liquid-glass p-card flex flex-col gap-3" data-skeleton-part="get-started">
                  <Skeleton className="h-6 w-40 max-w-full rounded-ds-md" />
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="w-6 h-6 shrink-0 rounded-full" />
                      <Skeleton className="h-4 w-48 max-w-full rounded-ds-md" />
                    </div>
                  ))}
                </div>
              ) : (
              <>
              {/* The Next up card: label, title, one line, the action pill. Design audit r2 #44: as tall as the loaded
                  Needs-you card (~176px measured), so the page does not jump when it arrives (HOME_NEEDS_YOU_MIN_PX). */}
              <div className="liquid-glass p-card flex flex-col gap-1.5" data-skeleton-part="next-up" style={{ minHeight: HOME_NEEDS_YOU_MIN_PX }}>
                <Skeleton className="h-3.5 w-16 rounded-ds-md" />
                <Skeleton className="h-6 w-48 max-w-full rounded-ds-md" />
                <Skeleton className="h-4 w-40 max-w-full rounded-ds-md" />
                <Skeleton className="h-11 w-36 mt-2 rounded-full" />
              </div>
              {/* Coming up (board 7: before the sections): GroupSection's header + one card of rows. */}
              <div className="flex flex-col gap-2">
                <div className="px-1">
                  <Skeleton className="h-4 w-24 rounded-ds-md" />
                </div>
                <div className="liquid-glass overflow-hidden" data-skeleton-part="coming-up">
                  {[0, 1].map((i) => (
                    <div key={i} className={`flex items-center gap-3 px-4 py-3 ${i === 0 ? "border-b border-border/70" : ""}`}>
                      <Skeleton className="w-10 h-10 shrink-0 rounded-full" />
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        <Skeleton className="h-4 w-40 max-w-full rounded-ds-md" />
                        <Skeleton className="h-3.5 w-52 max-w-full rounded-ds-md" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              </>
              )}
              {/* Your sections: header row, then the row of section chips (44px pills; design audit A D4, 11-08). */}
              <div className="flex flex-col gap-2">
                <div className="flex items-baseline justify-between px-1">
                  <Skeleton className="h-4 w-28 rounded-ds-md" />
                  <Skeleton className="h-4 w-16 rounded-ds-md" />
                </div>
                <div className="grid grid-cols-2 gap-2" data-skeleton-part="tiles">
                  {[0, 1].map((i) => (
                    <Skeleton key={i} className="h-11 w-full rounded-full" />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  </div>
  );
};

export default DashboardRouteSkeleton;
