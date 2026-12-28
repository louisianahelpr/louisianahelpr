/**
 * What each Rentals screen looks like while the hidden 'rentals' switch (and
 * then the screen's own data) loads.
 *
 * RentalsGate used to render NOTHING while the switch loaded, so the first
 * frame was a blank page: measured 2026-10-15 (scripts/audit/measure-loading-states.mjs,
 * local build of ready/rentals-s1, prod backend, both test accounts) every
 * /rentals route settled on a blank frame with no placeholder for 2 waves of
 * data (9 surfaces, 0 measured). The Declutter gate had the same blank frame.
 *
 * THE GATE'S FRAME IS THE HEADER ONLY (RentalsGateFrame). Unlike Declutter
 * (on for testers when its gate got bones), the gate cannot know whether the
 * page will exist: while 'rentals' is off the switch's answer is the 404 for
 * every account. Bones of the two cards were measured against that 404 the
 * same day: -112px and 2 -> 3 rows on /rentals for both test accounts. So the
 * gate holds the real title in its final place and says it is loading, and
 * only the page's OWN loading state (switch on, data on its way) draws bones,
 * because there the cards always render.
 *
 * Each frame wears the screen's real shell, AppPage, with the screen's real
 * title (the ProfileTabFallback rule: the header is real, so nothing moves when
 * the page replaces it).
 */
import AppPage from "@/components/AppPage";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { RentalsCard } from "./rentalsUi";
import { LISTING_GRID, ListingCardBone } from "./listings/listingBones";

/**
 * /rentals while its data loads (switch on): the section toggle, Browse's frame
 * (the shared 40px search row, the listing grid's bones; Rent or Buy is in the
 * filter sheet since 2026-10-19, so no switch row) then the two groups with
 * their real titles, each with one card bone where its first card lands.
 */
export function RentalsHomeSkeleton() {
  const desktop = useIsWebDesktop();
  // Phone (owner 11-08, the Vinted header): the search row's bone sits in the bar. The tabs row's bone shows on every
  // width (V-482: the phone draws the Browse | Renting | Owning row too).
  return (
    <SectionScreen section="homes" title={t("nav.homes")} search={desktop ? undefined : <Skeleton className="h-11 w-full rounded-full" aria-hidden />}
      tabs={<Skeleton className="h-11 w-full rounded-ds-md" aria-hidden />}>
      <div className="space-y-4" role="status" aria-label={t("hm.load.homes")}>
        <div className="space-y-4">
          {desktop && <Skeleton className="h-10 w-full rounded-full" aria-hidden />}
          <div className={LISTING_GRID}>
            <ListingCardBone />
            <ListingCardBone />
          </div>
        </div>
        <RentalsCard title={t("hm.homesYouRent")} bare>
          <Skeleton className="h-24 w-full rounded-2xl" aria-hidden />
        </RentalsCard>
        <RentalsCard title={t("hm.propertiesYouOwn")} bare>
          <Skeleton className="h-24 w-full rounded-2xl" aria-hidden />
        </RentalsCard>
      </div>
    </SectionScreen>
  );
}

/**
 * The gate's frame while the switch's answer loads: the screen's real header
 * and NO bones (see the note at the top). The invite page uses it for its own
 * frame too: the invite card is static, so a bone would only guess at it.
 */
export function RentalsGateFrame({ title, backTo, label }: { title: string; backTo?: string; label: string }) {
  return (
    <AppPage title={title} backTo={backTo}>
      <p role="status" className="sr-only">
        {label}
      </p>
    </AppPage>
  );
}

/** /rentals/requests/:id while the request loads (switch on): the request card. */
export function MaintenanceRequestSkeleton() {
  return (
    <AppPage title={t("hm.req.formLabel")} backTo="/rentals">
      <div role="status" aria-label={t("hm.load.request")}>
        <Skeleton className="h-64 w-full rounded-2xl" aria-hidden />
      </div>
    </AppPage>
  );
}

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a /rentals/requests/:id link can name a request at all (request ids are uuids). */
export function isRequestId(id: string | undefined): id is string {
  return !!id && REQUEST_ID.test(id);
}

/**
 * The request page for a request that is not there, or a link that never
 * named one. Also the gate's frame for a malformed link, where we know before
 * loading anything that no request will arrive (and the database would only
 * answer a malformed id with an error, never "not found").
 */
export function MaintenanceRequestUnavailable() {
  return (
    <AppPage title={t("hm.req.formLabel")} backTo="/rentals">
      <p className="text-sm">{t("hm.rq.gone")}</p>
    </AppPage>
  );
}
