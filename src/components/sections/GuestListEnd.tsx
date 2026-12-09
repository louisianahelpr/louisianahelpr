import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { JobsEndCard } from "@/components/dashboard/JobsEndCard";
import { GuestHowItWorks } from "@/components/sections/GuestHowItWorks";
import type { useDashboardFilters } from "@/hooks/useDashboardFilters";
import { GUEST_JOBS_LIMIT } from "@/lib/guestJobsQuery";
import { wordInLang } from "@/lib/i18n/inLang";
import { NOTIFY_SIGNUP_URL } from "@/lib/jobIntent";

/** Whether the guest list may claim "That's every open job": only when the read was not capped (board 24's truth rule). */
export function guestListEndShowsCard(listed: number, readCount: number): boolean {
  return listed > 0 && readCount < GUEST_JOBS_LIMIT;
}

/**
 * First launch 12-03: a short signed-out Jobs list used to end in white space (68% of a 375x812 screen with 2 jobs).
 * It now ends on the members' end card ("That's every open job for now.", JobsEndCard; never on a read capped at
 * GUEST_JOBS_LIMIT, which cannot say "every"), then the text "How it works" (not while a search or filter is on: the
 * person is busy narrowing). Lazy from DashboardGuest, mounted once the list is on screen, so the bell and the end card
 * stay out of the first-screen chunk. JobsEndCard's one read is `enabled: !!userId`, so a guest makes no request.
 * Guard: src/test/firstLaunchPolish1203.test.tsx.
 */
export function GuestListEnd({ filters, readCount, links, more }: {
  filters: ReturnType<typeof useDashboardFilters>;
  /** Rows the LAST page of the guest read returned (JOB-013: the read is paged; under the limit = every job is in). */
  readCount: number;
  /** JOB-013: there is another page; the button reads it. Absent once every open job is listed. */
  more?: { onMore: () => void; loading: boolean };
  /** The Safety / Fees / Help center row: the app look only (desktop's footer has them). */
  links: boolean;
}) {
  const navigate = useNavigate();
  // The same values BrowseTasksFeed passes its end card (members' Jobs).
  const nearby = filters.nearbyApplied;
  const miles = filters.nearbyMiles ?? 0;
  const next = miles < 5 ? 10 : miles < 10 ? 25 : miles < 25 ? 50 : null;
  const card = guestListEndShowsCard(filters.filteredJobs.length, readCount);
  // Review 12-03: a capped read with a filter on draws neither part, so no empty cell (it added one more grid gap).
  if (!card && filters.hasFilters) return null;
  return (
    <div className="col-span-full" data-guest-list-end="">
      {more && !card && (
        <div className="flex justify-center py-4">
          <Button type="button" variant="outline" onClick={more.onMore} disabled={more.loading} data-guest-more-jobs="">
            {more.loading ? wordInLang("jh.loadingMore", "Loading more jobs…") : wordInLang("jh.g.moreJobs", "Show more jobs")}
          </Button>
        </div>
      )}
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

