import { getLang, t } from "@/lib/i18n/language";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useFeature, useFeatureStatus } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { featureSwitchSettled } from "@/lib/featureSwitchQuery";
import { Link } from "react-router-dom";
import { KeyRound } from "lucide-react";
import AppPage from "@/components/AppPage";
import "@/lib/i18n/enSections";
import { enRentalsGate } from "@/lib/i18n/enRentalsGate";
import { Button } from "@/components/ui/button";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { SectionScreen } from "@/components/sections/SectionScreen";

/**
 * Every Rentals page renders "Coming soon" (the section's root in its section frame, a sub-screen under its own title) unless the hidden 'rentals' switch is on
 * for the member (the DeclutterGate pattern). While the server's answer is
 * loading it renders the screen's own `skeleton` (RentalsSkeletons.tsx: the
 * page's real AppPage shell and title), never a
 * blank page and never a flash of the 404 for a tester. The server refuses
 * regardless (require_feature in every rentals_* RPC); this only keeps the
 * screens hidden.
 */
export function RentalsGate({ children, skeleton, sectionRoot = false, title = "Homes", backTo = "/rentals", invite = false }: {
  children: ReactNode; skeleton: ReactNode; sectionRoot?: boolean;
  /** FTU-0899: a sub-screen's own title and back link, kept on its "Coming soon" screen (the ShopsGate Q2005 pattern). */
  title?: string; backTo?: string;
  /** FTU-0899: the tenant invite link gets words written for the tenant a landlord sent it to. */
  invite?: boolean;
}) {
  const enabled = useFeature("rentals");
  // #4733 (the SHO-006 rule): a switch read that failed after its retry is "couldn't check", never "Coming soon".
  const { failed, tryAgain } = useFeatureStatus("rentals");
  const { user, isReady } = useAuthReady();
  const qc = useQueryClient();
  if (enabled) return <>{children}</>;
  const settled = isReady && (!user || featureSwitchSettled(qc, "rentals", user.id));
  if (!settled) return <>{skeleton}</>;
  if (failed) {
    return <HomesCheckFailed title={invite ? t("homes.gate.inviteTitle") : title} backTo={backTo} sectionRoot={sectionRoot} onRetry={tryAgain} />;
  }
  if (sectionRoot) return <HomesOpensSoon />;
  // FTU-0899 (first-time user audit 12-03): an invite, listing or repair link opened by a member Homes is closed to
  // keeps the page's own title and back link over the same "Coming soon", never a bare "Page not found" that says
  // the link "may be old" (ShopsGate does this on every Shops sub-route, Q2005).
  return (
    <AppPage title={invite ? t("homes.gate.inviteTitle") : title} backTo={backTo}>
      <HomesComingSoon body={invite ? t("homes.gate.inviteBody") : t("homes.soon.body")} />
    </AppPage>
  );
}

/** The 'rentals' switch read failed, so we don't know whether Homes is open to this member: say so and offer Try again. */
function HomesCheckFailed({ title, backTo, sectionRoot, onRetry }: { title: string; backTo: string; sectionRoot: boolean; onRetry: () => void }) {
  const body = (
    <div className="flex">
      <ErrorState variant="inline" title={t("homes.gate.failedTitle")} body={t("homes.gate.failedBody")} onRetry={onRetry} retryLabel={t("core.tryAgain")} />
    </div>
  );
  if (!sectionRoot) return <AppPage title={title} backTo={backTo}>{body}</AppPage>;
  return (
    <SectionScreen section="homes" title={t("nav.homes")} showAdd={false} globalSearch={false} search={null}>
      {body}
    </SectionScreen>
  );
}

/**
 * The words a member sees on the Homes tab while Homes has not opened to them (English; homes.soon.body, Spanish in
 * es.ts). FTU-0897: it says what Homes will be, so "Homes" is not a guess between renting, buying and home repair.
 */
export const HOMES_OPENS_SOON_BODY = enRentalsGate["homes.soon.body"];

/**
 * The phone dock lists Homes before it opens (owner, nav redesign 2026-11-06 11:35 AM: no "Soon" on the tab,
 * "the screen says it is coming"), so /rentals with the switch off is its section frame holding "Opens soon" in the
 * shared Browse empty state (the Shops Q2005 screen), never the bare 404. It says "Coming soon", the word the menu, the
 * Create sheet and Settings use (owner's UI audit 11-09, F139; it said "Opens soon").
 */
export function HomesOpensSoon() {
  // FTU-0898: no "+ Add a property" in the bar: for a member Homes is closed to it only reloaded this screen.
  return (
    <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null} showAdd={false}>
      <HomesComingSoon body={t("homes.soon.body")} />
    </SectionScreen>
  );
}

/** V-480 (fix queue 12-03 Q3-08): "Homes" alone read as Home, buying, or house-sitting; Browse says what it is (owner
 *  10-18/19 named the section "Homes", so the title stays and this line sits under it, phone and desktop). */
export function HomesSubtitle() {
  return <p className="text-ds-13 text-muted-foreground" data-section-subtitle="homes">{t("homes.browse.subtitle")}</p>;
}

function HomesComingSoon({ body }: { body: string }) {
  // FTU-0897: the line names Jobs and Declutter, so the buttons go there; "Go to Home" under "Homes" read as one place.
  // FTU-0900: "Coming soon" is soon.full ("Muy pronto"), the menu's own word (F139).
  return (
    <BrowseEmptyState
      icon={KeyRound}
      title={t("soon.full")}
      body={body}
      action={
        <div className="flex flex-wrap justify-center gap-2" data-homes-soon-links="">
          <Button asChild variant="outline" size="sm">
            <Link to="/jobs">{t("homes.soon.browseJobs")}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/declutter">{t("homes.soon.browseDeclutter")}</Link>
          </Button>
        </div>
      }
    />
  );
}

/**
 * One group on a Homes screen: a quiet uppercase header (the Shops/Jobs
 * section-dashboard header) OUTSIDE the card, then one flat card holding the
 * content. `bare` drops the card for a group whose items are cards themselves
 * (a property, a home you rent): owner bar 2026-10-19, never a card inside a
 * card.
 */
export function RentalsCard({ title, children, action, bare = false }: { title: string; children: ReactNode; action?: ReactNode; bare?: boolean }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <div className="flex min-h-9 items-center justify-between gap-3 px-1">
        <h2 className="text-ds-13 font-bold uppercase tracking-[0.06em] text-muted-foreground">{title}</h2>
        {action}
      </div>
      {bare ? <div className="space-y-3">{children}</div> : <div className={`${RENTALS_ITEM_CARD} space-y-3`}>{children}</div>}
    </section>
  );
}

/** The one card surface for a thing on a Homes screen (flat: hairline, no shadow, no box inside it). */
export const RENTALS_ITEM_CARD = "rounded-2xl border border-border bg-card p-4";

/** The id of a home's card on /rentals, which a notice's ?home=<tenancy> and "Needs you" go to. */
export const homeAnchor = (tenancyId: string): string => `home-${tenancyId}`;

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

