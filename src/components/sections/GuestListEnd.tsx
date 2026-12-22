import { useNavigate } from "react-router-dom";
import { JobsEndCard } from "@/components/dashboard/JobsEndCard";
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { wordInLang } from "@/lib/i18n/inLang";
import { NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";

/** Whether the guest list may claim "That's every open job": only once every page is read (board 24's truth rule). */
export function guestListEndShowsCard(listed: number, complete: boolean): boolean {
  return listed > 0 && complete;
}

/**
 * First launch 12-03: a short signed-out Jobs list used to end in white space (68% of a 375x812 screen with 2 jobs).
 * It now ends on the members' end card ("That's every open job for now.", JobsEndCard; never while
 * more pages remain, which cannot say "every"), then the text "How it works" (not while a search or filter is on: the
 * person is busy narrowing). Lazy from DashboardGuest, mounted once the list is on screen, so the bell and the end card
 * stay out of the first-screen chunk. JobsEndCard's one read is `enabled: !!userId`, so a guest makes no request.
 * Guard: src/test/firstLaunchPolish1203.test.tsx.
 */
export function GuestListEnd({ filters, complete, links }: {
  filters: ReturnType<typeof useDashboardFilters>;
  /** Every page of the guest list is read (useGuestJobFeed). */
  complete: boolean;
  /** The Safety / Fees / Help center row: the app look only (desktop's footer has them). */
  links: boolean;
}) {
  const navigate = useNavigate();
  // The same values BrowseTasksFeed passes its end card (members' Jobs).
  const nearby = filters.nearbyApplied;
  const miles = filters.nearbyMiles ?? 0;
  const next = miles < 5 ? 10 : miles < 10 ? 25 : miles < 25 ? 50 : null;
  const card = guestListEndShowsCard(filters.filteredJobs.length, complete);
  // Review 12-03: an unfinished read with a filter on draws neither part, so no empty cell (it added one more grid gap).
  if (!card && filters.hasFilters) return null;
  return (
    <div className="col-span-full" data-guest-list-end="">
      {card && (
        <JobsEndCard
          userId={undefined}
          nearby={nearby}
          narrowed={filters.activeFilterCount - (nearby ? 1 : 0) > 0}
          onWiden={nearby ? () => filters.setLocationFilter(next ? `nearby:${next}` : "") : undefined}
          widenLabel={next ? wordInLang("decl.widenTo", `Widen to ${next} mi`, { miles: next }) : wordInLang("decl.anyDistance", "Any distance")}
          onAlerts={async () => navigate(NOTIFY_SIGNUP_URL)}
        />
      )}
      {/* Visual check 2 (12-03): with no end card the last row's own bottom border is the rule above it. */}
      {!filters.hasFilters && <GuestHowItWorks at="jobs" links={links} rule={card} />}
    </div>
  );
}

