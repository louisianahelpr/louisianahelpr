import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

/**
 * WHEN SOMEONE BACKS OUT (owner, 2026-10-08, Q1575): the other person's card
 * sits in Needs You with a red banner until they tap Got It. The rows are
 * written by the database on the job's own transition
 * (20261008205118_backout_notices.sql), never by the client.
 */
type BackoutKind = "offer_declined" | "offer_expired" | "helper_cancelled" | "poster_cancelled" | "helper_unconfirmed";
export type BackoutNotice = { id: string; job_id: string; backout_kind: BackoutKind; actor_name: string | null };

/** The banner's words; the same sentences as backout_notice_text() in SQL. */
export function backoutBannerText(n: Pick<BackoutNotice, "backout_kind" | "actor_name">): string {
  // JOB-441: in the member's language (jw.bo.*), the same English as before.
  const name = n.actor_name;
  const w = (key: string, named: string, anon: string) =>
    name ? wordInLang(key, named.replace("{name}", name), { name }) : wordInLang(`${key}Anon`, anon);
  switch (n.backout_kind) {
    case "offer_declined":
      return w("jw.bo.offerDeclined", "{name} declined your offer. It's open to everyone again.", "The Helpr declined your offer. It's open to everyone again.");
    case "offer_expired":
      return wordInLang("jw.bo.offerExpired", "Your offer expired without an answer. It's open to everyone again.");
    case "helper_cancelled":
      // JOB-447: the SQL text's "open to everyone again", and what to do next.
      return w("jw.bo.helprCancelled", "{name} cancelled and won't be coming. Your job is open to everyone again. Pick someone new from your applicants.", "Your Helpr cancelled and won't be coming. Your job is open to everyone again. Pick someone new from your applicants.");
    case "helper_unconfirmed":
      return w("jw.bo.unconfirmed", "{name} didn't confirm, so we reposted your job to other Helprs.", "Your Helpr didn't confirm, so we reposted your job to other Helprs.");
    case "poster_cancelled":
      return w("jw.bo.posterCancelled", "{name} cancelled this job. Don't go.", "The person who posted it cancelled this job. Don't go.");
  }
}

/**
 * Whether a notice still has something to say about its job; the same rule as
 * backout_notice_applies() in SQL (20261019020032). "It's open to everyone
 * again" is moot once the job is completed or cancelled; a poster_cancelled
 * notice IS the cancel ("Don't go."), so it stays until Got It. The server
 * closes moot notices itself; this keeps a card from showing one in the
 * moment before that read refreshes.
 */
export function backoutNoticeApplies(kind: BackoutNotice["backout_kind"], jobStatus: string | null | undefined): boolean {
  return kind === "poster_cancelled" || (jobStatus !== "completed" && jobStatus !== "cancelled");
}

export const backoutNoticesKey = (userId: string | null | undefined) => ["activity", "backout", userId] as const;

/** The caller's open (not yet Got It) notices, by job. Under the activity prefix so its refreshes cover it. */
/** `enabled: false` reads the cache only: the nav badge's one read (src/lib/badgeReads.ts) seeds this key. */
export function useBackoutNotices(userId: string | null | undefined, opts: { enabled?: boolean } = {}): Map<string, BackoutNotice> {
  const { data } = useQuery({
    queryKey: backoutNoticesKey(userId),
    enabled: !!userId && opts.enabled !== false,
    staleTime: 30_000,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("backout_notices")
          .select("id, job_id, backout_kind, actor_name")
          .is("acknowledged_at", null)
          .order("created_at", { ascending: false }),
      ) as BackoutNotice[],
  });
  // Memoised on the query's data: a new Map every render would re-key every
  // job list downstream (useActivityData) on every render.
  return useMemo(() => {
    const byJob = new Map<string, BackoutNotice>();
    for (const n of data ?? []) if (!byJob.has(n.job_id)) byJob.set(n.job_id, n);
    return byJob;
  }, [data]);
}

/** Got It: clears the caller's own notice (a second tap is a no-op). */
export async function ackBackoutNotice(id: string): Promise<void> {
  const { error } = await supabase.rpc("ack_backout_notice", { p_id: id });
  if (error) throw error;
}
