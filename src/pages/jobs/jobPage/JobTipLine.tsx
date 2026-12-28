import { useQuery } from "@tanstack/react-query";
import { formatPriceExact } from "@/lib/format";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enJobPoster";
import { unwrap } from "@/lib/supabaseResult";
import { readJobTips } from "@/pages/messages/messagesData/threadMoneyReads";

/**
 * JWO-21 (jobs audit 12-27): after a tip, neither person's job page said so. "You tipped $15." to the one who sent it,
 * "Lexi tipped you $15. All of it is yours." to the Helpr who got it, from the paid tips the viewer can read (the
 * thread's own read; RLS: the tipper and the tipped Helpr). A crew: only the viewer's own. Nothing while it loads, on a
 * failed read (React Query reports it), or with no paid tip.
 */
export function JobTipLine({ job, userId, posterFirst }: { job: { id: string; status?: string | null }; userId: string; posterFirst?: string | null }) {
  const { t } = useLanguage();
  const q = useQuery({
    queryKey: ["job-page-tips", job.id],
    queryFn: async () => (unwrap(await readJobTips(job.id)) ?? []) as Array<{ amount: number; tipper_id: string | null; helper_id: string | null }>,
    enabled: job.status === "completed",
    staleTime: 30_000,
  });
  const total = (key: "tipper_id" | "helper_id") => (q.data ?? []).filter((r) => r[key] === userId).reduce((sum, r) => sum + Number(r.amount), 0);
  const sent = total("tipper_id");
  const got = total("helper_id");
  if (sent <= 0 && got <= 0) return null;
  const amount = `$${formatPriceExact(sent > 0 ? sent : got)}`;
  const name = posterFirst?.trim();
  return (
    <p data-job-tip="" className="text-ds-13 text-muted-foreground">
      {sent > 0 ? t("jp.youTipped", { amount }) : name ? t("jp.theyTipped", { name, amount }) : t("jp.gotTip", { amount })}
    </p>
  );
}
