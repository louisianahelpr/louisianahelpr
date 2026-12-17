import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import { Link, useNavigate } from "react-router-dom";
import { useAgeGate } from "@/hooks/useAgeGate";
import { BrowseEndCard } from "@/components/sections/BrowseEndCard";
import { OwnOpenJobsNote } from "@/components/dashboard/OwnOpenJobsNote";

type AlertPrefs = { job_matches?: boolean | null; push_enabled?: boolean | null } | null;

/**
 * What the end of the Jobs list says (walk 12-1, jobs-helpr #12). Two things it got wrong:
 *
 *  - "Turn on alerts" showed to a member whose job alerts were already on, so the card asked for something done.
 *    It now hides once the member's own saved row says job alerts AND push are on. Signed out, still loading, a
 *    failed read or no saved row all keep the button: we never hide it on a guess.
 *  - Under a search or a filter the line still read "That's every open job for now.", which is not true of a
 *    narrowed list. A narrowed list takes the shared line ("That's everything for now." / "...nearby.").
 */
export function jobsEndCardSays(o: { nearby: boolean; narrowed: boolean; signedIn: boolean; prefs: AlertPrefs | undefined }): { title: string | undefined; showAlerts: boolean } {
  const alertsOn = o.signedIn && o.prefs?.job_matches === true && o.prefs?.push_enabled === true;
  const title = o.narrowed
    ? undefined
    : o.nearby
      ? wordInLang("jh.end.allJobsNear", "That's every open job near you.")
      : wordInLang("jh.end.allJobs", "That's every open job for now.");
  return { title, showAlerts: !alertsOn };
}

const alertsKey = (userId: string | undefined) => ["jobs-end-alert-prefs", userId] as const;

/** The Jobs list's end card. It mounts only at the end of a list, so its one small read is never on a longer first screen. */
export function JobsEndCard({ userId, nearby, narrowed, onWiden, widenLabel, onAlerts }: {
  userId: string | undefined;
  /** A distance that ran (filters.nearbyApplied). */
  nearby: boolean;
  /** A search or any filter besides the distance is on. */
  narrowed: boolean;
  onWiden?: () => void;
  widenLabel?: string;
  onAlerts: () => Promise<void>;
}) {
  const qc = useQueryClient();
  // Q1586: the Post a job link greys out under 18 and says why on tap, like every other /post-job entry.
  const { gate, gatedProps } = useAgeGate();
  const navigate = useNavigate();
  const { data } = useQuery({
    queryKey: alertsKey(userId),
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async (): Promise<AlertPrefs> =>
      unwrap(await supabase.from("notification_preferences").select("job_matches, push_enabled").eq("user_id", userId!).maybeSingle()) ?? null,
  });
  const says = jobsEndCardSays({ nearby, narrowed, signedIn: !!userId, prefs: data });
  return (
    <BrowseEndCard
      onWiden={onWiden}
      widenLabel={widenLabel}
      title={says.title}
      // JOB-018: Browse leaves out the viewer's own jobs, so a new poster scrolling to check theirs went live never
      // found it and was never told why. The note reads its own count and hides at 0 (and signed out).
      onAlerts={says.showAlerts ? () => void onAlerts().then(() => qc.invalidateQueries({ queryKey: alertsKey(userId) })) : undefined}
      // V-107 (visual audit 12-03): "Check back soon." left nothing to do; someone who came to hire gets a way on.
      // Both footnotes: the own-jobs note (JOB-018) above the post-a-job line (V-107).
      footnote={
        <>
        <OwnOpenJobsNote userId={userId} />
        <span data-jobs-end-post="">
          {wordInLang("jh.end.needHelp", "Need a hand yourself?")}{" "}
          <Link to="/post-job" {...gatedProps("post")} onClick={(e) => { e.preventDefault(); gate("post", () => navigate("/post-job"))(); }} className="font-semibold text-primary underline underline-offset-2">{wordInLang("jh.end.postJob", "Post a job")}</Link>
        </span>
        </>
      }
    />
  );
}
