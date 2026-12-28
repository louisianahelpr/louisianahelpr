import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import { EmptyStateActions } from "@/components/ui/EmptyStateActions";
import { useAgeGate } from "@/hooks/useAgeGate";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { wordInLang } from "@/lib/i18n/inLang";
import { jobsEndCardSays, useJobAlertPrefs } from "@/components/dashboard/JobsEndCard";

/**
 * The empty Browse feed's two ways out: Post a job, then Notify me when one
 * lands (J8, Cowork audit 2026-10-20: it said "Post Your First Job" to people
 * who had posted, in Title Case; sentence case per HELPR-DESIGN-SPEC). Moved out of BrowseTasksFeed unchanged except for the
 * under-18 grey-out on the post button (owner, 2026-10-12, Q1586(c)).
 *
 * Both actions used to be `ghost` at the same olivewood/80, so the screen's
 * only real primary was an unlabelled floating "+" and the two visible options
 * were indistinguishable. The old comment reasoned that keeping them quiet
 * avoided duplicating the FAB — sound, but the outcome was a screen with no
 * primary at all.
 *
 * The fork itself stays (every account can post AND work — this product has no
 * roles). Equal importance does not require equal visual weight: an empty feed
 * is itself proof there is no work to take, so posting leads and Notify is the
 * quiet second line.
 *
 * Q3-23 review (FTU-1131): both labels read Spanish for a Spanish reader, like the empty title and body above them.
 */
export function EmptyFeedActions({ userId, onNotify: turnOnAlerts }: { userId: string | undefined; onNotify: () => Promise<void> }) {
  // JFI-19: a member whose job alerts are on is told so, never asked to turn on what is on (the list's end does the same).
  const { prefs, refresh } = useJobAlertPrefs(userId);
  const askForAlerts = jobsEndCardSays({ nearby: false, narrowed: false, signedIn: !!userId, prefs }).showAlerts;
  const onNotify = () => void turnOnAlerts().then(refresh);
  const navigate = useNavigate();
  const { gate, gatedProps } = useAgeGate();
  // Owner 11-02 (1.0.4): the same layout as Declutter's empty Browse (EmptyStateActions).
  return (
    <>
    {/* Its own "+ Post a job" is here, so the floating one steps aside (owner via the lead, 11-08). */}
    <HideSectionCreateFab />
    <EmptyStateActions
      primary={{ label: wordInLang("jh.empty.postJob", "Post a job"), onClick: gate("post", () => navigate("/post-job")), buttonProps: gatedProps("post") }}
      secondary={askForAlerts ? { label: wordInLang("jh.empty.notifyWhenLands", "Get job alerts"), onClick: onNotify } : undefined}
      secondaryIcon={Bell}
    />
    {!askForAlerts && (
      <p data-job-alerts-on="" className="mt-3 text-center text-ds-14 text-muted-foreground">{wordInLang("jh.empty.alertsOn", "Job alerts are on.")}</p>
    )}
    </>
  );
}
