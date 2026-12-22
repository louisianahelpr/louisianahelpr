/**
 * The seller's open handover chats on the Selling tab. Its own small file (Q178): the chat it opens
 * (DeclutterHandoverTalk.tsx, a sheet on ?talk=<id>) is fetched only when a chat opens.
 */
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyOpenHandoverTalks } from "@/lib/declutter/handoverTalk";
import { talkTime } from "@/lib/declutter/talkTime";
import { useOpenTalk } from "./useOpenTalk";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";

/** The seller's open chats (a buyer could not check out with any way they offer). Nothing when there are none. */
export function SellerTalks() {
  const { user } = useCurrentUser();
  const open = useOpenTalk();
  const talks = useQuery({
    queryKey: ["declutter", "handover-talks", user?.id],
    queryFn: () => fetchMyOpenHandoverTalks(user!.id),
    enabled: !!user,
  });
  if (talks.isError) {
    return <ErrorState variant="inline" title={tr("cp.ht.listFailed")} body={declutterErrorMessage(talks.error)} onRetry={() => void talks.refetch()} />;
  }
  const mine = (talks.data ?? []).filter((t) => t.seller_id === user?.id);
  if (mine.length === 0) return null;
  return (
    <section className="space-y-2" aria-label={tr("cp.ht.sellerHeading")}>
      <h2 className="text-base font-semibold">{tr("cp.ht.sellerHeading")}</h2>
      <ul className="space-y-3">
        {mine.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
            <p className="min-w-0 flex-1 text-ds-13">{tr("cp.ht.sellerRow", { when: talkTime(t.expires_at) })}</p>
            <Button type="button" variant="outline" size="sm" className="shrink-0 text-ds-13 font-semibold" onClick={() => open(t.id)}>
              {tr("cp.ht.openChat")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
