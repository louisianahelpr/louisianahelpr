import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/**
 * JOB-376 (fix queue 12-03 Q4-72): a review ABOUT the signed-in member on this job is held until they review back
 * (or 14 days pass), and the Done card never said so; the reviews SELECT policy hides a held row from its reviewee.
 * job_reviews_held_for_me (20261209235500) answers only for the caller: who reviewed them and the day it shows.
 * No rating, no words. Read only while the member can still leave their own review.
 */
export type HeldReview = { reviewer_id: string; shows_at: string };

export function useHeldReviewsAboutYou(jobId: string, userId: string, enabled: boolean): HeldReview[] {
  const q = useQuery<HeldReview[]>({
    queryKey: ["heldReviewsAboutYou", userId, jobId],
    enabled: enabled && !!jobId && !!userId,
    queryFn: async () => (unwrap(await supabase.rpc("job_reviews_held_for_me", { p_job_id: jobId })) ?? []) as HeldReview[],
  });
  // A failed read (or an RPC not deployed yet) shows no line: it is a hint, never a blocker.
  return enabled && !q.isError ? q.data ?? [] : [];
}

/** "<Name> reviewed you. Leave yours to see it. It shows on Thu, Dec 17 either way." on Louisiana's clock. */
export function heldReviewLine(name: string, showsAt: string): string {
  const day = new Date(showsAt).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", {
    weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago",
  });
  const who = name.charAt(0).toUpperCase() + name.slice(1);
  return wordInLang("jp.review.heldAboutYou", `${who} reviewed you. Leave yours to see it. It shows on ${day} either way.`, { name: who, day });
}

export function HeldReviewLine({ name, showsAt }: { name: string; showsAt: string }) {
  return (
    <p className="text-ds-13 text-muted-foreground" data-held-review-about-you="">
      {heldReviewLine(name, showsAt)}
    </p>
  );
}
